import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { sql } from "@/lib/db";
import { audit, rateLimit } from "@/lib/audit";
import { applyNoStoreHeaders, LOGGED_OUT_COOKIE } from "@/lib/auth/cookie";
import { clientMeta, createSession, inspectSession, isTransientDbError } from "@/lib/auth/session";
import { resolvePostLoginRedirect } from "@/lib/auth/roles";
import { isFirebaseServerConfigured, verifyFirebaseGoogleToken, type FirebaseGoogleProfile } from "@/lib/firebase/verify";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  idToken: z.string().min(20),
  mode: z.enum(["login", "link", "restore"]).default("login"),
  next: z.string().optional(),
});

type UserRow = {
  id: string;
  status: string;
  totp_enabled: boolean;
  must_change_password: boolean;
};

function safeNext(next: string | undefined, fallback: string) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

export async function POST(req: Request) {
  if (!isFirebaseServerConfigured()) {
    return applyNoStoreHeaders(
      NextResponse.json({ error: "Firebase Google sign-in is not configured." }, { status: 503 }),
    );
  }

  const { ip } = await clientMeta();
  if (!rateLimit(`firebase-auth:${ip}`, 30, 15 * 60_000)) {
    return applyNoStoreHeaders(
      NextResponse.json({ error: "Too many sign-in attempts. Wait 15 minutes and try again." }, { status: 429 }),
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return applyNoStoreHeaders(NextResponse.json({ error: "Invalid sign-in payload." }, { status: 400 }));
  }

  let prof: FirebaseGoogleProfile;
  try {
    prof = await verifyFirebaseGoogleToken(parsed.data.idToken);
  } catch (e) {
    console.error("[firebase-auth]", (e as Error).message);
    return applyNoStoreHeaders(
      NextResponse.json({ error: "Google sign-in verification failed. Please try again." }, { status: 401 }),
    );
  }

  const { mode } = parsed.data;

  try {
    // ── restore persisted Firebase Google session ONLY when not explicitly logged out/revoked ──
    if (mode === "restore") {
      const jar = await cookies();
      if (jar.get(LOGGED_OUT_COOKIE)?.value === "1") {
        return applyNoStoreHeaders(NextResponse.json({ ok: false, error: "Signed out." }, { status: 401 }));
      }
      const insp = await inspectSession();
      if (insp.state === "network_error") {
        return applyNoStoreHeaders(NextResponse.json({ error: "Temporary database issue." }, { status: 503 }));
      }
      // Never overwrite an already active website session (even if logged in via UID/Discord).
      if (insp.state === "authenticated") {
        const next = resolvePostLoginRedirect(safeNext(parsed.data.next, "/dashboard"), insp.session.user.roles);
        return applyNoStoreHeaders(NextResponse.json({ ok: true, alreadyAuthenticated: true, redirectTo: next }));
      }
      if (insp.state === "revoked") {
        return applyNoStoreHeaders(NextResponse.json({ error: "Session was revoked." }, { status: 401 }));
      }

      const existing = (
        await sql<UserRow[]>`
          select id, status, totp_enabled, must_change_password
          from users
          where google_id = any(${prof.candidateIds})
          limit 1`
      )[0];
      if (!existing) {
        return applyNoStoreHeaders(NextResponse.json({ ok: false, error: "No linked website account." }, { status: 404 }));
      }
      if (existing.status !== "active") {
        return applyNoStoreHeaders(NextResponse.json({ error: "This account is suspended." }, { status: 403 }));
      }

      await createSession(existing.id, !existing.totp_enabled, { authMethod: "firebase_restore" });
      await audit(existing.id, "auth.session_restored", null, { provider: "google", via: "firebase" });

      const roles = (
        await sql<{ role_key: string }[]>`select role_key from user_roles where user_id = ${existing.id}`
      ).map((r) => r.role_key);
      const next = resolvePostLoginRedirect(safeNext(parsed.data.next, "/dashboard"), roles);
      const redirectTo = existing.totp_enabled
        ? `/login/2fa?next=${encodeURIComponent(next)}`
        : existing.must_change_password
          ? "/account/change-password"
          : next;
      return applyNoStoreHeaders(NextResponse.json({ ok: true, restored: true, redirectTo }));
    }

    // ── link to the signed-in account ──
    if (mode === "link") {
      const insp = await inspectSession();
      if (insp.state === "network_error") {
        return applyNoStoreHeaders(NextResponse.json({ error: "Temporary connection error." }, { status: 503 }));
      }
      const s =
        insp.state === "authenticated" ||
        insp.state === "mfa_required" ||
        insp.state === "password_change_required" ||
        insp.state === "setup_2fa_required"
          ? insp.session
          : null;

      if (!s || (s.user.totp_enabled && !s.mfaPassed)) {
        return applyNoStoreHeaders(NextResponse.json({ error: "Please log in first.", redirectTo: "/login" }, { status: 401 }));
      }

      const other = (
        await sql<{ id: string }[]>`
          select id from users
          where google_id = any(${prof.candidateIds}) and id <> ${s.user.id}
          limit 1`
      )[0];
      if (other) {
        return applyNoStoreHeaders(
          NextResponse.json(
            { error: "That Google account is already linked to another PAVANI GAMING user." },
            { status: 409 },
          ),
        );
      }

      await sql`
        update users
        set google_id = ${prof.googleId},
            google_linked_at = coalesce(google_linked_at, now()),
            onboarding_progress = onboarding_progress || jsonb_build_object('google', true, 'google_linked_at', now()),
            updated_at = now()
        where id = ${s.user.id}`;
      await audit(s.user.id, "auth.link_google", null, { via: "firebase" });
      return applyNoStoreHeaders(
        NextResponse.json({ ok: true, redirectTo: safeNext(parsed.data.next, "/dashboard/security?linked=google") }),
      );
    }

    // ── sign in / sign up ──
    let u = (
      await sql<UserRow[]>`
        select id, status, totp_enabled, must_change_password
        from users
        where google_id = any(${prof.candidateIds})
        limit 1`
    )[0];

    if (!u && prof.email && prof.emailVerified) {
      u = (
        await sql<UserRow[]>`
          select id, status, totp_enabled, must_change_password
          from users
          where email = ${prof.email}
          limit 1`
      )[0];
      if (u) {
        await sql`
          update users
          set google_id = ${prof.googleId},
              google_linked_at = coalesce(google_linked_at, now()),
              email_verified_at = coalesce(email_verified_at, now()),
              avatar_url = coalesce(avatar_url, ${prof.avatar}),
              onboarding_progress = onboarding_progress || jsonb_build_object('google', true, 'google_linked_at', now()),
              updated_at = now()
          where id = ${u.id}`;
        await audit(u.id, "auth.link_google", null, { via: "email_match", provider: "firebase" });
      }
    }

    if (!u) {
      if (!prof.email || !prof.emailVerified) {
        return applyNoStoreHeaders(
          NextResponse.json({ error: "Your Google account has no verified email we can use." }, { status: 400 }),
        );
      }
      const [row] = await sql<UserRow[]>`
        insert into users (email, display_name, avatar_url, email_verified_at, google_id, google_linked_at)
        values (${prof.email}, ${prof.name.slice(0, 40)}, ${prof.avatar}, now(), ${prof.googleId}, now())
        returning id, status, totp_enabled, must_change_password`;
      u = row;
      await sql`insert into user_roles (user_id, role_key) values (${u.id}, 'fan') on conflict do nothing`;
      await audit(u.id, "auth.register", null, { provider: "google", via: "firebase" });
    }

    if (u.status !== "active") {
      return applyNoStoreHeaders(NextResponse.json({ error: "This account is suspended." }, { status: 403 }));
    }

    await createSession(u.id, !u.totp_enabled, { authMethod: "google" });
    await audit(u.id, "auth.login", null, { provider: "google", via: "firebase" });

    const roles = (
      await sql<{ role_key: string }[]>`select role_key from user_roles where user_id = ${u.id}`
    ).map((r) => r.role_key);
    const next = resolvePostLoginRedirect(safeNext(parsed.data.next, "/dashboard"), roles);
    const redirectTo = u.totp_enabled
      ? `/login/2fa?next=${encodeURIComponent(next)}`
      : u.must_change_password
        ? "/account/change-password"
        : next;

    return applyNoStoreHeaders(NextResponse.json({ ok: true, redirectTo }));
  } catch (err) {
    if (isTransientDbError(err)) {
      return applyNoStoreHeaders(
        NextResponse.json({ error: "Temporary connection error. Please try again shortly." }, { status: 503 }),
      );
    }
    throw err;
  }
}
