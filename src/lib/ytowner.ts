import "server-only";
import { sql } from "./db";
import { decrypt, encrypt } from "./auth/crypto";
import { getKv, setHealth } from "./settings";
import type { LiveState } from "./youtube";

/**
 * Optional "channel owner" YouTube connection, used ONLY to find PAVANI's own unlisted and scheduled
 * broadcasts for the chat bot (liveBroadcasts.list needs the owner's OAuth; public scraping can't see
 * unlisted streams). Scope: youtube.readonly. The refresh token is AES-GCM encrypted with AUTH_SECRET
 * and stored in its own settings row — the website's analytics token (YOUTUBE_REFRESH_TOKEN) is
 * never read or replaced here. Results go to the bot API only, never to public pages or notifications.
 */
export const YT_OWNER_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const KEY = "secret:yt_owner";

type Stored = { token: string; channelId: string; channelTitle: string; connectedAt: string; by: string | null };
export type OwnerStatus = { connected: boolean; channelId: string | null; channelTitle: string | null; connectedAt: string | null; error: string | null };

async function load(): Promise<Stored | null> {
  const row = (await sql<{ value: Stored }[]>`select value from settings where key = ${KEY}`)[0];
  return row?.value ?? null;
}

export async function ownerStatus(): Promise<OwnerStatus> {
  const s = await load().catch(() => null);
  const h = await getKv<{ ok: boolean; error: string | null }>("health:yt_owner").catch(() => null);
  return {
    connected: !!s,
    channelId: s?.channelId ?? null,
    channelTitle: s?.channelTitle ?? null,
    connectedAt: s?.connectedAt ?? null,
    error: s && h && !h.ok ? h.error : null,
  };
}

export async function saveOwnerToken(refreshToken: string, channel: { id: string; title: string }, by: string | null) {
  const value: Stored = { token: encrypt(refreshToken), channelId: channel.id, channelTitle: channel.title, connectedAt: new Date().toISOString(), by };
  await sql`insert into settings (key, value, updated_at) values (${KEY}, ${sql.json(value as never)}, now())
            on conflict (key) do update set value = excluded.value, updated_at = now()`;
  access = null;
  cache = null;
}

export async function clearOwnerToken() {
  const s = await load();
  await sql`delete from settings where key = ${KEY}`;
  access = null;
  cache = null;
  if (s) {
    // best effort: revoke at Google so the token is dead, not just forgotten
    try {
      await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: decrypt(s.token) }), cache: "no-store" });
    } catch {}
  }
}

/** Exchange an authorization code (owner connect flow). Returns the refresh token + the channel it belongs to. */
export async function exchangeOwnerCode(code: string, redirect: string) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, grant_type: "authorization_code", code, redirect_uri: redirect }),
    cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; scope?: string; error?: string };
  if (!r.ok || !j.access_token) throw new Error(`token exchange failed (${j.error ?? r.status})`);
  if (!j.refresh_token) throw new Error("Google did not return a refresh token");
  if (!String(j.scope ?? "").includes("youtube")) throw new Error("YouTube permission was not granted");
  const ch = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { authorization: `Bearer ${j.access_token}` }, cache: "no-store" });
  const cj = (await ch.json().catch(() => ({}))) as { items?: { id: string; snippet?: { title?: string } }[] };
  const c = cj.items?.[0];
  if (!c) throw new Error("This Google account has no YouTube channel");
  return { refreshToken: j.refresh_token, channel: { id: c.id, title: c.snippet?.title ?? c.id } };
}

let access: { token: string; exp: number } | null = null;
async function ownerAccessToken(s: Stored): Promise<string | null> {
  if (access && access.exp > Date.now() + 60_000) return access.token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, refresh_token: decrypt(s.token), grant_type: "refresh_token" }),
    cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) {
    await setHealth("yt_owner", { ok: false, error: `Reconnect needed: ${j.error_description || j.error || r.status}` }).catch(() => {});
    return null;
  }
  access = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return access.token;
}

export type BotStream = {
  videoId: string;
  status: "live" | "upcoming";
  privacy: string | null;
  title: string;
  scheduledStart: string | null;
  startedAt: string | null;
  source: "owner" | "public";
};

