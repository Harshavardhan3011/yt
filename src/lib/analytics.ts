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
    if (/query is not supported/i.test(msg)) {
      // Metric/dimension/filter combination outside every documented report. Name the combo so it can be fixed.
      throw new AnalyticsApiError(
        `YouTube rejected this metric combination (${params.metrics ?? "?"}${params.dimensions ? ` by ${params.dimensions}` : ""}${params.filters ? ` where ${params.filters}` : ""}).`,
        "api_error",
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
    // "Playback details" report: creatorContentType only pairs with views / watch time / avg duration.
    safe(async () =>
      toObjects(
        await q({ ...base, metrics: "views,estimatedMinutesWatched,averageViewDuration", dimensions: "creatorContentType" }, { force }),
      ).sort((a, b) => Number(b.views ?? 0) - Number(a.views ?? 0)),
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

/** YouTube returns creatorContentType in UPPER_SNAKE (LIVE_STREAM); older code used camelCase. */
export const isLiveStreamType = (v: unknown) => /^(LIVE_STREAM|liveStream)$/.test(String(v ?? ""));

export type LiveTotals = { views: number; estimatedMinutesWatched: number; averageViewDuration: number };
export type LiveContentTotals = {
  views: number;
  estimatedMinutesWatched: number;
  /** derived: watch time ÷ views (YouTube doesn't sum averages across days) */
  averageViewDuration: number | null;
  likes: number;
  comments: number;
  shares: number;
  subscribersGained: number;
  days: number;
};
export type ConcurrentStats = { peakConcurrentViewers: number | null; averageConcurrentViewers: number | null };

const n0 = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Live analytics, split so every request matches one documented YouTube Analytics report:
 *  - liveOrOnDemand (filter or dimension) only works with views / redViews / estimatedMinutesWatched /
 *    averageViewDuration ("Playback details" + "Top videos with playback detail filters"). Never with
 *    likes, comments, shares, subscribers or averageViewPercentage — that combination is what produced
 *    "The query is not supported".
 *  - Engagement for live content comes from creatorContentType=LIVE_STREAM rows of the time-based
 *    report (day + creatorContentType), which covers the broadcast AND its replay.
 *  - Peak / average concurrent viewers come from the per-video "Concurrent viewers" report.
 */
export async function fetchLiveAnalytics(start: string, end: string, force = false) {
  const range = { startDate: start, endDate: end };
  const [liveTotals, liveDaily, liveVsVod, liveContent, liveVideos, streamTotals, streamRows, botStreamRows] = await Promise.all([
    // Views watched DURING broadcasts (liveOrOnDemand==LIVE)
    safe(async () => {
      const r = toObjects(await q({ ...range, filters: "liveOrOnDemand==LIVE", metrics: "views,estimatedMinutesWatched,averageViewDuration" }, { force }))[0];
      return r ? ({ views: n0(r.views), estimatedMinutesWatched: n0(r.estimatedMinutesWatched), averageViewDuration: n0(r.averageViewDuration) } as LiveTotals) : null;
    }),
    safe(async () =>
      toObjects(await q({ ...range, filters: "liveOrOnDemand==LIVE", metrics: "views,estimatedMinutesWatched,averageViewDuration", dimensions: "day", sort: "day" }, { force })),
    ),
    safe(async () =>
      toObjects(await q({ ...range, metrics: "views,estimatedMinutesWatched,averageViewDuration", dimensions: "liveOrOnDemand" }, { force })),
    ),
    // Live-stream CONTENT (broadcast + replay) with engagement
    safe(async () => {
      const rows = toObjects(
        await q({ ...range, metrics: "views,estimatedMinutesWatched,likes,comments,shares,subscribersGained", dimensions: "day,creatorContentType", sort: "day" }, { force }),
      ).filter((r) => isLiveStreamType(r.creatorContentType));
      const t = rows.reduce(
        (a, r) => ({
          views: a.views + n0(r.views),
          estimatedMinutesWatched: a.estimatedMinutesWatched + n0(r.estimatedMinutesWatched),
          likes: a.likes + n0(r.likes),
          comments: a.comments + n0(r.comments),
          shares: a.shares + n0(r.shares),
          subscribersGained: a.subscribersGained + n0(r.subscribersGained),
        }),
        { views: 0, estimatedMinutesWatched: 0, likes: 0, comments: 0, shares: 0, subscribersGained: 0 },
      );
      return {
        ...t,
        averageViewDuration: t.views > 0 ? Math.round((t.estimatedMinutesWatched * 60) / t.views) : null,
        days: rows.length,
      } as LiveContentTotals;
    }),
    // Per video: views during the broadcast
    safe(async () =>
      toObjects(
        await q({ ...range, filters: "liveOrOnDemand==LIVE", metrics: "views,estimatedMinutesWatched,averageViewDuration", dimensions: "video", sort: "-views", maxResults: 50 }, { force }),
      ),
    ),
    // Per video: all views (live + replay) + engagement, live-stream content only
    safe(async () =>
      toObjects(
        await q(
          { ...range, metrics: "views,estimatedMinutesWatched,averageViewDuration,likes,comments,subscribersGained", dimensions: "video,creatorContentType", sort: "-views", maxResults: 200 },
          { force },
        ),
      ).filter((r) => isLiveStreamType(r.creatorContentType)),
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

  // Peak / average concurrents for the most recent finished streams (one small request each, cached).
  const recent = streamRows.filter((s) => s.actual_start && s.kind !== "upcoming").slice(0, 10);
  const concurrentList = await Promise.all(
    recent.map(async (s) => {
      const from = istDay(new Date(s.actual_start!));
      const to = istDay(s.actual_end ? new Date(s.actual_end) : new Date());
      const r = await safe(async () => {
        const row = toObjects(
          await q({ startDate: from, endDate: to < from ? from : to, filters: `video==${s.id}`, metrics: "peakConcurrentViewers,averageConcurrentViewers" }, { force }),
        )[0];
        return row
          ? ({
              peakConcurrentViewers: row.peakConcurrentViewers == null ? null : n0(row.peakConcurrentViewers),
              averageConcurrentViewers: row.averageConcurrentViewers == null ? null : n0(row.averageConcurrentViewers),
            } as ConcurrentStats)
          : null;
      });
      return [s.id, r] as const;
    }),
  );
  const concurrents = Object.fromEntries(concurrentList) as Record<string, Result<ConcurrentStats | null>>;

  return { liveTotals, liveDaily, liveVsVod, liveContent, liveVideos, streamTotals, concurrents, streamRows, botStreamRows };
}

/** Sum daily rows into calendar months (YYYY-MM). Avg duration is re-derived from watch time ÷ views. */
export function monthlyFromDaily(rows: Record<string, any>[]) {
  const m = new Map<string, { month: string; views: number; estimatedMinutesWatched: number; days: number }>();
  for (const r of rows) {
    const k = String(r.day).slice(0, 7);
    const cur = m.get(k) ?? { month: k, views: 0, estimatedMinutesWatched: 0, days: 0 };
    cur.views += n0(r.views);
    cur.estimatedMinutesWatched += n0(r.estimatedMinutesWatched);
    cur.days += 1;
    m.set(k, cur);
  }
  return [...m.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((x) => ({ ...x, averageViewDuration: x.views > 0 ? Math.round((x.estimatedMinutesWatched * 60) / x.views) : null }));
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
  // values YouTube actually returns
  VIDEO_ON_DEMAND: "Long-form Videos",
  SHORTS: "Shorts",
  LIVE_STREAM: "Live streams",
  STORY: "Stories",
  // legacy casing
  videoOnDemand: "Long-form Videos",
  shorts: "Shorts",
  liveStream: "Live streams",
  story: "Stories",
  UNSPECIFIED: "Other",
};
