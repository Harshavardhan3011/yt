import Link from "next/link";
import { can } from "@/lib/auth/session";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getChannel, getLiveState, getVideo } from "@/lib/youtube";
import { analyticsConnectionStatus } from "@/lib/ytanalytics-oauth";
import {
  CONTENT_TYPE_LABELS,
  TRAFFIC_LABELS,
  fetchAudienceAnalytics,
  fetchContentAnalytics,
  fetchLiveAnalytics,
  fetchOverviewAnalytics,
  latestReportingDate,
  monthlyFromDaily,
  type ReportStatus,
} from "@/lib/analytics";
import { refreshAnalyticsAction } from "@/app/actions/revenue";
import { ActionButton } from "@/components/dash/form";
import { DashBreadcrumbs, DashHeader, EmptyNote, Panel, Stat, TableWrap, Tabs } from "@/components/dash/ui";
import { AreaChart, BarList, NetBars } from "@/components/dash/charts";
import { DateTimeInput } from "@/components/date-time-input";
import { cn, compact, duration, fmtDate, fmtDateTime, istDay, num, timeAgo, ytThumb } from "@/lib/utils";

export const dynamic = "force-dynamic";

const PRESETS = [
  { key: "today", label: "Today (Live)" },
  { key: "7", label: "7 days" },
  { key: "28", label: "28 days" },
  { key: "90", label: "90 days" },
  { key: "365", label: "1 year" },
  { key: "custom", label: "Custom" },
];
const COUNTRY = new Intl.DisplayNames(["en"], { type: "region" });
const shift = (day: string, n: number) =>
  new Date(new Date(day + "T00:00:00Z").getTime() + n * 86400_000).toISOString().slice(0, 10);

function ReportNotice({ status, error }: { status?: ReportStatus; error: string | null }) {
  if (!error) return null;
  const cls =
    status === "missing_permissions" || status === "not_configured"
      ? "border-bad/40 bg-bad/10 text-bad"
      : "border-warn/40 bg-warn/10 text-warn";
  return <p className={cn("mb-3 rounded-xl border px-3 py-2 text-xs", cls)}>{error}</p>;
}

/** Minutes → "12.4 h" / "1.2K h" */
const hoursOf = (min: number) => {
  const h = min / 60;
  return h < 10 ? `${h.toFixed(1)} h` : `${compact(Math.round(h))} h`;
};

/** One stat from one report: says WHY a number is missing instead of a bare "Unavailable". */
function reportStat<T>(r: { data: T | null; error: string | null; status: ReportStatus }, pick: (d: T) => number | null | undefined, format: (n: number) => string) {
  if (r.status === "missing_permissions") return { value: "No permission", sub: "Reconnect the creator account with Analytics access" };
  if (r.status === "not_configured") return { value: "Not connected", sub: "Creator Analytics account isn't connected" };
  if (r.status === "api_error") return { value: "API error", sub: r.error ?? "YouTube Analytics request failed" };
  const v = r.data == null ? null : pick(r.data);
  if (v == null || !Number.isFinite(Number(v))) return { value: "Delayed", sub: "YouTube hasn't finished processing this range" };
  return { value: format(Number(v)), sub: Number(v) === 0 ? "Confirmed zero for this range" : undefined };
}

