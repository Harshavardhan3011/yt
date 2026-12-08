import "server-only";
import { sql } from "./db";
import { cached, invalidate } from "./cache";
import { istDay } from "./utils";
import { analyticsConnectionStatus, type AnalyticsConnectionStatus } from "./ytanalytics-oauth";
import { AnalyticsApiError, latestReportingDate, queryYtAnalyticsReport, toObjects } from "./analytics";

export type CurrencyCode = "INR" | "USD";

export type RevenueAvailabilityState =
  | "estimated"
  | "confirmed_zero"
  | "unavailable"
  | "missing_permissions"
  | "delayed"
  | "api_error";

export type RevenueSummary = {
  estimatedRevenue: number | null;
  estimatedAdRevenue: number | null;
  estimatedRedPartnerRevenue: number | null;
  grossRevenue: number | null;
  adImpressions: number | null;
  monetizedPlaybacks: number | null;
  cpm: number | null;
  playbackBasedCpm: number | null;
  views: number | null;
  rpm: number | null;
};

export type RevenueDailyRow = {
  day: string;
  estimatedRevenue: number | null;
  estimatedAdRevenue: number | null;
  estimatedRedPartnerRevenue: number | null;
  grossRevenue: number | null;
  adImpressions: number | null;
  monetizedPlaybacks: number | null;
  cpm: number | null;
  playbackBasedCpm: number | null;
  views: number | null;
  rpm: number | null;
};

export type RevenueVideoRow = {
  videoId: string;
  title: string;
  thumbnail: string | null;
  kind: string;
  estimatedRevenue: number | null;
  estimatedAdRevenue: number | null;
  grossRevenue: number | null;
  adImpressions: number | null;
  cpm: number | null;
  views: number | null;
  rpm: number | null;
};

export type RevenueContentTypeRow = {
  creatorContentType: string;
  estimatedRevenue: number | null;
  estimatedAdRevenue: number | null;
  views: number | null;
  rpm: number | null;
};

export type RevenuePeriodRow = {
  period: string;
  estimatedRevenue: number | null;
  estimatedAdRevenue: number | null;
  estimatedRedPartnerRevenue: number | null;
  views: number | null;
  rpm: number | null;
};

export type LedgerEntry = {
  id: string;
  source: string;
  amount_micros: number;
  currency: string;
  display: string | null;
  payer: string | null;
  note: string | null;
  video_id: string | null;
  ref: string | null;
  occurred_at: Date;
};

export type RevenueDashboardBundle = {
  connection: AnalyticsConnectionStatus;
  currency: CurrencyCode;
  start: string;
  end: string;
  prevStart: string;
  prevEnd: string;
  latestReportingDate: string | null;
  syncedAt: string;
  state: RevenueAvailabilityState;
  stateReason: string | null;
  summary: RevenueSummary;
  previousSummary: RevenueSummary | null;
  daily: RevenueDailyRow[];
  monthlyHistory: RevenuePeriodRow[];
  yearlyHistory: RevenuePeriodRow[];
  byVideo: RevenueVideoRow[];
  byContentType: RevenueContentTypeRow[];
  fanFundingLedger: {
    totalsByCurrency: { currency: string; source: string; count: number; totalUnits: number }[];
    recent: LedgerEntry[];
  };
};

export function invalidateRevenueCache() {
  invalidate("ytrev:");
}

