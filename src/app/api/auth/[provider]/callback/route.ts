import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { fetchProfile, isProvider, type OAuthProfile, type Provider } from "@/lib/auth/oauth";
import { decrypt, safeEqual } from "@/lib/auth/crypto";
import { can, createSession, getRawSession, getSession } from "@/lib/auth/session";
import { exchangeOwnerCode, saveOwnerToken } from "@/lib/ytowner";
import { exchangeAnalyticsCode, saveAnalyticsToken } from "@/lib/ytanalytics-oauth";
import { audit } from "@/lib/audit";
import { staffAccountForDiscord } from "@/lib/auth/access";
import { resolvePostLoginRedirect } from "@/lib/auth/roles";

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

  let st: { state: string; provider: string; mode: "login" | "link" | "ytowner" | "ytanalytics"; next: string; redirect?: string };
  try {
    st = JSON.parse(decrypt(raw ?? ""));
  } catch {
    redirect("/login?error=oauth_state");
  }
  const returned = url.searchParams.get("state") ?? "";
  if (!returned || st.provider !== provider || !safeEqual(st.state, returned)) redirect("/login?error=oauth_state");
  const code = url.searchParams.get("code");

  // ── connect PAVANI's Creator YouTube Analytics & Monetary Analytics (Owner / Creator Admin) ──
  if (st.mode === "ytanalytics") {
    const back = st.next?.startsWith("/dashboard/") ? st.next : "/dashboard/admin/revenue";
    const sep = back.includes("?") ? "&" : "?";
    const s = await getSession();
    const allowed = !!s && (can(s.user, "revenue.manage") || can(s.user, "revenue.view") || can(s.user, "youtube.analytics"));
    if (!allowed) redirect("/login");
    if (!code || provider !== "google") redirect(`${back}${sep}oauth=cancelled`);
    let result: Awaited<ReturnType<typeof exchangeAnalyticsCode>>;
    try {
      result = await exchangeAnalyticsCode(code, st.redirect ?? "");
    } catch (e) {
      console.error("[ytanalytics]", (e as Error).message);
      redirect(`${back}${sep}oauth=failed`);
    }
    const botId = process.env.YOUTUBE_CHAT_BOT_CHANNEL_ID || "";
    const expected = process.env.YOUTUBE_CHANNEL_ID || process.env.YOUTUBE_CHAT_CHANNEL_ID || "";
    if (botId && result.channel.id === botId) redirect(`${back}${sep}oauth=bot_channel`);
    if (expected && result.channel.id !== expected) redirect(`${back}${sep}oauth=wrong_channel`);
    await saveAnalyticsToken(result.refreshToken, result.channel, result.scopes, s!.user.id);
    await audit(s!.user.id, "youtube.analytics_oauth_connect", result.channel.id, {
      title: result.channel.title,
      monetary: result.scopes.includes("https://www.googleapis.com/auth/yt-analytics-monetary.readonly"),
    });
    redirect(`${back}${sep}oauth=connected`);
  }

  // ── connect PAVANI's YouTube channel for the chat bot (Owner / Super Admin only) ──
  if (st.mode === "ytowner") {
    const back = "/dashboard/admin/ytbot/settings";
    const s = await getSession();
    if (!s || !can(s.user, "ytbot.security")) redirect("/login");
    if (!code || provider !== "google") redirect(`${back}?owner=cancelled`);
    let result: Awaited<ReturnType<typeof exchangeOwnerCode>>;
    try {
      result = await exchangeOwnerCode(code, st.redirect ?? "");
    } catch (e) {
      console.error("[ytowner]", (e as Error).message);
      redirect(`${back}?owner=failed`);
    }
    const expected = process.env.YOUTUBE_CHANNEL_ID || process.env.YOUTUBE_CHAT_CHANNEL_ID || "";
    if (expected && result.channel.id !== expected) redirect(`${back}?owner=wrong_channel`);
    await saveOwnerToken(result.refreshToken, result.channel, s.user.id);
    await audit(s.user.id, "ytbot.owner_connect", result.channel.id, { title: result.channel.title });
    redirect(`${back}?owner=connected`);
  }
  // Guildmate onboarding (/account/connect) gets its errors back on its own page; everyone else on Security.
  const linkBack = st.next?.startsWith("/account/connect") ? "/account/connect" : "/dashboard/security";
  if (!code) redirect(st.mode === "link" ? `${linkBack}?error=cancelled` : "/login?error=oauth");

  let prof: OAuthProfile;
  try {
    prof = await fetchProfile(provider, code, st.redirect);
  } catch (e) {
    console.error("[oauth]", provider, (e as Error).message);
    redirect(st.mode === "link" ? `${linkBack}?error=oauth` : "/login?error=oauth");
  }

  // ── link to the signed-in account ──
  if (st.mode === "link") {
    const s = await getRawSession();
    if (!s || (s.user.totp_enabled && !s.mfaPassed)) redirect("/login");
    const other = (await sql<{ id: string }[]>`select id from users where ${col(provider)} = ${prof.id} and id <> ${s.user.id}`)[0];
    if (other) redirect(`${linkBack}?error=linked_elsewhere`);
    await linkFields(provider, prof, s.user.id);
    await audit(s.user.id, `auth.link_${provider}`);
    // No email on the account yet: adopt the provider's verified email (only if no other account uses it).
    if (!s.user.email && prof.email && prof.emailVerified) {
      const taken = await sql`select 1 from users where email = ${prof.email} and id <> ${s.user.id}`;
      if (!taken.length) {
        await sql`update users set email = ${prof.email}, email_verified_at = now(), updated_at = now() where id = ${s.user.id} and email is null`;
        await audit(s.user.id, "auth.email_from_provider", null, { provider });
      }
    }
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
    // Already signed in on this browser (e.g. with Google) and this Discord/Google account is new:
    // attach it to that account instead of creating a second, role-less account.
    const cur = await getRawSession();
    if (cur && !(cur.user.totp_enabled && !cur.mfaPassed)) {
      await linkFields(provider, prof, cur.user.id);
      await audit(cur.user.id, `auth.link_${provider}`, null, { via: "signed_in_login" });
      u = (await sql<UserRow[]>`select id, status, totp_enabled, must_change_password from users where id = ${cur.user.id}`)[0];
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
  const roles = (
    await sql<{ role_key: string }[]>`select role_key from user_roles where user_id = ${u.id}`
  ).map((r) => r.role_key);
  const next = resolvePostLoginRedirect(st.next || "/dashboard", roles);
  if (u.totp_enabled) redirect(`/login/2fa?next=${encodeURIComponent(next)}`);
  if (u.must_change_password) redirect("/account/change-password");
  redirect(next);
}
