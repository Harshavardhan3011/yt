import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { DashHeader, EmptyNote, Panel, Stat } from "@/components/dash/ui";
import { ActionButton } from "@/components/dash/form";
import { BarList } from "@/components/dash/charts";
import { refreshPlanner } from "@/app/actions/studio";
import { hourLabel, plannerStats, type Planner } from "@/lib/studio";
import { cn, compact, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** 24 IST hours as columns; height = performance vs the channel's usual result. Best hour highlighted. */
function HourStrip({ data, unit, empty }: { data: { label: string; value: number; n: number; extra?: string }[]; unit: string; empty: string }) {
  const byLabel = new Map(data.map((d) => [d.label, d]));
  const max = Math.max(0.01, ...data.map((d) => d.value));
  const top = [...data].sort((a, b) => b.value - a.value)[0]?.label;
  if (!data.length) return <EmptyNote>{empty}</EmptyNote>;
  return (
    <div>
      <div className="flex h-36 items-end gap-[3px]" role="img" aria-label={`By IST hour. Best: ${top}`}>
        {Array.from({ length: 24 }, (_, h) => {
          const d = byLabel.get(hourLabel(h));
          return (
            <div key={h} className="group relative flex h-full flex-1 items-end" title={d ? `${hourLabel(h)} IST · ${d.value}${unit} · ${d.n} ${d.extra ?? ""}` : `${hourLabel(h)} IST · no data`}>
              <div
                className={cn("w-full rounded-t-[4px] transition-colors", d ? (d.label === top ? "bg-ember" : "bg-ember/45 group-hover:bg-ember/70") : "bg-line/50")}
                style={{ height: d ? `${Math.max(6, (d.value / max) * 100)}%` : "3%" }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[10px] text-dim">
        {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => <span key={h}>{hourLabel(h)}</span>)}
      </div>
    </div>
  );
}

const TONE: Record<Planner["recommendations"][number]["tone"], string> = { fire: "chip-fire", ok: "chip-ok", warn: "chip-warn" };
const TYPE_CLASS: Record<string, string> = { Live: "border-bad/40 text-bad", Short: "border-ember/50 text-ember-2", "Long video": "border-ok/40 text-ok" };

export default async function PlannerPage() {
  await requirePerm(["youtube.analytics", "content.manage"], "/dashboard/admin/planner");
  const p = await plannerStats();
  const k = Object.fromEntries(p.kinds.map((x) => [x.kind, x]));
  const live = k.replay, short = k.short, long = k.video;
  const maxWeek = Math.max(1, ...p.weekly.map((w) => w.live + w.short + w.video));

  return (
    <div className="space-y-6">
      <DashHeader
        eyebrow="Creator studio"
        title="Idea Planner"
        desc={`When to post, how long, and what — worked out from ${p.total} public uploads and streams. Times are IST. “1.4×” means 40% more views than that format usually gets.`}
      >
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/admin/researcher" className="btn btn-fire btn-sm">AI Researcher →</Link>
          <ActionButton action={refreshPlanner}>Recalculate</ActionButton>
        </div>
      </DashHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Live streams" value={live?.count ?? 0} tone="fire" sub={`${live?.perWeek ?? 0}/week · median ${compact(live?.medianViews)} views`} />
        <Stat label="Shorts" value={short?.count ?? 0} tone={short?.daysSinceLast != null && short.daysSinceLast > 14 ? "warn" : "ok"} sub={short?.lastAt ? `last ${timeAgo(short.lastAt)} · median ${compact(short.medianViews)} views` : "none yet"} />
        <Stat label="Long videos" value={long?.count ?? 0} tone={long?.count ? "ok" : "warn"} sub={long?.count ? `median ${compact(long.medianViews)} views` : "none yet — big opportunity"} />
        <Stat label="Updated" value={<span className="text-lg">{timeAgo(p.generatedAt)}</span>} sub="refreshes every 10 min" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel title="What to do next" desc="Ranked suggestions from your own numbers.">
          <ul className="space-y-3">
            {p.recommendations.map((r) => (
              <li key={r.title} className="rounded-xl border border-line bg-void/40 px-4 py-3">
                <div className="flex items-start gap-2">
                  <span className={cn("chip mt-0.5 shrink-0", TONE[r.tone])}>{r.tone === "warn" ? "fix" : r.tone === "fire" ? "best" : "tip"}</span>
                  <div>
                    <div className="font-semibold">{r.title}</div>
                    <div className="text-sm text-muted">{r.detail}</div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Suggested week" desc="A starting schedule built from the best slots. Adjust freely.">
          <ul className="space-y-2">
            {p.weekPlan.map((d) => (
              <li key={d.day} className="grid grid-cols-[3rem_1fr] gap-3 rounded-xl border border-line bg-void/40 px-3 py-2">
                <span className="pt-0.5 font-display font-bold">{d.day}</span>
                <div className="space-y-1">
                  {d.items.map((it, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className={cn("chip", TYPE_CLASS[it.type])}>{it.type}</span>
                      <span className="font-mono text-xs">{it.time}</span>
                      <span className="text-xs text-muted">{it.note}</span>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Best time to go live" desc="Performance by IST start hour (bar = views vs. your usual stream). Hover for details.">
          <HourStrip data={p.liveHours.map((h) => ({ label: h.label, value: h.score, n: h.n, extra: "streams" }))} unit="×" empty="Not enough streams yet." />
          {p.liveSlots.length ? (
            <div className="mt-5">
              <div className="label mb-2">Top day + time slots</div>
              <ol className="space-y-1.5 text-sm">
                {p.liveSlots.map((s, i) => (
                  <li key={s.label} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-void/40 px-3 py-1.5">
                    <span><span className="mr-2 font-mono text-xs text-dim">#{i + 1}</span>{s.label}</span>
                    <span className="font-mono text-xs text-muted">{s.score}× · {s.n} streams · {compact(s.medianViews)} views</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </Panel>

        <Panel title="Best day to go live" desc="Median views vs. your usual stream, by IST weekday.">
          {p.liveDays.length ? <BarList items={p.liveDays.map((d) => ({ label: d.label, value: d.score, sub: `${d.n} streams` }))} unit="×" /> : <EmptyNote>Not enough streams yet.</EmptyNote>}
        </Panel>

        <Panel title="Stream length" desc="Which stream lengths reach the most viewers.">
          {p.liveLength.length ? <BarList items={p.liveLength.map((b) => ({ label: b.label, value: b.score, sub: `${b.n} streams · ${compact(b.medianViews)} views` }))} unit="×" /> : <EmptyNote>No stream data.</EmptyNote>}
        </Panel>

        <Panel title="Shorts — best hour & length" desc="Shorts by IST upload hour and by length.">
          <HourStrip data={p.shortHours.map((h) => ({ label: h.label, value: h.score, n: h.n, extra: "Shorts" }))} unit="×" empty="Not enough Shorts yet — post a few to unlock timing." />
          {p.shortLength.length ? <div className="mt-5"><BarList items={p.shortLength.map((b) => ({ label: b.label, value: b.score, sub: `${b.n} Shorts · ${compact(b.medianViews)} views` }))} unit="×" /></div> : null}
        </Panel>

        <Panel title="Title words that work" desc="Words in your titles (≥3 uploads) and how those uploads perform.">
          {p.keywordsTop.length ? (
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <div className="label mb-2">Above average</div>
                <BarList items={p.keywordsTop.map((w) => ({ label: w.word, value: w.score, sub: `${w.n}` }))} unit="×" />
              </div>
              <div>
                <div className="label mb-2">Below average</div>
                <ul className="space-y-1.5 text-sm">
                  {p.keywordsLow.map((w) => <li key={w.word} className="flex justify-between gap-3"><span>{w.word}</span><span className="font-mono text-xs text-muted">{w.score}× · {w.n}</span></li>)}
                </ul>
              </div>
            </div>
          ) : <EmptyNote>Not enough titles yet.</EmptyNote>}
        </Panel>

        <Panel title="Upload rhythm — last 12 weeks" desc="Uploads per week (live · Shorts · long) and median live views.">
          <ul className="space-y-1.5">
            {p.weekly.map((w) => (
              <li key={w.week} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3 text-xs" title={`Week to ${w.week}: ${w.live} live, ${w.short} Shorts, ${w.video} long · median live views ${w.liveViews}`}>
                <span className="font-mono text-dim">{w.week.slice(5)}</span>
                <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-line/50">
                  {w.live ? <div className="h-full bg-ember" style={{ width: `${(w.live / maxWeek) * 100}%` }} /> : null}
                  {w.short ? <div className="h-full bg-ember-2/60" style={{ width: `${(w.short / maxWeek) * 100}%` }} /> : null}
                  {w.video ? <div className="h-full bg-ok/70" style={{ width: `${(w.video / maxWeek) * 100}%` }} /> : null}
                </div>
                <span className="font-mono text-muted">{w.live}·{w.short}·{w.video}{w.liveViews ? ` · ${compact(w.liveViews)}` : ""}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-ember" />Live</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-ember-2/60" />Shorts</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-ok/70" />Long videos</span>
          </div>
        </Panel>
      </div>

      <Panel title="When live chat is busiest" desc="Messages the YouTube bot read in the last 90 days, by IST hour — best time for polls, giveaways and chat games.">
        <HourStrip data={p.chatHours.map((c) => ({ label: hourLabel(c.hour), value: c.messages, n: c.messages, extra: "messages" }))} unit=" msgs" empty="No live-chat data yet — it fills in once the YouTube bot has been in a few streams." />
      </Panel>
    </div>
  );
}
