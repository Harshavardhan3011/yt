import "server-only";
import { cached, invalidate } from "./cache";
import { getCreatorAccessToken } from "./ytanalytics-oauth";
import { sql } from "./db";
import { istDay } from "./utils";

/** YouTube Analytics API v2 (uses Creator OAuth token with yt-analytics.readonly). */
const BASE = "https://youtubeanalytics.googleapis.com/v2/reports";

export type Table = { headers: string[]; rows: (string | number)[][] };
export type ReportStatus = "ok" | "not_configured" | "missing_permissions" | "delayed" | "api_error";
export type Result<T> = {
  data: T | null;
  error: string | null;
  status: ReportStatus;
};

export function invalidateAnalyticsCache() {
  invalidate("yta:");
}

export class AnalyticsApiError extends Error {
  status: ReportStatus;
  constructor(message: string, status: ReportStatus) {
    super(message);
    this.status = status;
  }
}

export async function queryYtAnalyticsReport(
  params: Record<string, string | number | undefined>,
  opts: { forceRefresh?: boolean } = {},
): Promise<Table> {
  const exec = async (forceToken: boolean) => {
    const token = await getCreatorAccessToken({ forceRefresh: forceToken });
    if (!token) {
      throw new AnalyticsApiError(
        "Creator YouTube Analytics OAuth is not connected or failed to refresh.",
        "not_configured",
      );
    }
    const u = new URL(BASE);
    u.searchParams.set("ids", "channel==MINE");
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") u.searchParams.set(k, String(v));
    }
    const res = await fetch(u, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await res.json().catch(() => ({}))) as {
      columnHeaders?: { name: string }[];
      rows?: (string | number)[][];
      error?: { message?: string; status?: string; code?: number };
    };
    return { res, j };
  };

  let { res, j } = await exec(!!opts.forceRefresh);
  if (res.status === 401 && !opts.forceRefresh) {
    ({ res, j } = await exec(true));
  }

  if (!res.ok) {
    const msg = j.error?.message ?? `HTTP ${res.status}`;
    if (res.status === 401 || (res.status === 403 && /scope|insufficient|permission|forbidden/i.test(msg))) {
      throw new AnalyticsApiError(
        `Missing YouTube Analytics permission: ${msg}`,
        "missing_permissions",
      );
    }
    throw new AnalyticsApiError(msg, "api_error");
  }
  return { headers: (j.columnHeaders ?? []).map((c) => c.name), rows: j.rows ?? [] };
}

function q(params: Record<string, string | number | undefined>, opts: { force?: boolean } = {}) {
  const key = `yta:${JSON.stringify(params)}`;
  if (opts.force) {
    return queryYtAnalyticsReport(params, { forceRefresh: true });
  }
  return cached(key, 10 * 60_000, () => queryYtAnalyticsReport(params));
}

async function safe<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    const empty = Array.isArray(data) ? data.length === 0 : data === null;
    return { data, error: null, status: empty ? "delayed" : "ok" };
  } catch (e: unknown) {
    if (e instanceof AnalyticsApiError) {
      return { data: null, error: e.message, status: e.status };
    }
    return { data: null, error: String((e as Error)?.message ?? e), status: "api_error" };
  }
}

export const toObjects = (t: Table) =>
  t.rows.map((r) => Object.fromEntries(t.headers.map((h, i) => [h, r[i]])) as Record<string, any>);

/** Most recent day YouTube Analytics has finalized processing (typically 2–3 days behind IST). */
export async function latestReportingDate(): Promise<string | null> {
  const end = istDay();
  const start = istDay(new Date(Date.now() - 16 * 86400_000));
  const r = await safe(() => q({ startDate: start, endDate: end, metrics: "views", dimensions: "day", sort: "day" }));
  const rows = r.data?.rows ?? [];
  for (let i = rows.length - 1; i >= 0; i--) {
    if (Number(rows[i][1]) > 0) return String(rows[i][0]);
  }
  return rows.length ? String(rows[rows.length - 1][0]) : null;
}

