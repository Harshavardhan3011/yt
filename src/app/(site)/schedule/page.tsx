import { CalendarDays, Clock } from "lucide-react";
import { upcomingStreams } from "@/lib/youtube";
import { contentByKind } from "@/lib/data";
import { sql } from "@/lib/db";
import { cached } from "@/lib/cache";
import { Empty, PageHero } from "@/components/site/ui";
import { Countdown } from "@/components/countdown";
import { PushButton } from "@/components/push-button";
import { fmtDateTime, timeAgo, ytThumb } from "@/lib/utils";

export const metadata = { title: "Stream Schedule" };
export const dynamic = "force-dynamic";

export default async function SchedulePage() {
  const [streams, events, updates] = await Promise.all([
    upcomingStreams(),
    cached("content:event", 30_000, () => contentByKind("event")),
    cached("schedule:updates", 30_000, () =>
      sql<{ title: string; body: string; created_at: Date }[]>`
        select title, body, created_at from broadcasts
        where category = 'upcoming' and status = 'sent' and (title ilike 'Stream time changed%' or title ilike 'Stream cancelled%')
          and created_at > now() - interval '14 days'
        order by created_at desc limit 8`.then((r) => [...r]),
    ),
  ]);
  const upcomingEvents = events.filter((e) => !e.data?.at || new Date(e.data.at) > new Date(Date.now() - 6 * 3600_000));
  type Item = { key: string; kind: "stream" | "event"; title: string; at: Date | null; thumb: string | null; body?: string; id?: string };
  const items: Item[] = [
    ...streams.map((s) => ({ key: s.id, kind: "stream" as const, title: s.title, at: s.scheduled_start, thumb: s.thumbnail, id: s.id })),
    ...upcomingEvents.map((e) => ({ key: e.id, kind: "event" as const, title: e.title, at: e.data?.at ? new Date(e.data.at) : null, thumb: e.media_url, body: e.body })),
  ].sort((a, b) => (a.at?.getTime() ?? Infinity) - (b.at?.getTime() ?? Infinity));

  return (
    <>
      <PageHero eyebrow="All times in IST" title="Schedule" sub="Upcoming YouTube streams and creator events. Changes and cancellations show up here automatically.">
        <PushButton label="Remind me about streams" />
      </PageHero>
      <section className="mx-auto max-w-5xl px-5 pb-24">
        {items.length ? (
          <ol className="relative border-l-2 border-line pl-6 sm:pl-10">
            {items.map((it, i) => (
              <li key={it.key} className="relative mb-10" data-reveal="left" data-delay={String(i * 0.05)}>
                <span className="absolute -left-[33px] top-6 grid size-4 place-items-center rounded-full border-2 border-ember bg-void sm:-left-[49px]">
                  <span className="size-1.5 rounded-full bg-ember" />
                </span>
                <div className="card grid overflow-hidden sm:grid-cols-[260px_1fr]">
                  <div className="relative aspect-video sm:aspect-auto">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {it.thumb ? <img src={ytThumb(it.thumb)} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" /> : <div className="absolute inset-0 grid place-items-center bg-panel-2"><CalendarDays className="size-10 text-ember" /></div>}
                  </div>
                  <div className="p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`chip ${it.kind === "stream" ? "chip-fire" : ""}`}>{it.kind === "stream" ? "YouTube stream" : "Creator event"}</span>
                      <span className="flex items-center gap-1 text-sm text-muted">
                        <Clock className="size-4" /> {it.at ? fmtDateTime(it.at) : "Time TBA"}
                      </span>
                    </div>
                    <h3 className="mt-2 font-display text-xl font-bold">{it.title}</h3>
                    {it.body ? <p className="mt-1 line-clamp-3 text-sm text-muted">{it.body}</p> : null}
                    {it.at && it.at > new Date() ? <Countdown to={it.at} className="mt-4" /> : null}
                    <div className="mt-4 flex flex-wrap gap-2">
                      {it.kind === "stream" ? (
                        <>
                          <PushButton topic={`stream:${it.id}`} label="Set reminder" compact />
                          <a href={`https://www.youtube.com/watch?v=${it.id}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">On YouTube</a>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <Empty title="Nothing scheduled yet">PAVANI sometimes goes live without scheduling — enable alerts to catch surprise streams.</Empty>
        )}

        {updates.length ? (
          <div className="mt-16">
            <h2 className="h-display mb-4 text-2xl">Schedule updates</h2>
            <ul className="space-y-2">
              {updates.map((u, i) => (
                <li key={i} className="card flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span>
                    <b>{u.title}</b> — <span className="text-muted">{u.body}</span>
                  </span>
                  <span className="text-xs text-dim">{timeAgo(u.created_at)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </>
  );
}
