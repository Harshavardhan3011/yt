import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { authorizeUrl, isProvider, oauthOrigin, providerConfigured, redirectUri, type OAuthMode } from "@/lib/auth/oauth";
import { encrypt, sha256, token } from "@/lib/auth/crypto";
import { OAUTH_COOKIE, sessionCookieOptions } from "@/lib/auth/cookie";
import { isFirebaseServerConfigured } from "@/lib/firebase/verify";
import { can, getSession, inspectSession } from "@/lib/auth/session";
import { YT_OWNER_SCOPE } from "@/lib/ytowner";
import { YT_ANALYTICS_SCOPE } from "@/lib/ytanalytics-oauth";
import { YT_MEMBER_SCOPE } from "@/lib/youtube-member";

export const dynamic = "force-dynamic";

function sanitizeNext(raw: string | null | undefined, fallback = ""): string {
  if (!raw) return fallback;
  return raw.startsWith("/") && !raw.startsWith("//") ? raw : fallback;
}

/** Starts Discord (or fallback Google) sign-in or authenticated account linking. */
export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const url = new URL(req.url);
  const rawNext = sanitizeNext(url.searchParams.get("next"));
  const rawMode = url.searchParams.get("mode");
  const mode: OAuthMode =
    rawMode === "link"
      ? "link"
      : rawMode === "ytowner"
        ? "ytowner"
        : rawMode === "ytanalytics"
          ? "ytanalytics"
          : rawMode === "ytmember"
            ? "ytmember"
            : "login";

  if (!isProvider(provider)) return new Response("Unknown provider", { status: 404 });

  if (mode === "ytmember") {
    const safeBack =
      rawNext.startsWith("/dashboard/profile")
        ? "/dashboard/profile"
        : rawNext.startsWith("/account/connect")
          ? "/account/connect"
          : "/dashboard/security";
    if (provider !== "google" || !providerConfigured("google")) redirect(`${safeBack}?yt_error=unavailable`);

    const insp = await inspectSession();
    if (insp.state === "network_error") redirect(`${safeBack}?yt_error=network`);
    if (insp.state === "mfa_required") redirect(`/login/2fa?next=${encodeURIComponent(url.pathname + url.search)}`);
    if (insp.state === "password_change_required") redirect("/account/change-password");
    if (insp.state === "setup_2fa_required") redirect("/account/2fa?required=1");
    if (
      insp.state === "unauthenticated" ||
      insp.state === "expired" ||
      insp.state === "revoked" ||
      insp.state === "suspended"
    ) {
      redirect(`/login?next=${encodeURIComponent(safeBack)}`);
    }

    const s = insp.session;
    const { origin, canonical } = oauthOrigin(req);
    if (!canonical) redirect(`${origin}${url.pathname}${url.search}`);
    const state = token(24);
    const redirectTo = redirectUri("google", origin);

    await sql`
      insert into oauth_states (id, provider, mode, user_id, session_id, origin, redirect_uri, next_path, expires_at)
      values (${sha256(state)}, 'google', 'ytmember', ${s.user.id}, ${s.id}, ${origin}, ${redirectTo}, ${safeBack}, now() + interval '15 minutes')`;

    const jar = await cookies();
    const originUrl = new URL(origin);
    jar.set(
      OAUTH_COOKIE,
      encrypt(JSON.stringify({ state, provider, mode, userId: s.user.id, redirect: redirectTo, next: safeBack })),
      sessionCookieOptions({ host: originUrl.host, proto: originUrl.protocol.replace(":", ""), maxAgeSeconds: 900 }),
    );
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: redirectTo,
      response_type: "code",
      scope: YT_MEMBER_SCOPE,
      access_type: "offline",
      prompt: "consent select_account",
      state,
    }).toString();
    redirect(u.toString());
  }

  if (mode === "ytowner" || mode === "ytanalytics") {
    const isAnalytics = mode === "ytanalytics";
    const backFail = isAnalytics ? "/dashboard/admin/revenue?oauth=unavailable" : "/dashboard/admin/ytbot/settings?owner=unavailable";
    if (provider !== "google" || !providerConfigured("google")) redirect(backFail);
    const s = await getSession();
    const allowed = isAnalytics
      ? can(s?.user, "revenue.manage") || can(s?.user, "revenue.view") || can(s?.user, "youtube.analytics")
      : can(s?.user, "ytbot.security");
    if (!s || !allowed) {
      redirect(`/login?next=${encodeURIComponent(isAnalytics ? "/dashboard/admin/revenue" : "/dashboard/admin/ytbot/settings")}`);
    }
    const { origin, canonical } = oauthOrigin(req);
    if (!canonical) redirect(`${origin}${url.pathname}${url.search}`);
    const state = token(24);
    const redirectTo = redirectUri("google", origin);
    const safeBack = rawNext.startsWith("/dashboard/")
      ? rawNext
      : isAnalytics
        ? "/dashboard/admin/revenue"
        : "/dashboard/admin/ytbot/settings";

    await sql`
      insert into oauth_states (id, provider, mode, user_id, session_id, origin, redirect_uri, next_path, expires_at)
      values (${sha256(state)}, 'google', ${mode}, ${s.user.id}, ${s.id}, ${origin}, ${redirectTo}, ${safeBack}, now() + interval '15 minutes')`;

    const jar = await cookies();
    const originUrl = new URL(origin);
    jar.set(
      OAUTH_COOKIE,
      encrypt(JSON.stringify({ state, provider, mode, userId: s.user.id, redirect: redirectTo, next: safeBack })),
      sessionCookieOptions({ host: originUrl.host, proto: originUrl.protocol.replace(":", ""), maxAgeSeconds: 900 }),
    );
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: redirectTo,
      response_type: "code",
      scope: isAnalytics ? YT_ANALYTICS_SCOPE : YT_OWNER_SCOPE,
      access_type: "offline",
      prompt: "consent select_account",
      state,
    }).toString();
    redirect(u.toString());
  }

  if (provider === "google" && isFirebaseServerConfigured()) {
    if (mode === "link") redirect(rawNext || "/dashboard/security");
    redirect(rawNext ? `/login?next=${encodeURIComponent(rawNext)}` : "/login");
  }
  if (!providerConfigured(provider)) {
    redirect(mode === "link" ? "/dashboard/security?error=oauth" : "/login?error=oauth");
  }

  const { origin, canonical } = oauthOrigin(req);
  if (!canonical) redirect(`${origin}${url.pathname}${url.search}`);

  let boundUserId: string | null = null;
  let boundSessionId: string | null = null;

  if (mode === "link") {
    const linkFallback = rawNext.startsWith("/account/connect") ? "/account/connect" : "/dashboard/security";
    const insp = await inspectSession();
    if (insp.state === "network_error") redirect(`${linkFallback}?error=network`);
    if (insp.state === "mfa_required") redirect(`/login/2fa?next=${encodeURIComponent(url.pathname + url.search)}`);
    if (
      insp.state === "unauthenticated" ||
      insp.state === "expired" ||
      insp.state === "revoked" ||
      insp.state === "suspended"
    ) {
      const reason = insp.state === "expired" || insp.state === "revoked" ? `&reason=${insp.state}` : "";
      redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}${reason}`);
    }
    boundUserId = insp.session.user.id;
    boundSessionId = insp.session.id;
  }

  const state = token(24);
  const redirectTo = redirectUri(provider, origin);
  const safeNext =
    rawNext ||
    (mode === "link" ? `/dashboard/security?linked=${provider}` : "");

  await sql`
    insert into oauth_states (id, provider, mode, user_id, session_id, origin, redirect_uri, next_path, expires_at)
    values (${sha256(state)}, ${provider}, ${mode}, ${boundUserId}, ${boundSessionId}, ${origin}, ${redirectTo}, ${safeNext}, now() + interval '15 minutes')`;

  const jar = await cookies();
  const originUrl = new URL(origin);
  jar.set(
    OAUTH_COOKIE,
    encrypt(
      JSON.stringify({
        state,
        provider,
        mode,
        userId: boundUserId,
        redirect: redirectTo,
        next: safeNext,
      }),
    ),
    sessionCookieOptions({ host: originUrl.host, proto: originUrl.protocol.replace(":", ""), maxAgeSeconds: 900 }),
  );
  redirect(authorizeUrl(provider, state, redirectTo, { mode }));
}