export async function fetchOverviewAnalytics(start: string, end: string, videoId?: string, force = false) {
  const filters = videoId ? `video==${videoId}` : undefined;
  const base = { startDate: start, endDate: end, filters };
  const [totals, daily] = await Promise.all([
    safe(async () =>
      toObjects(
        await q(
          {
            ...base,
            metrics:
              "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares",
          },
          { force },
        ),
      )[0] ?? null,
    ),
    safe(async () =>
      toObjects(
        await q(
          {
            ...base,
            metrics: "views,estimatedMinutesWatched,subscribersGained,subscribersLost,likes,comments,shares",
            dimensions: "day",
            sort: "day",
          },
          { force },
        ),
      ),
    ),
  ]);
  const publishedCounts = await sql<{ kind: string; n: number }[]>`
    select kind, count(*)::int as n
    from yt_videos
    where published_at >= ${start}::date and published_at < (${end}::date + interval '1 day')
    group by kind`;
  return { totals, daily, publishedCounts };
}

export async function fetchContentAnalytics(start: string, end: string, force = false) {
  const base = { startDate: start, endDate: end };
  const [topVideos, byContentType, dbSummary, recentUploads] = await Promise.all([
    safe(async () =>
      toObjects(
        await q(
          {
            ...base,
            metrics: "views,estimatedMinutesWatched,averageViewDuration,likes,comments,shares,subscribersGained",
            dimensions: "video",
            sort: "-views",
            maxResults: 25,
          },
          { force },
        ),
      ),
    ),
    safe(async () =>
      toObjects(
        await q(
          {
            ...base,
            metrics: "views,estimatedMinutesWatched,averageViewDuration,subscribersGained,likes",
            dimensions: "creatorContentType",
            sort: "-views",
          },
          { force },
        ),
      ),
    ),
    sql<{ kind: string; count: number; total_views: number; total_likes: number; total_comments: number }[]>`
      select kind, count(*)::int as count,
             coalesce(sum(views), 0)::bigint::int as total_views,
             coalesce(sum(likes), 0)::bigint::int as total_likes,
             coalesce(sum(comments), 0)::bigint::int as total_comments
      from yt_videos
      group by kind`,
    sql<{ id: string; title: string; thumbnail: string | null; kind: string; published_at: Date | null; views: number | null; likes: number | null; duration_s: number | null }[]>`
      select id, title, thumbnail, kind, published_at, views, likes, duration_s
      from yt_videos
      where kind in ('video','short','replay','live')
      order by published_at desc nulls last
      limit 18`,
  ]);

  const topIds = (topVideos.data ?? []).map((r) => String(r.video));
  const videoMeta = topIds.length
    ? await sql<{ id: string; title: string; thumbnail: string | null; kind: string; published_at: Date | null; duration_s: number | null }[]>`
        select id, title, thumbnail, kind, published_at, duration_s from yt_videos where id = any(${topIds})`
    : [];

  return { topVideos, byContentType, dbSummary, recentUploads, videoMeta };
}

export async function fetchAudienceAnalytics(start: string, end: string, videoId?: string, force = false) {
  const filters = videoId ? `video==${videoId}` : undefined;
  const base = { startDate: start, endDate: end, filters };
  const [traffic, devices, geo, demo, subscribed, dailySubs] = await Promise.all([
    safe(async () =>
      toObjects(await q({ ...base, metrics: "views,estimatedMinutesWatched", dimensions: "insightTrafficSourceType", sort: "-views" }, { force })),
    ),
    safe(async () =>
      toObjects(await q({ ...base, metrics: "views,estimatedMinutesWatched", dimensions: "deviceType", sort: "-views" }, { force })),
    ),
    safe(async () =>
      toObjects(await q({ ...base, metrics: "views,estimatedMinutesWatched", dimensions: "country", sort: "-views", maxResults: 15 }, { force })),
    ),
    safe(async () =>
      toObjects(await q({ ...base, metrics: "viewerPercentage", dimensions: "ageGroup,gender", sort: "ageGroup" }, { force })),
    ),
    safe(async () =>
      toObjects(await q({ ...base, metrics: "views,estimatedMinutesWatched,averageViewDuration", dimensions: "subscribedStatus" }, { force })),
    ),
    safe(async () =>
      toObjects(await q({ ...base, metrics: "subscribersGained,subscribersLost", dimensions: "day", sort: "day" }, { force })),
    ),
  ]);
  return { traffic, devices, geo, demo, subscribed, dailySubs };
}