type Broadcast = { id: string; snippet?: { title?: string; scheduledStartTime?: string; actualStartTime?: string; actualEndTime?: string }; status?: { lifeCycleStatus?: string; privacyStatus?: string } };

async function listBroadcasts(token: string, broadcastStatus: "active" | "upcoming"): Promise<Broadcast[]> {
  const q = new URLSearchParams({ part: "id,snippet,status", broadcastStatus, broadcastType: "all", maxResults: "10" });
  const r = await fetch(`https://www.googleapis.com/youtube/v3/liveBroadcasts?${q}`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  const j = (await r.json().catch(() => ({}))) as { items?: Broadcast[]; error?: { message?: string } };
  if (!r.ok) throw new Error(`liveBroadcasts ${broadcastStatus}: ${r.status} ${j.error?.message ?? ""}`.trim());
  return j.items ?? [];
}

// active broadcasts are checked at most every 40 s, upcoming ones every 5 min (≈1.4k quota units/day)
let cache: { at: number; upAt: number; active: BotStream[]; upcoming: BotStream[] } | null = null;

function toStream(b: Broadcast, status: "live" | "upcoming"): BotStream {
  return {
    videoId: b.id,
    status,
    privacy: b.status?.privacyStatus ?? null,
    title: b.snippet?.title ?? "",
    scheduledStart: b.snippet?.scheduledStartTime ?? null,
    startedAt: b.snippet?.actualStartTime ?? null,
    source: "owner",
  };
}

/** Owner-visible broadcasts (public, unlisted and private), live first then upcoming by start time. */
export async function ownerBroadcasts(): Promise<BotStream[] | null> {
  const s = await load().catch(() => null);
  if (!s) return null;
  const now = Date.now();
  if (cache && now - cache.at < 40_000) return [...cache.active, ...cache.upcoming];
  const token = await ownerAccessToken(s);
  if (!token) return cache ? [...cache.active, ...cache.upcoming] : [];
  try {
    const active = (await listBroadcasts(token, "active")).filter((b) => !b.snippet?.actualEndTime).map((b) => toStream(b, "live"));
    let upcoming = cache?.upcoming ?? [];
    let upAt = cache?.upAt ?? 0;
    if (now - upAt > 5 * 60_000) {
      upcoming = (await listBroadcasts(token, "upcoming"))
        .map((b) => toStream(b, "upcoming"))
        .sort((a, b) => new Date(a.scheduledStart ?? 0).getTime() - new Date(b.scheduledStart ?? 0).getTime());
      upAt = now;
    }
    cache = { at: now, upAt, active, upcoming: upcoming.filter((u) => !active.some((a) => a.videoId === u.videoId)) };
    await setHealth("yt_owner", { ok: true, error: null }).catch(() => {});
    return [...cache.active, ...cache.upcoming];
  } catch (e) {
    await setHealth("yt_owner", { ok: false, error: (e as Error).message.slice(0, 300) }).catch(() => {});
    cache = cache ? { ...cache, at: now } : { at: now, upAt: 0, active: [], upcoming: [] };
    return [...cache.active, ...cache.upcoming];
  }
}

/** Streams the chat bot may join: owner broadcasts (incl. unlisted/scheduled) + the public live/upcoming state. */
export async function botStreams(): Promise<{ ownerConnected: boolean; streams: BotStream[] }> {
  const [owner, pub] = await Promise.all([ownerBroadcasts().catch(() => null), getKv<LiveState>("yt:live").catch(() => null)]);
  const streams: BotStream[] = [...(owner ?? [])];
  if (pub?.videoId && (pub.status === "live" || pub.status === "upcoming") && !streams.some((s) => s.videoId === pub.videoId)) {
    streams.push({ videoId: pub.videoId, status: pub.status, privacy: "public", title: pub.title ?? "", scheduledStart: pub.scheduledStart, startedAt: pub.startedAt, source: "public" });
  }
  streams.sort((a, b) => (a.status === b.status ? 0 : a.status === "live" ? -1 : 1));
  return { ownerConnected: owner !== null, streams };
}
