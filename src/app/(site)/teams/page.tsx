import { Shield, Trophy, Users } from "lucide-react";
import { teamRoster, teamStats } from "@/lib/data";
import { cached } from "@/lib/cache";
import { Empty, PageHero } from "@/components/site/ui";

export const metadata = { title: "Teams" };
export const dynamic = "force-dynamic";

export default async function TeamsPage() {
  const teams = await teamStats({ publicOnly: true });
  const rosters = await Promise.all(teams.map((t) => cached(`data:roster:${t.id}`, 60_000, () => teamRoster(t.id).then((r) => [...r]))));
  const types = [...new Set(teams.map((t) => t.team_type))];

  return (
    <>
      <PageHero eyebrow="Squads & rosters" title="Teams" sub="Guild squads, tournament rosters and scrim teams. Stats are verified match results only." />
      <section className="mx-auto max-w-7xl px-5 pb-24">
        {teams.length ? (
          types.map((type) => (
            <div key={type} className="mb-14">
              <h2 className="h-display mb-5 text-3xl" data-reveal="left">{type}</h2>
              <div className="grid gap-5 lg:grid-cols-2">
                {teams
                  .filter((t) => t.team_type === type)
                  .map((t) => {
                    const roster = rosters[teams.indexOf(t)];
                    return (
                      <article id={t.id} key={t.id} className="hud scroll-mt-28 overflow-hidden border border-line bg-panel" data-reveal="up">
                        <div className="flex items-center gap-4 border-b border-line p-5">
                          <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-panel-2">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {t.logo_url ? <img src={t.logo_url} alt="" className="size-full object-cover" /> : <Shield className="size-7 text-ember" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-display text-2xl font-bold">{t.name}</div>
                            {t.description ? <p className="line-clamp-2 text-sm text-muted">{t.description}</p> : null}
                          </div>
                        </div>
                        <div className="grid grid-cols-4 divide-x divide-line border-b border-line text-center">
                          {[
                            ["Matches", t.matches],
                            ["Wins", t.wins],
                            ["Kills", t.kills],
                            ["Win %", t.matches ? `${t.win_rate}%` : "—"],
                          ].map(([l, v]) => (
                            <div key={String(l)} className="py-3">
                              <div className="font-display text-xl font-bold">{v}</div>
                              <div className="text-[10px] text-muted">{l}</div>
                            </div>
                          ))}
                        </div>
                        <ul className="divide-y divide-line/60">
                          {roster.length ? (
                            roster.map((p) => (
                              <li key={p.user_id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                                <div className="size-8 shrink-0 overflow-hidden rounded-full bg-panel-2">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  {p.avatar_url ? <img src={p.avatar_url} alt="" className="size-full object-cover" /> : null}
                                </div>
                                <span className="font-semibold">{p.ign}</span>
                                {p.user_id === t.captain_id ? <span className="chip chip-fire">Captain / IGL</span> : null}
                                <span className="ml-auto text-xs text-muted">{p.game_role ?? ""}</span>
                                {p.roster === "sub" ? <span className="chip">Sub</span> : null}
                              </li>
                            ))
                          ) : (
                            <li className="flex items-center gap-2 px-5 py-4 text-sm text-muted">
                              <Users className="size-4" /> Roster being finalised
                            </li>
                          )}
                        </ul>
                        {t.achievements?.length ? (
                          <div className="flex flex-wrap gap-2 border-t border-line p-4">
                            {t.achievements.map((a) => (
                              <span key={a} className="chip chip-fire">
                                <Trophy className="size-3" /> {a}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
              </div>
            </div>
          ))
        ) : (
          <Empty title="Teams are being formed">Public squads and tournament rosters will appear here.</Empty>
        )}
      </section>
    </>
  );
}
