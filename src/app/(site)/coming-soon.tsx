import { Gift, Swords, Trophy } from "lucide-react";
import { comingSoon } from "@/lib/data";
import { getSetting } from "@/lib/settings";
import { getSession } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { PageHero } from "@/components/site/ui";
import { Split } from "@/components/site/split";
import { PushButton } from "@/components/push-button";
import { Countdown } from "@/components/countdown";
import { Markdown } from "@/components/markdown";
import { EventRegister } from "@/components/event-register";
import { fmtDateTime } from "@/lib/utils";

const META = {
  tournament: { topic: "tournaments", feature: "tournaments", title: "Tournaments", icon: Trophy, sub: "Registrations, competitive teams, schedules, match details, results, points tables, winners and prizes.", bullets: ["Team registrations", "Brackets & schedules", "Match details & results", "Points tables", "Winners & prizes"] },
  scrim: { topic: "scrims", feature: "scrims", title: "Scrims", icon: Swords, sub: "Squad registrations, practice matches, room details, result submissions, points and team rankings.", bullets: ["Squad registrations", "Practice matches", "Room ID & password", "Result submissions", "Team rankings"] },
  giveaway: { topic: "giveaways", feature: "giveaways", title: "Giveaways", icon: Gift, sub: "Giveaway announcements, eligibility, entries, winner selection, prizes and claims.", bullets: ["Announcements", "Eligibility rules", "Entries", "Winner selection", "Prize claims"] },
} as const;

export async function ComingSoonPage({ kind }: { kind: "tournament" | "scrim" | "giveaway" }) {
  const m = META[kind];
  const [features, events, session] = await Promise.all([getSetting("features"), comingSoon(kind), getSession()]);
  const active = !!features?.[m.feature];
  const entered = session && events.length
    ? new Set((await sql<{ event_id: string }[]>`select event_id from event_entries where user_id = ${session.user.id} and event_id = any(${events.map((e) => e.id)})`).map((r) => r.event_id))
    : new Set<string>();

  return (
    <>
      <PageHero eyebrow={active ? "Now open" : "Coming soon"} title={m.title} sub={m.sub} accent="magenta">
        <PushButton topic={m.topic} label="Notify me when it opens" />
      </PageHero>
      <section className="mx-auto max-w-6xl px-5 pb-24 sm:px-6">
        {!active ? (
          <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
            <div className={`art ${kind === "giveaway" ? "art-magenta" : kind === "scrim" ? "art-ice" : "art-gold"} grid min-h-[320px] place-items-center rounded-[28px] p-8 ring-1 ring-line`} data-wipe="up">
              <div className="rounded-3xl bg-black/50 p-6 text-center text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md">
                <m.icon className="mx-auto size-10" />
                <div className="mt-4 font-display text-3xl font-semibold tracking-tight">Unlocking soon</div>
                <div className="mt-1 text-sm text-white/70">We&apos;ll alert you the moment it opens.</div>
              </div>
            </div>
            <div className="card p-6 sm:p-8">
              <Split as="h2" text="What's coming" className="h-display text-[clamp(1.8rem,4vw,2.6rem)]" />
              <ul className="mt-6 divide-y divide-line" data-stagger="">
                {m.bullets.map((b, i) => (
                  <li key={b} className="flex items-center gap-4 py-3.5 text-[15px] font-medium">
                    <span className="font-mono text-xs text-dim">0{i + 1}</span>
                    {b}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        {events.length ? (
          <div className="mt-12 grid gap-6 lg:grid-cols-2">
            {events.map((e) => (
              <article key={e.id} className="overflow-hidden rounded-[24px] border border-line bg-panel" data-reveal="up">
                {e.banner_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={e.banner_url} alt="" className="aspect-[21/9] w-full object-cover" />
                ) : null}
                <div className="p-6">
                  <div className="flex flex-wrap gap-2">
                    <span className={`chip ${active ? "chip-ok" : "chip-fire"}`}>{active ? (e.registrations_open ? "Registrations open" : "Announced") : "Coming soon"}</span>
                    {e.event_at ? <span className="chip">{fmtDateTime(e.event_at)}</span> : null}
                  </div>
                  <h3 className="mt-3 font-display text-2xl font-bold">{e.title}</h3>
                  {e.description ? <p className="mt-2 whitespace-pre-line text-muted">{e.description}</p> : null}
                  {e.event_at && new Date(e.event_at) > new Date() ? <Countdown to={e.event_at} className="mt-4" /> : null}
                  <div className="mt-5 grid gap-4 sm:grid-cols-2">
                    {e.prizes ? (
                      <div className="card p-4">
                        <div className="text-xs font-semibold text-gold">Prizes</div>
                        <p className="mt-1 whitespace-pre-line text-sm">{e.prizes}</p>
                      </div>
                    ) : null}
                    {e.eligibility ? (
                      <div className="card p-4">
                        <div className="text-xs font-semibold text-ice">Eligibility</div>
                        <p className="mt-1 whitespace-pre-line text-sm">{e.eligibility}</p>
                      </div>
                    ) : null}
                  </div>
                  {e.rules ? (
                    <details className="mt-4">
                      <summary className="cursor-pointer text-sm font-semibold text-ember-2">Rules</summary>
                      <div className="prose-pg mt-2 text-sm">
                        <Markdown text={e.rules} />
                      </div>
                    </details>
                  ) : null}
                  {active && e.registrations_open ? (
                    <div className="mt-5">
                      <EventRegister eventId={e.id} signedIn={!!session} entered={entered.has(e.id)} label={kind === "giveaway" ? "Enter giveaway" : "Register"} />
                    </div>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </section>
    </>
  );
}
