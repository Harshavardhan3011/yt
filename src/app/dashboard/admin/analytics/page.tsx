import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getChannel, getLiveState, getVideo } from "@/lib/youtube";
import { analyticsBundle, latestReportingDate, CONTENT_TYPE_LABELS, TRAFFIC_LABELS } from "@/lib/analytics";
import { DashHeader, Panel, Stat, EmptyNote } from "@/components/dash/ui";
import { AreaChart, BarList, NetBars } from "@/components/dash/charts";
import { compact, duration, fmtDate, istDay, num, timeAgo, ytThumb } from "@/lib/utils";
import { DateTimeInput } from "@/components/date-time-input";

const PRESETS = [
  { key: "today", label: "Today" },
  { key: "7", label: "7 days" },
  { key: "28", label: "28 days" },
  { key: "90", label: "90 days" },
  { key: "365", label: "1 year" },
  { key: "custom", label: "Custom" },
];
const COUNTRY = new Intl.DisplayNames(["en"], { type: "region" });
const shift = (day: string, n: number) => new Date(new Date(day + "T00:00:00Z").getTime() + n * 86400_000).toISOString().slice(0, 10);

function ErrorNote({ error }: { error: string | null }) {
  return error ? <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">{error}</p> : null;
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; video?: string }> }) {
  const sp = await searchParams;
  await requirePerm("youtube.analytics", "/dashboard/admin/analytics");
  const range = PRESETS.find((p) => p.key === sp.range)?.key ?? "28";
  const [channel, live, latest, snaps] = await Promise.all([
    getChannel(),
    getLiveState().catch(() => null),
    latestReportingDate(),
    sql<{ key: string; value: { subscribers: number | null; views: number | null; videos: number | null } }[]>`
      select key, value from settings where key like 'yt:snap:%' order by key desc limit 2`,
  ]);
  const video = sp.video ? await getVideo(sp.video).catch(() => null) : null;
  const today = istDay();
  const yesterdaySnap = snaps.find((s) => s.key < `yt:snap:${today}`)?.value;
  const subsToday = channel?.subscribers != null && yesterdaySnap?.subscribers != null ? channel.subscribers - yesterdaySnap.subscribers : null;
  const viewsToday = channel?.views != null && yesterdaySnap?.views != null ? channel.views - yesterdaySnap.views : null;

  const end = range === "custom" && sp.to ? sp.to : latest ?? shift(today, -2);
  const start = range === "custom" && sp.from ? sp.from : shift(end, -(parseInt(range, 10) || 28) + 1);
  const bundle = range === "today" ? null : await analyticsBundle(start, end, sp.video);
  const t = bundle?.totals.data;
  const daily = bundle?.daily.data ?? [];
  const qs = (extra: Record<string, string>) => "?" + new URLSearchParams({ range, ...(sp.video ? { video: sp.video } : {}), ...(range === "custom" ? { from: start, to: end } : {}), ...extra }).toString();

  return (
    <div className="space-y-6">
      <DashHeader
        eyebrow={video ? "Video analytics" : "Channel analytics"}
        title={video ? video.title : "YouTube analytics"}
        desc={`Real data from YouTube Analytics. Latest reporting date: ${latest ? fmtDate(latest) : "unknown"} — YouTube finalises data 2–3 days late, so ranges end there.`}
      >
        {video ? <Link href={`?range=${range}`} className="btn btn-ghost btn-sm">← Channel</Link> : null}
      </DashHeader>

      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.filter((p) => p.key !== "custom").map((p) => (
          <Link key={p.key} href={`?range=${p.key}${sp.video ? `&video=${sp.video}` : ""}`} className={range === p.key ? "chip chip-fire" : "chip"}>{p.label}</Link>
        ))}
        <form className="ml-auto flex flex-wrap items-center gap-2">
          <input type="hidden" name="range" value="custom" />
          {sp.video ? <input type="hidden" name="video" value={sp.video} /> : null}
          <DateTimeInput mode="date" name="from" defaultValue={start} max={end} size="sm" required className="w-44" />
          <span className="text-muted">→</span>
          <DateTimeInput mode="date" name="to" defaultValue={end} max={today} size="sm" required className="w-44" />
          <button className="btn btn-ghost btn-sm">Apply</button>
        </form>
      </div>

      {range === "today" ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Subscribers" value={channel?.subscribers != null ? num(channel.subscribers) : "hidden"} sub={subsToday != null ? `${subsToday >= 0 ? "+" : ""}${subsToday} since yesterday` : "Change appears after one day of tracking"} tone="fire" />
            <Stat label="Total views" value={compact(channel?.views)} sub={viewsToday != null ? `+${compact(viewsToday)} since yesterday` : undefined} />
            <Stat label="Videos" value={num(channel?.videos)} />
            <Stat label="Live now" value={live?.status === "live" ? `${compact(live.viewers)} watching` : live?.status === "upcoming" ? "Scheduled" : "Offline"} tone={live?.status === "live" ? "bad" : undefined} sub={live?.checkedAt ? `checked ${timeAgo(live.checkedAt)}` : undefined} />
          </div>
          <p className="text-sm text-muted">“Today” uses live channel counters (YouTube Data API, refreshed every 30 minutes) because YouTube Analytics doesn&apos;t report the current day yet. Pick a range for full analytics.</p>
        </>
      ) : bundle ? (
        <>
          <ErrorNote error={bundle.totals.error} />
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Views" value={compact(t?.views)} tone="fire" />
            <Stat label="Watch time" value={`${compact(Math.round((t?.estimatedMinutesWatched ?? 0) / 60))} h`} />
            <Stat label="Avg view duration" value={duration(t?.averageViewDuration ?? 0)} sub={t?.averageViewPercentage ? `${Number(t.averageViewPercentage).toFixed(1)}% viewed` : undefined} />
            <Stat label="Subscribers" value={`${(t?.subscribersGained ?? 0) - (t?.subscribersLost ?? 0) >= 0 ? "+" : ""}${num((t?.subscribersGained ?? 0) - (t?.subscribersLost ?? 0))}`} sub={`+${num(t?.subscribersGained ?? 0)} / -${num(t?.subscribersLost ?? 0)}`} tone={(t?.subscribersGained ?? 0) >= (t?.subscribersLost ?? 0) ? "ok" : "bad"} />
            <Stat label="Likes" value={compact(t?.likes)} />
            <Stat label="Comments" value={compact(t?.comments)} />
            <Stat label="Shares" value={compact(t?.shares)} />
            <Stat label="Range" value={<span className="text-lg">{fmtDate(start)} – {fmtDate(end)}</span>} />
          </div>

          {daily.length ? (
            <>
              <div className="grid gap-6 lg:grid-cols-2">
                <Panel><AreaChart label="Views" data={daily.map((d) => ({ day: d.day, value: Number(d.views) }))} /></Panel>
                <Panel><AreaChart label="Watch time (minutes)" unit=" min" data={daily.map((d) => ({ day: d.day, value: Number(d.estimatedMinutesWatched) }))} /></Panel>
              </div>
              <Panel><NetBars label="Subscribers gained vs lost" data={daily.map((d) => ({ day: d.day, gained: Number(d.subscribersGained), lost: Number(d.subscribersLost) }))} /></Panel>
              <details className="card p-4 text-sm">
                <summary className="cursor-pointer text-muted">Daily table</summary>
                <div className="mt-3 max-h-80 overflow-auto">
                  <table className="tbl">
                    <thead><tr><th>Day</th><th>Views</th><th>Minutes</th><th>Subs +</th><th>Subs −</th><th>Likes</th></tr></thead>
                    <tbody>{daily.map((d) => <tr key={d.day}><td>{fmtDate(d.day)}</td><td>{num(d.views)}</td><td>{num(d.estimatedMinutesWatched)}</td><td>{d.subscribersGained}</td><td>{d.subscribersLost}</td><td>{d.likes}</td></tr>)}</tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <ErrorNote error={bundle.daily.error} />
          )}

          {!sp.video ? (
            <Panel title="Top videos" desc="Click a video for its own analytics.">
              <ErrorNote error={bundle.top.error} />
              {bundle.top.data?.length ? (
                <TopVideos rows={bundle.top.data} href={(id) => qs({ video: id })} />
              ) : !bundle.top.error ? <EmptyNote>No views in this range.</EmptyNote> : null}
            </Panel>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-2">
            {!sp.video ? (
              <Panel title="By content type">
                <ErrorNote error={bundle.ctype.error} />
                <BarList items={(bundle.ctype.data ?? []).map((r) => ({ label: CONTENT_TYPE_LABELS[r.creatorContentType] ?? r.creatorContentType, value: Number(r.views), sub: `${compact(Math.round(Number(r.estimatedMinutesWatched) / 60))} h` }))} />
              </Panel>
            ) : null}
            <Panel title="Live vs on-demand">
              <ErrorNote error={bundle.live.error} />
              <BarList items={(bundle.live.data ?? []).map((r) => ({ label: r.liveOrOnDemand === "LIVE" ? "Watched live" : "On-demand", value: Number(r.views), sub: `${compact(Math.round(Number(r.estimatedMinutesWatched) / 60))} h` }))} />
            </Panel>
            <Panel title="Traffic sources">
              <ErrorNote error={bundle.traffic.error} />
              <BarList items={(bundle.traffic.data ?? []).slice(0, 10).map((r) => ({ label: TRAFFIC_LABELS[r.insightTrafficSourceType] ?? r.insightTrafficSourceType, value: Number(r.views) }))} />
            </Panel>
            <Panel title="Devices">
              <ErrorNote error={bundle.devices.error} />
              <BarList items={(bundle.devices.data ?? []).map((r) => ({ label: String(r.deviceType).toLowerCase().replace(/^\w/, (c: string) => c.toUpperCase()), value: Number(r.views) }))} />
            </Panel>
            <Panel title="Top countries">
              <ErrorNote error={bundle.geo.error} />
              <BarList items={(bundle.geo.data ?? []).map((r) => ({ label: (() => { try { return COUNTRY.of(r.country) ?? r.country; } catch { return r.country; } })(), value: Number(r.views) }))} />
            </Panel>
            <Panel title="Subscribers vs non-subscribers">
              <ErrorNote error={bundle.subscribed.error} />
              <BarList items={(bundle.subscribed.data ?? []).map((r) => ({ label: r.subscribedStatus === "SUBSCRIBED" ? "Subscribed viewers" : "Not subscribed", value: Number(r.views), sub: `avg ${duration(Number(r.averageViewDuration))}` }))} />
            </Panel>
            <Panel title="Audience age & gender" desc="Share of views (signed-in viewers).">
              <ErrorNote error={bundle.demo.error} />
              {bundle.demo.data?.length ? (
                <BarList unit="%" max={100} items={bundle.demo.data.filter((r) => Number(r.viewerPercentage) > 0).map((r) => ({ label: `${String(r.ageGroup).replace("age", "").replace("-", "–")} · ${String(r.gender).toLowerCase()}`, value: Number(Number(r.viewerPercentage).toFixed(1)) }))} />
              ) : !bundle.demo.error ? <p className="text-sm text-muted">Not enough data for this range.</p> : null}
            </Panel>
          </div>
        </>
      ) : null}
    </div>
  );
}

