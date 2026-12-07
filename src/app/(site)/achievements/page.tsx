import { Award, Medal, Trophy } from "lucide-react";
import { contentByKind, teamStats, type ContentItem } from "@/lib/data";
import { cached } from "@/lib/cache";
import { Empty, PageHero } from "@/components/site/ui";
import { fmtDate } from "@/lib/utils";

export const metadata = { title: "Achievements" };
export const dynamic = "force-dynamic";

export default async function AchievementsPage() {
  const [items, milestones, teams] = await Promise.all([
    cached("content:achievement", 30_000, () => contentByKind("achievement")),
    cached("content:milestone", 30_000, () => contentByKind("milestone")),
    teamStats({ publicOnly: true }),
  ]);
  const creator = items.filter((a) => (a.data?.scope ?? "creator") === "creator");
  const guild = items.filter((a) => a.data?.scope === "guild");
  const teamAch = teams.flatMap((t) => (t.achievements ?? []).map((a) => ({ team: t.name, a })));

  const Section = ({ title, list, icon: Icon }: { title: string; list: ContentItem[]; icon: typeof Trophy }) =>
    list.length ? (
      <div className="mb-16">
        <h2 className="h-display mb-6 text-3xl" data-reveal="left">{title}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-stagger="">
          {list.map((a) => (
            <div key={a.id} className="hud relative overflow-hidden border border-line bg-panel p-6">


              {a.media_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.media_url} alt="" className="mb-4 aspect-video w-full rounded-xl object-cover" />
              ) : (
                <Icon className="size-8 text-gold" />
              )}
              <div className="mt-3 font-display text-xl font-bold">{a.title}</div>
              {a.data?.date ? <div className="font-mono text-xs text-ember-2">{fmtDate(a.data.date)}</div> : null}
              {a.body ? <p className="mt-2 text-sm text-muted">{a.body}</p> : null}
            </div>
          ))}
        </div>
      </div>
    ) : null;

  return (
    <>
      <PageHero eyebrow="Hall of fame" title="Achievements" sub="Creator milestones and guild wins." />
      <section className="mx-auto max-w-7xl px-5 pb-24">
        <Section title="Creator milestones" list={milestones} icon={Medal} />
        <Section title="Creator achievements" list={creator} icon={Trophy} />
        <Section title="Guild achievements" list={guild} icon={Award} />
        {teamAch.length ? (
          <div>
            <h2 className="h-display mb-6 text-3xl">Team achievements</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {teamAch.map((t, i) => (
                <li key={i} className="card flex items-center gap-3 p-4">
                  <Trophy className="size-5 text-gold" /> <b>{t.team}</b> <span className="text-muted">— {t.a}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {!items.length && !milestones.length && !teamAch.length ? <Empty title="Achievements coming soon">Milestones and guild wins will be added by the team.</Empty> : null}
      </section>
    </>
  );
}