function numOrNull(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function calcRpm(rev: number | null, views: number | null): number | null {
  if (rev === null || views === null || views <= 0) return null;
  return (rev / views) * 1000;
}

async function reportCached(
  params: Record<string, string | number | undefined>,
  force = false,
): Promise<Record<string, any>[] | null> {
  const key = `ytrev:${JSON.stringify(params)}`;
  const t = force
    ? await queryYtAnalyticsReport(params, { forceRefresh: true })
    : await cached(key, 15 * 60_000, () => queryYtAnalyticsReport(params));
  return toObjects(t);
}

async function safeRev<T>(fn: () => Promise<T>): Promise<{ data: T | null; error: string | null; state: RevenueAvailabilityState }> {
  try {
    const data = await fn();
    return { data, error: null, state: "estimated" };
  } catch (e: unknown) {
    if (e instanceof AnalyticsApiError) {
      if (e.status === "missing_permissions") return { data: null, error: e.message, state: "missing_permissions" };
      if (e.status === "not_configured") return { data: null, error: e.message, state: "unavailable" };
      return { data: null, error: e.message, state: "api_error" };
    }
    return { data: null, error: String((e as Error)?.message ?? e), state: "api_error" };
  }
}

/**
 * Fetches core + ad revenue metrics. Splits requests cleanly whenever YouTube rejects combining
 * metrics or when an optional metric (e.g., Red Partner or adImpressions) isn't supported.
 */
async function fetchMonetaryWithFallback(
  params: Record<string, string | number | undefined>,
  force = false,
): Promise<{
  primary: Record<string, any>[] | null;
  ads: Record<string, any>[] | null;
  state: RevenueAvailabilityState;
  error: string | null;
}> {
  const rPrimary = await safeRev(() =>
    reportCached(
      { ...params, metrics: "estimatedRevenue,estimatedAdRevenue,estimatedRedPartnerRevenue,views" },
      force,
    ),
  );
  if (rPrimary.state === "missing_permissions" || rPrimary.state === "unavailable") {
    return { primary: null, ads: null, state: rPrimary.state, error: rPrimary.error };
  }
  if (rPrimary.state === "api_error") {
    // Retry narrower core metrics without Red partner if channel query rejects combined metrics
    const fallback = await safeRev(() =>
      reportCached({ ...params, metrics: "estimatedRevenue,estimatedAdRevenue,views" }, force),
    );
    if (fallback.state !== "estimated") {
      return { primary: null, ads: null, state: fallback.state, error: fallback.error ?? rPrimary.error };
    }
    const rAds = await safeRev(() =>
      reportCached({ ...params, metrics: "grossRevenue,adImpressions,monetizedPlaybacks,cpm,playbackBasedCpm" }, force),
    );
    return { primary: fallback.data, ads: rAds.data, state: "estimated", error: null };
  }

  const rAds = await safeRev(() =>
    reportCached({ ...params, metrics: "grossRevenue,adImpressions,monetizedPlaybacks,cpm,playbackBasedCpm" }, force),
  );
  return {
    primary: rPrimary.data,
    ads: rAds.state === "estimated" ? rAds.data : null,
    state: "estimated",
    error: null,
  };
}

function emptySummary(): RevenueSummary {
  return {
    estimatedRevenue: null,
    estimatedAdRevenue: null,
    estimatedRedPartnerRevenue: null,
    grossRevenue: null,
    adImpressions: null,
    monetizedPlaybacks: null,
    cpm: null,
    playbackBasedCpm: null,
    views: null,
    rpm: null,
  };
}

function mergeSummary(primary: Record<string, any> | undefined, ads: Record<string, any> | undefined): RevenueSummary {
  if (!primary && !ads) return emptySummary();
  const est = numOrNull(primary?.estimatedRevenue);
  const views = numOrNull(primary?.views);
  return {
    estimatedRevenue: est,
    estimatedAdRevenue: numOrNull(primary?.estimatedAdRevenue),
    estimatedRedPartnerRevenue: numOrNull(primary?.estimatedRedPartnerRevenue),
    grossRevenue: numOrNull(ads?.grossRevenue),
    adImpressions: numOrNull(ads?.adImpressions),
    monetizedPlaybacks: numOrNull(ads?.monetizedPlaybacks),
    cpm: numOrNull(ads?.cpm),
    playbackBasedCpm: numOrNull(ads?.playbackBasedCpm),
    views,
    rpm: calcRpm(est, views),
  };
}

function shiftDate(day: string, days: number) {
  return new Date(new Date(day + "T00:00:00Z").getTime() + days * 86400_000).toISOString().slice(0, 10);
}

function firstDayMonthsAgo(day: string, monthsAgo: number) {
  const [y, m] = day.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - monthsAgo, 1));
  return d.toISOString().slice(0, 10);
}