async function TopVideos({ rows, href }: { rows: Record<string, any>[]; href: (id: string) => string }) {
  const ids = rows.map((r) => String(r.video));
  const meta = await sql<{ id: string; title: string; thumbnail: string | null; kind: string }[]>`select id, title, thumbnail, kind from yt_videos where id = any(${ids})`;
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>Video</th><th>Views</th><th>Watch h</th><th>Avg dur.</th><th>Likes</th><th>Subs</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const m = meta.find((x) => x.id === r.video);
            return (
              <tr key={r.video}>
                <td>
                  <Link href={href(r.video)} className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ytThumb(m?.thumbnail ?? `https://i.ytimg.com/vi/${r.video}/mqdefault.jpg`, "sm")} alt="" loading="lazy" className="h-10 w-16 rounded object-cover" />
                    <span className="line-clamp-2 max-w-80">{m?.title ?? r.video}</span>
                    {m?.kind && m.kind !== "video" ? <span className="chip">{m.kind}</span> : null}
                  </Link>
                </td>
                <td className="font-mono">{num(r.views)}</td>
                <td className="font-mono">{compact(Math.round(Number(r.estimatedMinutesWatched) / 60))}</td>
                <td className="font-mono">{duration(Number(r.averageViewDuration))}</td>
                <td className="font-mono">{num(r.likes)}</td>
                <td className="font-mono">+{num(r.subscribersGained)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