export async function fetchLiveAnalytics(start: string, end: string, force = false) {
  const [liveReport, liveVsVod, liveVideosReport, streamRows, botStreamRows] = await Promise.all([
    safe(async () =>
      toObjects(
        await q(
          {
            startDate: start,
            endDate: end,
            filters: "liveOrOnDemand==LIVE",
            metrics: "views,estimatedMinutesWatched,averageViewDuration,likes,comments,shares,subscribersGained",
          },
          { force },
        ),
      )[0] ?? null,
    ),
    safe(async () =>
      toObjects(await q({ startDate: start, endDate: end, metrics: "views,estimatedMinutesWatched,averageViewDuration", dimensions: "liveOrOnDemand" }, { force })),
    ),
    safe(async () =>
      toObjects(
        await q(
          {
            startDate: start,
            endDate: end,
            filters: "liveOrOnDemand==LIVE",
            metrics: "views,estimatedMinutesWatched,averageViewDuration,likes,subscribersGained",
            dimensions: "video",
            sort: "-views",
            maxResults: 20,
          },
          { force },
        ),
      ),
    ),
    sql<{
      id: string;
      title: string;
      thumbnail: string | null;
      kind: string;
      published_at: Date | null;
      actual_start: Date | null;
      actual_end: Date | null;
      duration_s: number | null;
      views: number | null;
      likes: number | null;
      concurrent_viewers: number | null;
    }[]>`
      select id, title, thumbnail, kind, published_at, actual_start, actual_end, duration_s, views, likes, concurrent_viewers
      from yt_videos
      where kind in ('live', 'replay', 'upcoming')
      order by coalesce(actual_start, scheduled_start, published_at) desc nulls last
      limit 30`,
    sql<{
      video_id: string;
      title: string | null;
      started_at: Date;
      ended_at: Date | null;
      messages: number;
      bot_messages: number;
      ai_replies: number;
      commands: number;
      unique_chatters: number;
      moderation_actions: number;
    }[]>`
      select video_id, title, started_at, ended_at, messages, bot_messages, ai_replies, commands, unique_chatters, moderation_actions
      from ytbot_streams
      order by started_at desc
      limit 30`,
  ]);
  return { liveReport, liveVsVod, liveVideosReport, streamRows, botStreamRows };
}

export async function analyticsBundle(start: string, end: string, videoId?: string) {
  const [ov, content, aud] = await Promise.all([
    fetchOverviewAnalytics(start, end, videoId),
    videoId ? Promise.resolve(null) : fetchContentAnalytics(start, end),
    fetchAudienceAnalytics(start, end, videoId),
  ]);
  return {
    totals: ov.totals,
    daily: ov.daily,
    top: content?.topVideos ?? { data: null, error: null, status: "ok" as ReportStatus },
    traffic: aud.traffic,
    devices: aud.devices,
    geo: aud.geo,
    demo: aud.demo,
    ctype: content?.byContentType ?? { data: null, error: null, status: "ok" as ReportStatus },
    subscribed: aud.subscribed,
  };
}

export const TRAFFIC_LABELS: Record<string, string> = {
  YT_SEARCH: "YouTube search",
  SUBSCRIBER: "Subscriptions feed",
  BROWSE: "Browse / Home",
  RELATED_VIDEO: "Suggested videos",
  EXT_URL: "External sites",
  NO_LINK_OTHER: "Direct / unknown",
  PLAYLIST: "Playlists",
  YT_CHANNEL: "Channel pages",
  SHORTS: "Shorts feed",
  NOTIFICATION: "Notifications",
  YT_OTHER_PAGE: "Other YouTube pages",
  END_SCREEN: "End screens",
  ANNOTATION: "Cards",
  HASHTAGS: "Hashtags",
  LIVE_REDIRECT: "Live redirect",
  SOUND_PAGE: "Sound pages",
  VIDEO_REMIXES: "Remixes",
  CAMPAIGN_CARD: "Campaign cards",
  PRODUCT_PAGE: "Product pages",
  ADVERTISING: "Ads",
  YT_PLAYLIST_PAGE: "Playlist page",
  IMMERSIVE_LIVE: "Live feed",
};

export const CONTENT_TYPE_LABELS: Record<string, string> = {
  videoOnDemand: "Long-form Videos",
  shorts: "Shorts",
  liveStream: "Live streams",
  story: "Stories",
  UNSPECIFIED: "Other",
};
