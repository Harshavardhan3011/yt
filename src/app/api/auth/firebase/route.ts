import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db";
import { audit, rateLimit } from "@/lib/audit";
import { clientMeta, createSession, getRawSession } from "@/lib/auth/session";
import { resolvePostLoginRedirect } from "@/lib/auth/roles";
import { isFirebaseServerConfigured, verifyFirebaseGoogleToken, type FirebaseGoogleProfile } from "@/lib/firebase/verify";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  idToken: z.string().min(20),
  mode: z.enum(["login", "link"]).default("login"),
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
    return NextResponse.json({ error: "Firebase Google sign-in is not configured." }, { status: 503 });
  }

  const { ip } = await clientMeta();
  if (!rateLimit(`firebase-auth:${ip}`, 30, 15 * 60_000)) {
    return NextResponse.json({ error: "Too many sign-in attempts. Wait 15 minutes and try again." }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid sign-in payload." }, { status: 400 });
  }

  let prof: FirebaseGoogleProfile;
  try {
    prof = await verifyFirebaseGoogleToken(parsed.data.idToken);
  } catch (e) {
    console.error("[firebase-auth]", (e as Error).message);
    return NextResponse.json({ error: "Google sign-in verification failed. Please try again." }, { status: 401 });
  }

  const { mode } = parsed.data;

  // ── link to the signed-in account ──
  if (mode === "link") {
    const s = await getRawSession();
    if (!s || (s.user.totp_enabled && !s.mfaPassed)) {
      return NextResponse.json({ error: "Please log in first.", redirectTo: "/login" }, { status: 401 });
    }
    const other = (
      await sql<{ id: string }[]>`
        select id from users
        where google_id = any(${prof.candidateIds}) and id <> ${s.user.id}
        limit 1`
    )[0];
    if (other) {
      return NextResponse.json(
        { error: "That Google account is already linked to another PAVANI GAMING user." },
        { status: 409 },
      );
    }
    await sql`update users set google_id = ${prof.googleId}, updated_at = now() where id = ${s.user.id}`;
    await audit(s.user.id, "auth.link_google", null, { via: "firebase" });
    return NextResponse.json({ ok: true, redirectTo: safeNext(parsed.data.next, "/dashboard/security?linked=google") });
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
            email_verified_at = coalesce(email_verified_at, now()),
            avatar_url = coalesce(avatar_url, ${prof.avatar}),
            updated_at = now()
        where id = ${u.id}`;
      await audit(u.id, "auth.link_google", null, { via: "email_match", provider: "firebase" });
    }
  }

  if (!u) {
    if (!prof.email || !prof.emailVerified) {
      return NextResponse.json({ error: "Your Google account has no verified email we can use." }, { status: 400 });
    }
    const [row] = await sql<UserRow[]>`
      insert into users (email, display_name, avatar_url, email_verified_at, google_id)
      values (${prof.email}, ${prof.name.slice(0, 40)}, ${prof.avatar}, now(), ${prof.googleId})
      returning id, status, totp_enabled, must_change_password`;
    u = row;
    await sql`insert into user_roles (user_id, role_key) values (${u.id}, 'fan') on conflict do nothing`;
    await audit(u.id, "auth.register", null, { provider: "google", via: "firebase" });
  }

  if (u.status !== "active") {
    return NextResponse.json({ error: "This account is suspended." }, { status: 403 });
  }

  await createSession(u.id, !u.totp_enabled);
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

  return NextResponse.json({ ok: true, redirectTo });
}
