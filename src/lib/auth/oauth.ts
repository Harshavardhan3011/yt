import "server-only";
import { siteUrl } from "@/lib/utils";
import { canonicalSiteOrigin, isLocalHost, stripPort } from "@/lib/auth/cookie";

export type Provider = "google" | "discord";
export type OAuthMode = "login" | "link" | "ytowner" | "ytanalytics" | "ytmember";
export type OAuthProfile = {
  id: string;
  email: string | null;
  emailVerified: boolean;
  name: string;
  avatar: string | null;
  username?: string | null;
};

export function isProvider(p: string): p is Provider {
  return p === "google" || p === "discord";
}

export function providerConfigured(p: Provider) {
  return p === "google"
    ? !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
    : !!(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET);
}

export function redirectUri(p: Provider, origin?: string) {
  return origin ? `${origin}/api/auth/${p}/callback` : siteUrl(`/api/auth/${p}/callback`);
}

/**
 * Resolves the canonical origin for OAuth initiation and callback registration.
 * Shared parent cookies (`.payxa.in`) allow `pg.payxa.in` and `pavanigaming.payxa.in`
 * to maintain the same session while always routing OAuth through NEXT_PUBLIC_SITE_URL.
 */
export function oauthOrigin(req: Request): { origin: string; canonical: boolean } {
  const url = new URL(req.url);
  const rawHost = req.headers.get("x-forwarded-host") ?? url.host;
  const host = (rawHost.split(",")[0] ?? "").trim();
  const rawProto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const proto = (rawProto.split(",")[0] ?? "").trim() || "https";
  const here = `${proto}://${host}`;
  if (isLocalHost(host)) return { origin: here, canonical: true };

  const site = canonicalSiteOrigin(here);
  const hereHost = stripPort(host);
  const siteHost = stripPort(new URL(site).host);
  return { origin: site, canonical: hereHost === siteHost };
}

export function authorizeUrl(
  p: Provider,
  state: string,
  redirect = redirectUri(p),
  opts?: { mode?: OAuthMode },
) {
  if (p === "google") {
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: redirect,
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    }).toString();
    return u.toString();
  }

  const u = new URL("https://discord.com/oauth2/authorize");
  const params: Record<string, string> = {
    client_id: process.env.DISCORD_CLIENT_ID!,
    redirect_uri: redirect,
    response_type: "code",
    scope: "identify email",
    state,
  };
  // Explicitly request consent when linking Discord so mobile/desktop browsers confirm the right Discord account.
  if (opts?.mode === "link") {
    params.prompt = "consent";
  }
  u.search = new URLSearchParams(params).toString();
  return u.toString();
}

async function exchange(p: Provider, code: string, redirect: string): Promise<string> {
  const body = new URLSearchParams({
    client_id: p === "google" ? process.env.GOOGLE_CLIENT_ID! : process.env.DISCORD_CLIENT_ID!,
    client_secret: p === "google" ? process.env.GOOGLE_CLIENT_SECRET! : process.env.DISCORD_CLIENT_SECRET!,
    grant_type: "authorization_code",
    code,
    redirect_uri: redirect,
  });
  const url = p === "google" ? "https://oauth2.googleapis.com/token" : "https://discord.com/api/oauth2/token";
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!r.ok || !j.access_token) throw new Error(`token exchange failed (${j.error ?? r.status})`);
  return j.access_token;
}

export async function fetchProfile(p: Provider, code: string, redirect = redirectUri(p)): Promise<OAuthProfile> {
  const access = await exchange(p, code, redirect);
  if (p === "google") {
    const r = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { authorization: `Bearer ${access}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const j = (await r.json()) as { sub: string; email?: string; email_verified?: boolean; name?: string; picture?: string };
    if (!j.sub) throw new Error("no google profile");
    return {
      id: j.sub,
      email: j.email?.toLowerCase() ?? null,
      emailVerified: !!j.email_verified,
      name: j.name || j.email?.split("@")[0] || "Fan",
      avatar: j.picture ?? null,
    };
  }

  const r = await fetch("https://discord.com/api/users/@me", {
    headers: { authorization: `Bearer ${access}` },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const j = (await r.json()) as {
    id: string;
    username: string;
    global_name?: string | null;
    email?: string | null;
    verified?: boolean;
    avatar?: string | null;
  };
  if (!j.id) throw new Error("no discord profile");
  return {
    id: j.id,
    email: j.email?.toLowerCase() ?? null,
    emailVerified: !!j.verified,
    name: j.global_name || j.username,
    username: j.username,
    avatar: j.avatar ? `https://cdn.discordapp.com/avatars/${j.id}/${j.avatar}.png?size=256` : null,
  };
}