export async function getRevenueDashboard(opts: {
  start: string;
  end: string;
  currency?: CurrencyCode;
  forceRefresh?: boolean;
}): Promise<RevenueDashboardBundle> {
  const currency: CurrencyCode = opts.currency === "USD" ? "USD" : "INR";
  const force = !!opts.forceRefresh;

  const dayDiff = Math.max(1, Math.round((new Date(opts.end).getTime() - new Date(opts.start).getTime()) / 86400_000) + 1);
  const prevEnd = shiftDate(opts.start, -1);
  const prevStart = shiftDate(prevEnd, -(dayDiff - 1));

  const [connection, latestDate, ledgerRecent, ledgerTotals] = await Promise.all([
    analyticsConnectionStatus({ forceRefresh: force }),
    latestReportingDate(),
    sql<LedgerEntry[]>`
      select id, source, amount_micros, currency, display, payer, note, video_id, ref, occurred_at
      from revenue_entries
      where occurred_at >= ${opts.start}::date and occurred_at < (${opts.end}::date + interval '1 day')
      order by occurred_at desc
      limit 100`,
    sql<{ currency: string; source: string; count: number; total_micros: string }[]>`
      select currency, source, count(*)::int as count, sum(amount_micros)::bigint::text as total_micros
      from revenue_entries
      where occurred_at >= ${opts.start}::date and occurred_at < (${opts.end}::date + interval '1 day')
      group by currency, source
      order by count desc`,
  ]);

  const fanFundingLedger = {
    recent: ledgerRecent,
    totalsByCurrency: ledgerTotals.map((t) => ({
      currency: t.currency,
      source: t.source,
      count: t.count,
      totalUnits: Number(t.total_micros || 0) / 1_000_000,
    })),
  };

  if (!connection.configured || !connection.tokenValid) {
    return {
      connection,
      currency,
      start: opts.start,
      end: opts.end,
      prevStart,
      prevEnd,
      latestReportingDate: latestDate,
      syncedAt: new Date().toISOString(),
      state: "unavailable",
      stateReason: connection.error ?? "Creator YouTube Analytics OAuth is not connected.",
      summary: emptySummary(),
      previousSummary: null,
      daily: [],
      monthlyHistory: [],
      yearlyHistory: [],
      byVideo: [],
      byContentType: [],
      fanFundingLedger,
    };
  }

  if (!connection.hasMonetaryScope) {
    return {
      connection,
      currency,
      start: opts.start,
      end: opts.end,
      prevStart,
      prevEnd,
      latestReportingDate: latestDate,
      syncedAt: new Date().toISOString(),
      state: "missing_permissions",
      stateReason:
        "Missing scope https://www.googleapis.com/auth/yt-analytics-monetary.readonly on creator OAuth token. Reconnect the creator Google account to authorize monetization analytics.",
      summary: emptySummary(),
      previousSummary: null,
      daily: [],
      monthlyHistory: [],
      yearlyHistory: [],
      byVideo: [],
      byContentType: [],
      fanFundingLedger,
    };
  }

  const endMonthStart = `${opts.end.slice(0, 7)}-01`;
  const monthStart24 = firstDayMonthsAgo(endMonthStart, 23);

  const [curSummaryRes, prevSummaryRes, dailyRes, monthlyRes, videoRes, contentTypeRes] = await Promise.all([
    fetchMonetaryWithFallback({ startDate: opts.start, endDate: opts.end, currency }, force),
    fetchMonetaryWithFallback({ startDate: prevStart, endDate: prevEnd, currency }, force),
    fetchMonetaryWithFallback({ startDate: opts.start, endDate: opts.end, currency, dimensions: "day", sort: "day" }, force),
    safeRev(() =>
      reportCached(
        {
          startDate: monthStart24,
          endDate: endMonthStart,
          currency,
          dimensions: "month",
          metrics: "estimatedRevenue,estimatedAdRevenue,estimatedRedPartnerRevenue,views",
          sort: "month",
        },
        force,
      ),
    ),
    safeRev(() =>
      reportCached(
        {
          startDate: opts.start,
          endDate: opts.end,
          currency,
          dimensions: "video",
          metrics: "estimatedRevenue,estimatedAdRevenue,grossRevenue,adImpressions,cpm,views",
          sort: "-estimatedRevenue",
          maxResults: 25,
        },
        force,
      ),
    ),
    safeRev(() =>
      reportCached(
        {
          startDate: opts.start,
          endDate: opts.end,
          currency,
          // creatorContentType + revenue is only documented with a time dimension (day/month);
          // rows are summed per content type below.
          dimensions: "day,creatorContentType",
          metrics: "estimatedRevenue,estimatedAdRevenue,views",
          sort: "day",
        },
        force,
      ),
    ),
  ]);
  if (contentTypeRes.data) {
    const agg = new Map<string, { creatorContentType: string; estimatedRevenue: number; estimatedAdRevenue: number; views: number }>();
    for (const r of contentTypeRes.data) {
      const k = String(r.creatorContentType);
      const cur = agg.get(k) ?? { creatorContentType: k, estimatedRevenue: 0, estimatedAdRevenue: 0, views: 0 };
      cur.estimatedRevenue += Number(r.estimatedRevenue) || 0;
      cur.estimatedAdRevenue += Number(r.estimatedAdRevenue) || 0;
      cur.views += Number(r.views) || 0;
      agg.set(k, cur);
    }
    contentTypeRes.data = [...agg.values()].sort((a, b) => b.estimatedRevenue - a.estimatedRevenue);
  }

  if (curSummaryRes.state === "missing_permissions" || curSummaryRes.state === "api_error" || curSummaryRes.state === "unavailable") {
    return {
      connection,
      currency,
      start: opts.start,
      end: opts.end,
      prevStart,
      prevEnd,
      latestReportingDate: latestDate,
      syncedAt: new Date().toISOString(),
      state: curSummaryRes.state,
      stateReason: curSummaryRes.error,
      summary: emptySummary(),
      previousSummary: null,
      daily: [],
      monthlyHistory: [],
      yearlyHistory: [],
      byVideo: [],
      byContentType: [],
      fanFundingLedger,
    };
  }

  const summary = mergeSummary(curSummaryRes.primary?.[0], curSummaryRes.ads?.[0]);
  const previousSummary =
    prevSummaryRes.state === "estimated" ? mergeSummary(prevSummaryRes.primary?.[0], prevSummaryRes.ads?.[0]) : null;

  const adsByDay = new Map<string, Record<string, any>>();
  for (const r of dailyRes.ads ?? []) adsByDay.set(String(r.day), r);
  const daily: RevenueDailyRow[] = (dailyRes.primary ?? []).map((p) => {
    const day = String(p.day);
    const a = adsByDay.get(day);
    const est = numOrNull(p.estimatedRevenue);
    const views = numOrNull(p.views);
    return {
      day,
      estimatedRevenue: est,
      estimatedAdRevenue: numOrNull(p.estimatedAdRevenue),
      estimatedRedPartnerRevenue: numOrNull(p.estimatedRedPartnerRevenue),
      grossRevenue: numOrNull(a?.grossRevenue),
      adImpressions: numOrNull(a?.adImpressions),
      monetizedPlaybacks: numOrNull(a?.monetizedPlaybacks),
      cpm: numOrNull(a?.cpm),
      playbackBasedCpm: numOrNull(a?.playbackBasedCpm),
      views,
      rpm: calcRpm(est, views),
    };
  });

  const monthlyHistory: RevenuePeriodRow[] = (monthlyRes.data ?? []).map((m) => {
    const est = numOrNull(m.estimatedRevenue);
    const views = numOrNull(m.views);
    return {
      period: String(m.month),
      estimatedRevenue: est,
      estimatedAdRevenue: numOrNull(m.estimatedAdRevenue),
      estimatedRedPartnerRevenue: numOrNull(m.estimatedRedPartnerRevenue),
      views,
      rpm: calcRpm(est, views),
    };
  });

  const yearlyMap = new Map<string, { est: number; ad: number; red: number; views: number; hasRev: boolean }>();
  for (const m of monthlyHistory) {
    const yr = m.period.slice(0, 4);
    const cur = yearlyMap.get(yr) ?? { est: 0, ad: 0, red: 0, views: 0, hasRev: false };
    if (m.estimatedRevenue !== null) {
      cur.est += m.estimatedRevenue;
      cur.hasRev = true;
    }
    if (m.estimatedAdRevenue !== null) cur.ad += m.estimatedAdRevenue;
    if (m.estimatedRedPartnerRevenue !== null) cur.red += m.estimatedRedPartnerRevenue;
    if (m.views !== null) cur.views += m.views;
    yearlyMap.set(yr, cur);
  }
  const yearlyHistory: RevenuePeriodRow[] = [...yearlyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([yr, v]) => ({
      period: yr,
      estimatedRevenue: v.hasRev ? v.est : null,
      estimatedAdRevenue: v.hasRev ? v.ad : null,
      estimatedRedPartnerRevenue: v.hasRev ? v.red : null,
      views: v.views,
      rpm: calcRpm(v.hasRev ? v.est : null, v.views),
    }));

  const vRows = videoRes.data ?? [];
  const videoIds = vRows.map((r) => String(r.video));
  const vMeta = videoIds.length
    ? await sql<{ id: string; title: string; thumbnail: string | null; kind: string }[]>`
        select id, title, thumbnail, kind from yt_videos where id = any(${videoIds})`
    : [];
  const byVideo: RevenueVideoRow[] = vRows.map((r) => {
    const id = String(r.video);
    const meta = vMeta.find((x) => x.id === id);
    const est = numOrNull(r.estimatedRevenue);
    const views = numOrNull(r.views);
    return {
      videoId: id,
      title: meta?.title ?? id,
      thumbnail: meta?.thumbnail ?? null,
      kind: meta?.kind ?? "video",
      estimatedRevenue: est,
      estimatedAdRevenue: numOrNull(r.estimatedAdRevenue),
      grossRevenue: numOrNull(r.grossRevenue),
      adImpressions: numOrNull(r.adImpressions),
      cpm: numOrNull(r.cpm),
      views,
      rpm: calcRpm(est, views),
    };
  });

  const byContentType: RevenueContentTypeRow[] = (contentTypeRes.data ?? []).map((c) => {
    const est = numOrNull(c.estimatedRevenue);
    const views = numOrNull(c.views);
    return {
      creatorContentType: String(c.creatorContentType),
      estimatedRevenue: est,
      estimatedAdRevenue: numOrNull(c.estimatedAdRevenue),
      views,
      rpm: calcRpm(est, views),
    };
  });

  let state: RevenueAvailabilityState = "estimated";
  let stateReason: string | null = null;
  if (summary.estimatedRevenue === null && !daily.length) {
    state = "delayed";
    stateReason = `YouTube Analytics reporting is delayed or no finalized monetization rows exist between ${opts.start} and ${opts.end}.`;
  } else if (summary.estimatedRevenue === 0) {
    state = "confirmed_zero";
    stateReason = "YouTube Analytics officially returned 0 estimated revenue for this date range.";
  }

  return {
    connection,
    currency,
    start: opts.start,
    end: opts.end,
    prevStart,
    prevEnd,
    latestReportingDate: latestDate,
    syncedAt: new Date().toISOString(),
    state,
    stateReason,
    summary,
    previousSummary,
    daily,
    monthlyHistory,
    yearlyHistory,
    byVideo,
    byContentType,
    fanFundingLedger,
  };
}