function metricValue(val: unknown, format: (n: number) => string, err: string | null) {
  if (err) return "Unavailable";
  if (val === undefined || val === null) return "Delayed";
  const n = Number(val);
  return Number.isFinite(n) ? format(n) : "Unavailable";
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; range?: string; from?: string; to?: string; video?: string; refresh?: string }>;
}) {
  const sp = await searchParams;
  const session = await requirePerm("youtube.analytics", "/dashboard/admin/analytics");
  const tab = ["overview", "content", "audience", "live"].includes(sp.tab ?? "") ? sp.tab! : "overview";
  const range = PRESETS.find((p) => p.key === sp.range)?.key ?? "28";
  const today = istDay();

  const [conn, channel, live, snaps, latest] = await Promise.all([
    analyticsConnectionStatus(),
    getChannel().catch(() => null),
    getLiveState().catch(() => null),
    range === "today"
      ? sql<{ key: string; value: { subscribers: number | null; views: number | null; videos: number | null } }[]>`
          select key, value from settings where key like 'yt:snap:%' order by key desc limit 2`
      : Promise.resolve([]),
    range === "today" || range === "custom" ? Promise.resolve(null) : latestReportingDate(),
  ]);

  const video = sp.video ? await getVideo(sp.video).catch(() => null) : null;
  const end = range === "custom" && sp.to ? sp.to : latest ?? shift(today, -2);
  const start = range === "custom" && sp.from ? sp.from : shift(end, -(parseInt(range, 10) || 28) + 1);
  const force = sp.refresh === "1";

  const [overview, content, audience, liveAnalytics] = await Promise.all([
    range !== "today" && tab === "overview" ? fetchOverviewAnalytics(start, end, sp.video, force) : Promise.resolve(null),
    range !== "today" && tab === "content" ? fetchContentAnalytics(start, end, force) : Promise.resolve(null),
    range !== "today" && tab === "audience" ? fetchAudienceAnalytics(start, end, sp.video, force) : Promise.resolve(null),
    range !== "today" && tab === "live" ? fetchLiveAnalytics(start, end, force) : Promise.resolve(null),
  ]);

  const yesterdaySnap = snaps.find((s) => s.key < `yt:snap:${today}`)?.value;
  const subsToday = channel?.subscribers != null && yesterdaySnap?.subscribers != null ? channel.subscribers - yesterdaySnap.subscribers : null;
  const viewsToday = channel?.views != null && yesterdaySnap?.views != null ? channel.views - yesterdaySnap.views : null;

  const qs = (extra: Record<string, string>) =>
    "?" +
    new URLSearchParams({
      tab,
      range,
      ...(sp.video ? { video: sp.video } : {}),
      ...(range === "custom" ? { from: start, to: end } : {}),
      ...extra,
    }).toString();

  const canRevenue = can(session.user, "revenue.view") || can(session.user, "revenue.manage");

  return (
    <div className="space-y-6">
      <DashBreadcrumbs
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "YouTube Studio" },
          { label: video ? video.title : "Channel Analytics" },
        ]}
      />
      <DashHeader
        eyebrow={video ? "Video analytics" : "Official YouTube Data & Analytics APIs"}
        title={video ? video.title : "YouTube Channel Analytics"}
        desc={`Real creator analytics${conn.channelTitle ? ` for ${conn.channelTitle}` : ""}. Latest finalized reporting date: ${latest ? fmtDate(latest) : "checked dynamically"}.`}
      >
        {video ? <Link href={`?tab=${tab}&range=${range}`} className="btn btn-ghost btn-sm">Back to Channel</Link> : null}
        {canRevenue ? (
          <Link href="/dashboard/admin/revenue" className="btn btn-ghost btn-sm">Revenue & Monetization</Link>
        ) : null}
        <ActionButton action={refreshAnalyticsAction} className="btn btn-fire btn-sm">Refresh API Cache</ActionButton>
        {range !== "today" ? (
          <a
            href={`/api/admin/analytics/export?from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}${sp.video ? `&video=${encodeURIComponent(sp.video)}` : ""}`}
            className="btn btn-ghost btn-sm"
          >
            Export CSV
          </a>
        ) : null}
      </DashHeader>

      {!conn.configured || !conn.hasAnalyticsScope || conn.isBotChannel || conn.channelMismatch ? (
        <div className="rounded-2xl border border-warn/40 bg-warn/10 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-warn">
                {conn.isBotChannel
                  ? "Wrong channel linked to Analytics"
                  : !conn.configured
                    ? "Creator Analytics OAuth not connected"
                    : "YouTube Analytics permission missing"}
              </div>
              <p className="mt-1 text-xs text-muted">
                {conn.error ??
                  "Reconnect PAVANI GAMING's creator Google account (never the PG MANAGER moderator bot account) with YouTube Analytics access."}
              </p>
            </div>
            <a
              href="/api/auth/google?mode=ytanalytics&next=/dashboard/admin/analytics"
              className="btn btn-fire btn-sm shrink-0"
            >
              Connect Creator YouTube Account
            </a>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.filter((p) => p.key !== "custom").map((p) => (
          <Link key={p.key} href={qs({ range: p.key })} className={range === p.key ? "chip chip-fire" : "chip"}>
            {p.label}
          </Link>
        ))}
        <form className="ml-auto flex flex-wrap items-center gap-2">
          <input type="hidden" name="tab" value={tab} />
          <input type="hidden" name="range" value="custom" />
          {sp.video ? <input type="hidden" name="video" value={sp.video} /> : null}
          <DateTimeInput mode="date" name="from" defaultValue={start} max={end} size="sm" required className="w-40" />
          <span className="text-muted">to</span>
          <DateTimeInput mode="date" name="to" defaultValue={end} max={today} size="sm" required className="w-40" />
          <button className="btn btn-ghost btn-sm">Apply</button>
        </form>
      </div>

      {range === "today" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat
              label="Subscribers"
              value={channel?.subscribers != null ? num(channel.subscribers) : channel?.hiddenSubscribers ? "Hidden" : "Unavailable"}
              sub={subsToday != null ? `${subsToday >= 0 ? "+" : ""}${subsToday} since yesterday` : "24h delta updates daily"}
              tone="fire"
            />
            <Stat
              label="Total Channel Views"
              value={channel?.views != null ? compact(channel.views) : "Unavailable"}
              sub={viewsToday != null ? `+${compact(viewsToday)} since yesterday` : undefined}
            />
            <Stat label="Published Videos" value={channel?.videos != null ? num(channel.videos) : "Unavailable"} />
            <Stat
              label="Live Status"
              value={live?.status === "live" ? `${compact(live.viewers)} watching` : live?.status === "upcoming" ? "Scheduled" : "Offline"}
              tone={live?.status === "live" ? "bad" : undefined}
              sub={live?.checkedAt ? `checked ${timeAgo(live.checkedAt)}` : undefined}
            />
          </div>
          <EmptyNote>
            Today mode reads live YouTube Data API v3 counters because YouTube Analytics v2 reports finalize 24–72 hours after stream close. Select 7, 28, or 90 days above for complete tabbed reports.
          </EmptyNote>
        </div>
      ) : (
        <>
          <Tabs
            active={tab}
            items={[
              { key: "overview", label: "Overview", href: qs({ tab: "overview" }) },
              { key: "content", label: "Content Performance", href: qs({ tab: "content" }) },
              { key: "audience", label: "Audience", href: qs({ tab: "audience" }) },
              { key: "live", label: "Live Stream Analytics", href: qs({ tab: "live" }) },
            ]}
          />

          {tab === "overview" && overview ? (
            <div className="space-y-6">
              <ReportNotice status={overview.totals.status} error={overview.totals.error} />
              {(() => {
                const t = overview.totals.data;
                const err = overview.totals.error;
                const subsNet =
                  t && t.subscribersGained !== undefined && t.subscribersLost !== undefined
                    ? Number(t.subscribersGained) - Number(t.subscribersLost)
                    : null;
                const publishedTotal = overview.publishedCounts.reduce((acc, r) => acc + r.n, 0);
                return (
                  <>
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                      <Stat
                        label="Channel Subscribers"
                        value={channel?.subscribers != null ? compact(channel.subscribers) : "Unavailable"}
                        sub={
                          subsNet !== null && t
                            ? `${subsNet >= 0 ? "+" : ""}${num(subsNet)} net in period (+${num(t.subscribersGained)} / -${num(t.subscribersLost)})`
                            : "Net delta unavailable"
                        }
                        tone="fire"
                      />
                      <Stat label="Views (Period)" value={metricValue(t?.views, compact, err)} />
                      <Stat
                        label="Watch Time"
                        value={metricValue(t?.estimatedMinutesWatched, (m) => `${compact(Math.round(m / 60))} h`, err)}
                        sub={t?.estimatedMinutesWatched != null ? `${compact(t.estimatedMinutesWatched)} mins` : undefined}
                      />
                      <Stat
                        label="Avg View Duration"
                        value={metricValue(t?.averageViewDuration, duration, err)}
                        sub={t?.averageViewPercentage != null ? `${Number(t.averageViewPercentage).toFixed(1)}% avg watched` : undefined}
                      />
                      <Stat
                        label="Published Content (Range)"
                        value={compact(publishedTotal)}
                        sub={overview.publishedCounts.map((c) => `${c.n} ${c.kind}`).join(" · ") || "0 indexed uploads"}
                      />
                      <Stat label="Likes" value={metricValue(t?.likes, compact, err)} />
                      <Stat label="Comments" value={metricValue(t?.comments, compact, err)} />
                      <Stat label="Shares" value={metricValue(t?.shares, compact, err)} />
                    </div>

                    {overview.daily.data?.length ? (
                      <>
                        <div className="grid gap-6 lg:grid-cols-2">
                          <Panel>
                            <AreaChart
                              label="Views per day"
                              data={overview.daily.data.map((d) => ({ day: String(d.day), value: Number(d.views ?? 0) }))}
                            />
                          </Panel>
                          <Panel>
                            <AreaChart
                              label="Watch time (minutes)"
                              unit=" min"
                              data={overview.daily.data.map((d) => ({
                                day: String(d.day),
                                value: Number(d.estimatedMinutesWatched ?? 0),
                              }))}
                            />
                          </Panel>
                        </div>
                        <Panel>
                          <NetBars
                            label="Subscriber growth & loss"
                            data={overview.daily.data.map((d) => ({
                              day: String(d.day),
                              gained: Number(d.subscribersGained ?? 0),
                              lost: Number(d.subscribersLost ?? 0),
                            }))}
                          />
                        </Panel>
                        <Panel title="Daily engagement & performance log">
                          <TableWrap>
                            <table className="tbl">
                              <thead>
                                <tr>
                                  <th>Date</th>
                                  <th>Views</th>
                                  <th>Watch mins</th>
                                  <th>Subs + / −</th>
                                  <th>Likes</th>
                                  <th>Comments</th>
                                  <th>Shares</th>
                                </tr>
                              </thead>
                              <tbody>
                                {overview.daily.data.map((d) => (
                                  <tr key={d.day}>
                                    <td>{fmtDate(d.day)}</td>
                                    <td className="font-mono">{num(d.views)}</td>
                                    <td className="font-mono">{num(d.estimatedMinutesWatched)}</td>
                                    <td className="font-mono text-xs">
                                      +{d.subscribersGained} / −{d.subscribersLost}
                                    </td>
                                    <td className="font-mono">{num(d.likes)}</td>
                                    <td className="font-mono">{num(d.comments)}</td>
                                    <td className="font-mono">{num(d.shares)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </TableWrap>
                        </Panel>
                      </>
                    ) : (
                      <ReportNotice status={overview.daily.status} error={overview.daily.error ?? "No daily Analytics rows returned for this date range."} />
                    )}
                  </>
                );
              })()}
            </div>
          ) : null}

          {tab === "content" && content ? (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                {(["video", "short", "replay"] as const).map((k) => {
                  const row = content.dbSummary.find((d) => d.kind === k);
                  const liveSum = k === "replay" ? content.dbSummary.find((d) => d.kind === "live") : null;
                  const count = (row?.count ?? 0) + (liveSum?.count ?? 0);
                  const views = (row?.total_views ?? 0) + (liveSum?.total_views ?? 0);
                  const likes = (row?.total_likes ?? 0) + (liveSum?.total_likes ?? 0);
                  const title = k === "video" ? "Long-form Videos" : k === "short" ? "YouTube Shorts" : "Live Streams & Replays";
                  return (
                    <Stat
                      key={k}
                      label={title}
                      value={`${compact(count)} synced`}
                      sub={`${compact(views)} lifetime views · ${compact(likes)} likes`}
                    />
                  );
                })}
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <Panel title="Views & watch time by content format" desc="Official creatorContentType breakdown for selected date range.">
                  <ReportNotice status={content.byContentType.status} error={content.byContentType.error} />
                  {content.byContentType.data?.length ? (
                    <BarList
                      items={content.byContentType.data.map((r) => ({
                        label: CONTENT_TYPE_LABELS[r.creatorContentType] ?? r.creatorContentType,
                        value: Number(r.views ?? 0),
                        sub: `${compact(Math.round(Number(r.estimatedMinutesWatched ?? 0) / 60))} h · avg ${duration(Number(r.averageViewDuration ?? 0))}`,
                      }))}
                    />
                  ) : !content.byContentType.error ? (
                    <EmptyNote>No format breakdown returned for this range.</EmptyNote>
                  ) : null}
                </Panel>

                <Panel title="Recent uploads" desc="Synced directly from YouTube Data API v3.">
                  {content.recentUploads.length ? (
                    <div className="space-y-2 max-h-80 overflow-y-auto">
                      {content.recentUploads.map((v) => (
                        <Link
                          key={v.id}
                          href={`?tab=overview&range=${range}&video=${v.id}`}
                          className="flex items-center gap-3 rounded-xl border border-line bg-void/30 p-2.5 hover:border-ember/50"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={ytThumb(v.thumbnail ?? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, "sm")} alt="" className="h-10 w-16 rounded object-cover" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{v.title}</div>
                            <div className="text-xs text-muted">
                              {v.kind} · {v.published_at ? fmtDate(v.published_at) : "—"} · {compact(v.views)} views
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <EmptyNote>No recent uploads indexed yet.</EmptyNote>
                  )}
                </Panel>
              </div>

              <Panel title="Top-performing videos (selected period)" desc="Click any video to inspect its isolated overview and audience reports.">
                <ReportNotice status={content.topVideos.status} error={content.topVideos.error} />
                {content.topVideos.data?.length ? (
                  <TableWrap>
                    <table className="tbl">
                      <thead>
                        <tr>
                          <th>Video</th>
                          <th>Format</th>
                          <th>Views</th>
                          <th>Watch h</th>
                          <th>Avg dur.</th>
                          <th>Likes / Comments</th>
                          <th>Subs +</th>
                        </tr>
                      </thead>
                      <tbody>
                        {content.topVideos.data.map((r) => {
                          const meta = content.videoMeta.find((x) => x.id === r.video);
                          return (
                            <tr key={r.video}>
                              <td>
                                <Link href={`?tab=overview&range=${range}&video=${r.video}`} className="flex items-center gap-3 hover:text-ember-2">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={ytThumb(meta?.thumbnail ?? `https://i.ytimg.com/vi/${r.video}/mqdefault.jpg`, "sm")}
                                    alt=""
                                    className="h-10 w-16 rounded object-cover"
                                  />
                                  <span className="line-clamp-2 max-w-72 font-medium">{meta?.title ?? r.video}</span>
                                </Link>
                              </td>
                              <td><span className="chip">{meta?.kind ?? "video"}</span></td>
                              <td className="font-mono">{num(r.views)}</td>
                              <td className="font-mono">{compact(Math.round(Number(r.estimatedMinutesWatched ?? 0) / 60))} h</td>
                              <td className="font-mono">{duration(Number(r.averageViewDuration ?? 0))}</td>
                              <td className="font-mono text-xs">{compact(r.likes)} / {compact(r.comments)}</td>
                              <td className="font-mono">+{num(r.subscribersGained)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </TableWrap>
                ) : !content.topVideos.error ? (
                  <EmptyNote>No top video views in this date range.</EmptyNote>
                ) : null}
              </Panel>
            </div>
          ) : null}

          {tab === "audience" && audience ? (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-2">
                <Panel
                  title="Subscribed vs non-subscribed viewers"
                  desc="YouTube Analytics v2 reports subscription status officially; returning vs new viewer cohort counts require Studio Reporting API and are shown where supported."
                >
                  <ReportNotice status={audience.subscribed.status} error={audience.subscribed.error} />
                  {audience.subscribed.data?.length ? (
                    <BarList
                      items={audience.subscribed.data.map((r) => ({
                        label: r.subscribedStatus === "SUBSCRIBED" ? "Subscribed viewers" : "Non-subscribed / New reach",
                        value: Number(r.views ?? 0),
                        sub: `${compact(Math.round(Number(r.estimatedMinutesWatched ?? 0) / 60))} h · avg ${duration(Number(r.averageViewDuration ?? 0))}`,
                      }))}
                    />
                  ) : !audience.subscribed.error ? (
                    <EmptyNote>No viewer subscription breakdown returned.</EmptyNote>
                  ) : null}
                </Panel>

                <Panel title="Subscriber growth & loss">
                  <ReportNotice status={audience.dailySubs.status} error={audience.dailySubs.error} />
                  {audience.dailySubs.data?.length ? (
                    <NetBars
                      label="Daily subscribers gained vs lost"
                      data={audience.dailySubs.data.map((d) => ({
                        day: String(d.day),
                        gained: Number(d.subscribersGained ?? 0),
                        lost: Number(d.subscribersLost ?? 0),
                      }))}
                    />
                  ) : !audience.dailySubs.error ? (
                    <EmptyNote>No daily subscriber changes in this window.</EmptyNote>
                  ) : null}
                </Panel>

                <Panel title="Audience locations (top countries)">
                  <ReportNotice status={audience.geo.status} error={audience.geo.error} />
                  {audience.geo.data?.length ? (
                    <BarList
                      items={audience.geo.data.map((r) => ({
                        label: (() => {
                          try {
                            return COUNTRY.of(r.country) ?? r.country;
                          } catch {
                            return r.country;
                          }
                        })(),
                        value: Number(r.views ?? 0),
                        sub: `${compact(Math.round(Number(r.estimatedMinutesWatched ?? 0) / 60))} h`,
                      }))}
                    />
                  ) : !audience.geo.error ? (
                    <EmptyNote>Not enough regional volume yet.</EmptyNote>
                  ) : null}
                </Panel>

                <Panel title="Age & gender demographics" desc="Percentage share among signed-in viewers (when YouTube meets privacy threshold).">
                  <ReportNotice status={audience.demo.status} error={audience.demo.error} />
                  {audience.demo.data?.length ? (
                    <BarList
                      unit="%"
                      max={100}
                      items={audience.demo.data
                        .filter((r) => Number(r.viewerPercentage) > 0)
                        .map((r) => ({
                          label: `${String(r.ageGroup).replace("age", "").replace("-", "–")} · ${String(r.gender).toLowerCase()}`,
                          value: Number(Number(r.viewerPercentage).toFixed(1)),
                        }))}
                    />
                  ) : !audience.demo.error ? (
                    <EmptyNote>Demographics below YouTube&apos;s privacy threshold for this date range.</EmptyNote>
                  ) : null}
                </Panel>

                <Panel title="Device types">
                  <ReportNotice status={audience.devices.status} error={audience.devices.error} />
                  {audience.devices.data?.length ? (
                    <BarList
                      items={audience.devices.data.map((r) => ({
                        label: String(r.deviceType).toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
                        value: Number(r.views ?? 0),
                        sub: `${compact(Math.round(Number(r.estimatedMinutesWatched ?? 0) / 60))} h`,
                      }))}
                    />
                  ) : !audience.devices.error ? (
                    <EmptyNote>No device data returned.</EmptyNote>
                  ) : null}
                </Panel>

                <Panel title="Traffic sources">
                  <ReportNotice status={audience.traffic.status} error={audience.traffic.error} />
                  {audience.traffic.data?.length ? (
                    <BarList
                      items={audience.traffic.data.slice(0, 12).map((r) => ({
                        label: TRAFFIC_LABELS[r.insightTrafficSourceType] ?? r.insightTrafficSourceType,
                        value: Number(r.views ?? 0),
                      }))}
                    />
                  ) : !audience.traffic.error ? (
                    <EmptyNote>No traffic source breakdown available.</EmptyNote>
                  ) : null}
                </Panel>
              </div>
            </div>
          ) : null}

          {tab === "live" && liveAnalytics ? (
            <div className="space-y-6">
              {(() => {
                const la = liveAnalytics;
                const views = reportStat(la.liveTotals, (d) => d?.views, compact);
                const watch = reportStat(la.liveTotals, (d) => d?.estimatedMinutesWatched, hoursOf);
                const avd = reportStat(la.liveTotals, (d) => d?.averageViewDuration, duration);
                const peaks = Object.values(la.concurrents)
                  .map((c) => c.data?.peakConcurrentViewers)
                  .filter((v): v is number => typeof v === "number");
                const peakMax = peaks.length ? Math.max(...peaks) : null;
                const cv = la.liveContent;
                const replayViews =
                  cv.data && la.liveTotals.data ? Math.max(0, cv.data.views - la.liveTotals.data.views) : null;
                return (
                  <>
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                      <Stat label="Live Stream Views" value={views.value} sub={views.sub ?? "Watched during the broadcast"} tone="fire" />
                      <Stat label="Live Watch Time" value={watch.value} sub={watch.sub ?? "During the broadcast"} />
                      <Stat label="Avg Live View Duration" value={avd.value} sub={avd.sub} />
                      <Stat
                        label={live?.status === "live" ? "Watching now" : "Peak concurrent"}
                        value={
                          live?.status === "live"
                            ? compact(live.viewers)
                            : peakMax != null
                              ? compact(peakMax)
                              : "Delayed"
                        }
                        sub={
                          live?.status === "live"
                            ? "Current concurrent viewers (YouTube Data API)"
                            : peakMax != null
                              ? `Highest across the last ${peaks.length} stream${peaks.length === 1 ? "" : "s"}`
                              : "Not reported yet for recent streams"
                        }
                        tone={live?.status === "live" ? "bad" : undefined}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                      <Stat
                        label="Live content views"
                        value={reportStat(cv, (d) => d.views, compact).value}
                        sub={cv.data ? "Broadcast + replay of live streams" : reportStat(cv, (d) => d.views, compact).sub}
                      />
                      <Stat
                        label="Replay views"
                        value={replayViews != null ? compact(replayViews) : reportStat(cv, (d) => d.views, compact).value}
                        sub="Live-stream content watched after it ended"
                      />
                      <Stat
                        label="Live content watch time"
                        value={reportStat(cv, (d) => d.estimatedMinutesWatched, hoursOf).value}
                        sub={cv.data?.averageViewDuration != null ? `avg ${duration(cv.data.averageViewDuration)} per view` : undefined}
                      />
                      <Stat
                        label="Live engagement"
                        value={cv.data ? `${compact(cv.data.likes)} likes` : reportStat(cv, (d) => d.likes, compact).value}
                        sub={cv.data ? `${compact(cv.data.comments)} comments · ${compact(cv.data.shares)} shares · +${compact(cv.data.subscribersGained)} subs` : undefined}
                      />
                    </div>
                  </>
                );
              })()}

              <div className="grid gap-6 lg:grid-cols-2">
                <Panel title="Live views per day" desc="Views watched during broadcasts, by day.">
                  <ReportNotice status={liveAnalytics.liveDaily.status} error={liveAnalytics.liveDaily.error} />
                  {liveAnalytics.liveDaily.data?.length ? (
                    <AreaChart
                      label="Live views"
                      data={liveAnalytics.liveDaily.data.map((d) => ({ day: String(d.day), value: Number(d.views ?? 0) }))}
                    />
                  ) : !liveAnalytics.liveDaily.error ? (
                    <EmptyNote>No live viewing in this range (or YouTube is still processing it).</EmptyNote>
                  ) : null}
                </Panel>
                <Panel title="Live viewing by month" desc="Daily live rows summed per calendar month.">
                  <ReportNotice status={liveAnalytics.liveDaily.status} error={liveAnalytics.liveDaily.error} />
                  {liveAnalytics.liveDaily.data?.length ? (
                    <BarList
                      items={monthlyFromDaily(liveAnalytics.liveDaily.data).map((m) => ({
                        label: new Date(`${m.month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }),
                        value: m.views,
                        sub: `${hoursOf(m.estimatedMinutesWatched)}${m.averageViewDuration != null ? ` · avg ${duration(m.averageViewDuration)}` : ""}`,
                      }))}
                    />
                  ) : !liveAnalytics.liveDaily.error ? (
                    <EmptyNote>No monthly live data for this range.</EmptyNote>
                  ) : null}
                </Panel>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <Panel title="Live vs on-demand viewing">
                  <ReportNotice status={liveAnalytics.liveVsVod.status} error={liveAnalytics.liveVsVod.error} />
                  {liveAnalytics.liveVsVod.data?.length ? (
                    <BarList
                      items={liveAnalytics.liveVsVod.data.map((r) => ({
                        label: r.liveOrOnDemand === "LIVE" ? "Watched live" : "On-demand / Replay",
                        value: Number(r.views ?? 0),
                        sub: `${compact(Math.round(Number(r.estimatedMinutesWatched ?? 0) / 60))} h · avg ${duration(Number(r.averageViewDuration ?? 0))}`,
                      }))}
                    />
                  ) : !liveAnalytics.liveVsVod.error ? (
                    <EmptyNote>No live/on-demand split for this range.</EmptyNote>
                  ) : null}
                </Panel>

                <Panel
                  title="Monetization summary"
                  desc="Financial metrics are strictly restricted to Revenue & Monetization."
                >
                  {canRevenue ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-void/40 p-4">
                      <div className="text-xs text-muted">
                        Inspect official YouTube Analytics ad/Premium revenue and gross Super Chat ledger entries privately.
                      </div>
                      <Link href="/dashboard/admin/revenue" className="btn btn-fire btn-sm">Open Revenue Dashboard</Link>
                    </div>
                  ) : (
                    <EmptyNote>Revenue metrics require explicit financial permission (`revenue.view`).</EmptyNote>
                  )}
                </Panel>
              </div>

              <Panel
                title="Live stream performance & stream history"
                desc="Live = watched during the broadcast; Replay = watched after it ended (selected range). Peak/avg concurrent from YouTube Analytics."
              >
                <ReportNotice status={liveAnalytics.liveVideos.status} error={liveAnalytics.liveVideos.error} />
                <ReportNotice status={liveAnalytics.streamTotals.status} error={liveAnalytics.streamTotals.error} />
                {liveAnalytics.streamRows.length ? (
                  <TableWrap>
                    <table className="tbl">
                      <thead>
                        <tr>
                          <th>Stream</th>
                          <th>Date</th>
                          <th>Duration</th>
                          <th>Live views</th>
                          <th>Replay views</th>
                          <th>Live watch time</th>
                          <th>Peak / avg concurrent</th>
                          <th>Engagement</th>
                        </tr>
                      </thead>
                      <tbody>
                        {liveAnalytics.streamRows.map((st) => {
                          const rep = liveAnalytics.liveVideos.data?.find((x) => x.video === st.id);
                          const tot = liveAnalytics.streamTotals.data?.find((x) => x.video === st.id);
                          const conc = liveAnalytics.concurrents[st.id];
                          const bot = liveAnalytics.botStreamRows.find((b) => b.video_id === st.id);
                          const liveViews = rep ? Number(rep.views ?? 0) : null;
                          const replay = tot && liveViews != null ? Math.max(0, Number(tot.views ?? 0) - liveViews) : null;
                          const noData = liveAnalytics.liveVideos.error ? "Error" : "—";
                          const durSec =
                            st.actual_start && st.actual_end
                              ? Math.max(0, Math.round((new Date(st.actual_end).getTime() - new Date(st.actual_start).getTime()) / 1000))
                              : st.duration_s;
                          return (
                            <tr key={st.id}>
                              <td>
                                <Link href={`?tab=overview&range=${range}&video=${st.id}`} className="font-medium hover:text-ember-2">
                                  {st.title}
                                </Link>
                                <div className="text-[11px] text-dim">{st.kind}</div>
                              </td>
                              <td className="text-xs text-muted">
                                {fmtDateTime(st.actual_start ?? st.published_at)}
                              </td>
                              <td className="font-mono text-xs">{durSec ? duration(durSec) : "—"}</td>
                              <td className="font-mono text-xs">{liveViews != null ? num(liveViews) : noData}</td>
                              <td className="font-mono text-xs">{replay != null ? num(replay) : liveAnalytics.streamTotals.error ? "Error" : "—"}</td>
                              <td className="font-mono text-xs">
                                {rep ? hoursOf(Number(rep.estimatedMinutesWatched ?? 0)) : noData}
                                {rep?.averageViewDuration != null ? <div className="text-[11px] text-dim">avg {duration(Number(rep.averageViewDuration))}</div> : null}
                              </td>
                              <td className="font-mono text-xs">
                                {st.kind === "live" && live?.status === "live" && live.videoId === st.id ? (
                                  <span className="text-bad">{compact(live.viewers)} now</span>
                                ) : conc?.data?.peakConcurrentViewers != null ? (
                                  `${compact(conc.data.peakConcurrentViewers)} / ${conc.data.averageConcurrentViewers != null ? compact(Math.round(conc.data.averageConcurrentViewers)) : "—"}`
                                ) : conc?.status === "api_error" ? (
                                  "Error"
                                ) : conc ? (
                                  "Delayed"
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td className="text-xs text-muted">
                                {tot ? `${compact(Number(tot.likes ?? 0))} likes · ${compact(Number(tot.comments ?? 0))} comments` : `${compact(st.likes)} likes`}
                                {bot ? ` · ${bot.unique_chatters} chatters · ${bot.messages} msgs` : ""}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </TableWrap>
                ) : (
                  <EmptyNote>No live streams or replays synced yet.</EmptyNote>
                )}
              </Panel>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
