import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { fetchProfile, isProvider, type OAuthProfile, type Provider } from "@/lib/auth/oauth";
import { decrypt, safeEqual } from "@/lib/auth/crypto";
import { createSession, getRawSession } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { staffAccountForDiscord } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

type UserRow = { id: string; status: string; totp_enabled: boolean; must_change_password: boolean };

function col(p: Provider) {
  return p === "google" ? sql`google_id` : sql`discord_id`;
}

async function linkFields(p: Provider, prof: OAuthProfile, userId: string) {
  if (p === "google") await sql`update users set google_id = ${prof.id}, updated_at = now() where id = ${userId}`;
  else await sql`update users set discord_id = ${prof.id}, discord_username = ${prof.username ?? prof.name}, updated_at = now() where id = ${userId}`;
}

export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (!isProvider(provider)) return new Response("Unknown provider", { status: 404 });
  const url = new URL(req.url);
  const jar = await cookies();
  const raw = jar.get("pg_oauth")?.value;
  jar.delete("pg_oauth");

  let st: { state: string; provider: string; mode: "login" | "link"; next: string; redirect?: string };
  try {
    st = JSON.parse(decrypt(raw ?? ""));
  } catch {
    redirect("/login?error=oauth_state");
  }
  const returned = url.searchParams.get("state") ?? "";
  if (!returned || st.provider !== provider || !safeEqual(st.state, returned)) redirect("/login?error=oauth_state");
  const code = url.searchParams.get("code");
  if (!code) redirect(st.mode === "link" ? "/dashboard/security?error=cancelled" : "/login?error=oauth");

  let prof: OAuthProfile;
  try {
    prof = await fetchProfile(provider, code, st.redirect);
  } catch (e) {
    console.error("[oauth]", provider, (e as Error).message);
    redirect(st.mode === "link" ? "/dashboard/security?error=oauth" : "/login?error=oauth");
  }

  // ── link to the signed-in account ──
  if (st.mode === "link") {
    const s = await getRawSession();
    if (!s || (s.user.totp_enabled && !s.mfaPassed)) redirect("/login");
    const other = (await sql<{ id: string }[]>`select id from users where ${col(provider)} = ${prof.id} and id <> ${s.user.id}`)[0];
    if (other) redirect("/dashboard/security?error=linked_elsewhere");
    await linkFields(provider, prof, s.user.id);
    await audit(s.user.id, `auth.link_${provider}`);
    redirect(st.next || `/dashboard/security?linked=${provider}`);
  }

  // ── sign in / sign up ──
  let u: UserRow | null | undefined = provider === "discord" ? await staffAccountForDiscord(prof.id, prof) : null;
  u ??= (await sql<UserRow[]>`select id, status, totp_enabled, must_change_password from users where ${col(provider)} = ${prof.id}`)[0];
  if (!u && prof.email && prof.emailVerified) {
    u = (await sql<UserRow[]>`select id, status, totp_enabled, must_change_password from users where email = ${prof.email}`)[0];
    if (u) {
      await linkFields(provider, prof, u.id);
      await sql`update users set email_verified_at = coalesce(email_verified_at, now()) where id = ${u.id}`;
      await audit(u.id, `auth.link_${provider}`, null, { via: "email_match" });
    }
  }
  if (!u) {
    if (!prof.email || !prof.emailVerified) redirect("/login?error=no_email");
    const [row] = await sql<UserRow[]>`
      insert into users (email, display_name, avatar_url, email_verified_at, google_id, discord_id, discord_username)
      values (${prof.email}, ${prof.name.slice(0, 40)}, ${prof.avatar}, now(),
              ${provider === "google" ? prof.id : null}, ${provider === "discord" ? prof.id : null},
              ${provider === "discord" ? (prof.username ?? prof.name) : null})
      returning id, status, totp_enabled, must_change_password`;
    u = row;
    await sql`insert into user_roles (user_id, role_key) values (${u.id}, 'fan') on conflict do nothing`;
    await audit(u.id, "auth.register", null, { provider });
  }
  if (u.status !== "active") redirect("/login?error=suspended");

  await createSession(u.id, !u.totp_enabled);
  await audit(u.id, "auth.login", null, { provider });
  const next = st.next || "/dashboard";
  if (u.totp_enabled) redirect(`/login/2fa?next=${encodeURIComponent(next)}`);
  if (u.must_change_password) redirect("/account/change-password");
  redirect(next);
}
