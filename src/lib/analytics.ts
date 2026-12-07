import "server-only";
import { cached } from "./cache";
import { getAccessToken } from "./youtube";

/** YouTube Analytics API v2 (needs the yt-analytics.readonly scope on the owner's refresh token). */
const BASE = "https://youtubeanalytics.googleapis.com/v2/reports";

export type Table = { headers: string[]; rows: (string | number)[][] };
export type Result<T> = { data: T | null; error: string | null };

async function report(params: Record<string, string | number | undefined>): Promise<Table> {
  const token = await getAccessToken();
  if (!token) throw new Error("YouTube OAuth isn't connected (missing refresh token).");
  const u = new URL(BASE);
  u.searchParams.set("ids", "channel==MINE");
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") u.searchParams.set(k, String(v));
  const res = await fetch(u, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as { columnHeaders?: { name: string }[]; rows?: (string | number)[][]; error?: { message?: string; status?: string } };
  if (!res.ok) {
    const msg = j.error?.message ?? `HTTP ${res.status}`;
    if (res.status === 403 && /scope|insufficient/i.test(msg)) throw new Error("The connected Google account hasn't granted YouTube Analytics access (yt-analytics.readonly). Re-authorize the refresh token with that scope.");
    throw new Error(msg);
  }
  return { headers: (j.columnHeaders ?? []).map((c) => c.name), rows: j.rows ?? [] };
}

function q(params: Record<string, string | number | undefined>) {
  return cached(`yta:${JSON.stringify(params)}`, 10 * 60_000, () => report(params));
}
async function safe<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { data: await fn(), error: null };
  } catch (e: any) {
    return { data: null, error: String(e?.message ?? e) };
  }
}
const toObjs = (t: Table) => t.rows.map((r) => Object.fromEntries(t.headers.map((h, i) => [h, r[i]])) as Record<string, any>);

/** Most recent day YouTube has finished processing (usually 2–3 days behind). */
export async function latestReportingDate(): Promise<string | null> {
  const end = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const start = new Date(Date.now() - 14 * 86400_000).toISOString().slice(0, 10);
  const r = await safe(() => q({ startDate: start, endDate: end, metrics: "views", dimensions: "day", sort: "day" }));
  const rows = r.data?.rows ?? [];
  for (let i = rows.length - 1; i >= 0; i--) if (Number(rows[i][1]) > 0) return String(rows[i][0]);
  return rows.length ? String(rows[rows.length - 1][0]) : null;
}

export async function analyticsBundle(start: string, end: string, videoId?: string) {
  const f = videoId ? `video==${videoId}` : undefined;
  const base = { startDate: start, endDate: end, filters: f };
  const [totals, daily, top, traffic, devices, geo, demo, ctype, live, subscribed] = await Promise.all([
    safe(async () =>
      toObjs(await q({ ...base, metrics: "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares" }))[0] ?? null,
    ),
    safe(async () => toObjs(await q({ ...base, metrics: "views,estimatedMinutesWatched,subscribersGained,subscribersLost,likes", dimensions: "day", sort: "day" }))),
    videoId
      ? Promise.resolve({ data: null, error: null } as Result<Record<string, any>[]>)
      : safe(async () => toObjs(await q({ ...base, metrics: "views,estimatedMinutesWatched,averageViewDuration,likes,subscribersGained", dimensions: "video", sort: "-views", maxResults: 15 }))),
    safe(async () => toObjs(await q({ ...base, metrics: "views,estimatedMinutesWatched", dimensions: "insightTrafficSourceType", sort: "-views" }))),
    safe(async () => toObjs(await q({ ...base, metrics: "views,estimatedMinutesWatched", dimensions: "deviceType", sort: "-views" }))),
    safe(async () => toObjs(await q({ ...base, metrics: "views,estimatedMinutesWatched", dimensions: "country", sort: "-views", maxResults: 12 }))),
    safe(async () => toObjs(await q({ ...base, metrics: "viewerPercentage", dimensions: "ageGroup,gender", sort: "ageGroup" }))),
    videoId
      ? Promise.resolve({ data: null, error: null } as Result<Record<string, any>[]>)
      : safe(async () => toObjs(await q({ ...base, metrics: "views,estimatedMinutesWatched,subscribersGained", dimensions: "creatorContentType", sort: "-views" }))),
    safe(async () => toObjs(await q({ ...base, metrics: "views,estimatedMinutesWatched", dimensions: "liveOrOnDemand" }))),
    safe(async () => toObjs(await q({ ...base, metrics: "views,estimatedMinutesWatched,averageViewDuration", dimensions: "subscribedStatus" }))),
  ]);
  return { totals, daily, top, traffic, devices, geo, demo, ctype, live, subscribed };
}

export const TRAFFIC_LABELS: Record<string, string> = {
  YT_SEARCH: "YouTube search", SUBSCRIBER: "Subscriptions feed", BROWSE: "Browse / Home", RELATED_VIDEO: "Suggested videos", EXT_URL: "External sites",
  NO_LINK_OTHER: "Direct / unknown", PLAYLIST: "Playlists", YT_CHANNEL: "Channel pages", SHORTS: "Shorts feed", NOTIFICATION: "Notifications",
  YT_OTHER_PAGE: "Other YouTube pages", END_SCREEN: "End screens", ANNOTATION: "Cards", HASHTAGS: "Hashtags", LIVE_REDIRECT: "Live redirect",
  SOUND_PAGE: "Sound pages", VIDEO_REMIXES: "Remixes", CAMPAIGN_CARD: "Campaign cards", PRODUCT_PAGE: "Product pages", ADVERTISING: "Ads",
  YT_PLAYLIST_PAGE: "Playlist page", IMMERSIVE_LIVE: "Live feed",
};
export const CONTENT_TYPE_LABELS: Record<string, string> = { videoOnDemand: "Videos", shorts: "Shorts", liveStream: "Live streams", story: "Stories", UNSPECIFIED: "Other" };
