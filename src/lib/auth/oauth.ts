import "server-only";
import { siteUrl } from "@/lib/utils";

export type Provider = "google" | "discord";
export type OAuthProfile = { id: string; email: string | null; emailVerified: boolean; name: string; avatar: string | null; username?: string | null };

export function isProvider(p: string): p is Provider {
  return p === "google" || p === "discord";
}

export function providerConfigured(p: Provider) {
  return p === "google"
    ? !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
    : !!(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET);
}

export function redirectUri(p: Provider) {
  return siteUrl(`/api/auth/${p}/callback`);
}

export function authorizeUrl(p: Provider, state: string) {
  if (p === "google") {
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: redirectUri(p),
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    }).toString();
    return u.toString();
  }
  const u = new URL("https://discord.com/oauth2/authorize");
  u.search = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID!,
    redirect_uri: redirectUri(p),
    response_type: "code",
    scope: "identify email",
    state,
    prompt: "none",
  }).toString();
  return u.toString();
}

async function exchange(p: Provider, code: string): Promise<string> {
  const body = new URLSearchParams({
    client_id: p === "google" ? process.env.GOOGLE_CLIENT_ID! : process.env.DISCORD_CLIENT_ID!,
    client_secret: p === "google" ? process.env.GOOGLE_CLIENT_SECRET! : process.env.DISCORD_CLIENT_SECRET!,
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(p),
  });
  const url = p === "google" ? "https://oauth2.googleapis.com/token" : "https://discord.com/api/oauth2/token";
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, cache: "no-store" });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!r.ok || !j.access_token) throw new Error(`token exchange failed (${j.error ?? r.status})`);
  return j.access_token;
}

export async function fetchProfile(p: Provider, code: string): Promise<OAuthProfile> {
  const access = await exchange(p, code);
  if (p === "google") {
    const r = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${access}` }, cache: "no-store" });
    const j = (await r.json()) as { sub: string; email?: string; email_verified?: boolean; name?: string; picture?: string };
    if (!j.sub) throw new Error("no google profile");
    return { id: j.sub, email: j.email?.toLowerCase() ?? null, emailVerified: !!j.email_verified, name: j.name || j.email?.split("@")[0] || "Fan", avatar: j.picture ?? null };
  }
  const r = await fetch("https://discord.com/api/users/@me", { headers: { authorization: `Bearer ${access}` }, cache: "no-store" });
  const j = (await r.json()) as { id: string; username: string; global_name?: string | null; email?: string | null; verified?: boolean; avatar?: string | null };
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
