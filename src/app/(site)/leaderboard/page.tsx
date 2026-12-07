import Link from "next/link";
import { Crown, Medal } from "lucide-react";
import { fanLeaderboard, playerStats, teamStats } from "@/lib/data";
import { cached } from "@/lib/cache";
import { Empty, PageHero } from "@/components/site/ui";
import { cn, num } from "@/lib/utils";

export const metadata = { title: "Leaderboards" };
export const dynamic = "force-dynamic";

const TABS = [
  { k: "players", l: "Players" },
  { k: "squads", l: "Squads & teams" },
  { k: "fans", l: "Fan XP" },
];

function Avatar({ src, name }: { src: string | null; name: string }) {
  return (
    <div className="size-10 shrink-0 overflow-hidden rounded-full bg-panel-2 ring-1 ring-line-2">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        <div className="grid size-full place-items-center font-display font-bold text-ember">{name.slice(0, 1)}</div>
      )}
    </div>
  );
}

function Podium({ items }: { items: { name: string; avatar: string | null; value: string }[] }) {
  if (items.length < 3) return null;
  const order = [items[1], items[0], items[2]];
  const heights = ["h-28", "h-40", "h-20"];
  return (
    <div className="mx-auto mb-10 grid max-w-2xl grid-cols-3 items-end gap-3" data-stagger="">
      {order.map((p, i) => (
        <div key={i} className="text-center">
          <div className="mx-auto mb-2 size-16 overflow-hidden rounded-full ring-2 ring-ember sm:size-20">
            {p.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.avatar} alt="" className="size-full object-cover" />
            ) : (
              <div className="grid size-full place-items-center bg-panel-2 font-display text-2xl font-bold text-ember">{p.name.slice(0, 1)}</div>
            )}
          </div>
          <div className="truncate font-display font-bold">{p.name}</div>
          <div className="font-mono text-xs text-ember-2">{p.value}</div>
          <div className={cn("hud-sm mt-2 grid place-items-center border border-line bg-gradient-to-b from-ember/30 to-panel", heights[i])}>
            {i === 1 ? <Crown className="size-8 text-gold" /> : <Medal className={cn("size-7", i === 0 ? "text-[#cbd5e1]" : "text-[#d97706]")} />}
          </div>
        </div>
      ))}
    </div>
  );
}

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<{ tab?: string; period?: string; by?: string }> }) {
  const sp = await searchParams;
  const tab = sp.tab ?? "players";
  const period = (sp.period as "week" | "month" | "all") ?? "all";
  const by = (sp.by as "points" | "kills" | "kd" | "wins") ?? "points";
  const since = period === "week" ? new Date(Date.now() - 7 * 86400000) : period === "month" ? new Date(Date.now() - 30 * 86400000) : null;

  const players = tab === "players" ? await cached(`lb:p:${period}:${by}`, 30_000, () => playerStats({ since, orderBy: by, limit: 100 }).then((r) => [...r])) : [];
  const teams = tab === "squads" ? await teamStats({ publicOnly: true }) : [];
  const fans = tab === "fans" ? await cached(`lb:f:${period}`, 30_000, () => fanLeaderboard(period, 100).then((r) => [...r])) : [];
  const link = (o: Record<string, string>) => `/leaderboard?${new URLSearchParams({ tab, period, by, ...o })}`;

  return (
    <>
      <PageHero eyebrow="Rankings" title="Leaderboards" sub="Player rankings come from verified match results. Fan XP comes from genuine website activity." />
      <section className="mx-auto max-w-5xl px-5 pb-24">
        <div className="mb-6 flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Link key={t.k} href={`/leaderboard?tab=${t.k}`} scroll={false} className={cn("chip px-4 py-2", tab === t.k && "chip-fire")}>
              {t.l}
            </Link>
          ))}
        </div>
        {tab !== "squads" ? (
          <div className="mb-8 flex flex-wrap gap-2 text-xs">
            {(["week", "month", "all"] as const).map((p) => (
              <Link key={p} href={link({ period: p })} scroll={false} className={cn("chip", period === p && "chip-ok")}>
                {p === "week" ? "Weekly" : p === "month" ? "Monthly" : "All-time"}
              </Link>
            ))}
            {tab === "players"
              ? (["points", "kills", "kd", "wins"] as const).map((b) => (
                  <Link key={b} href={link({ by: b })} scroll={false} className={cn("chip", by === b && "chip-ok")}>
                    By {b === "kd" ? "K/D" : b}
                  </Link>
                ))
              : null}
          </div>
        ) : null}

        {tab === "players" ? (
          players.length ? (
            <>
              <Podium items={players.slice(0, 3).map((p) => ({ name: p.ign, avatar: p.avatar_url, value: by === "kd" ? `${p.kd} K/D` : `${num(p[by])} ${by}` }))} />
              <div className="card overflow-x-auto">
                <table className="tbl min-w-[640px]">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Player</th>
                      <th>Matches</th>
                      <th>Kills</th>
                      <th>Wins</th>
                      <th>K/D</th>
                      <th>Win %</th>
                      <th>Points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {players.map((p, i) => (
                      <tr key={p.user_id}>
                        <td className="font-mono text-muted">{i + 1}</td>
                        <td>
                          <div className="flex items-center gap-3">
                            <Avatar src={p.avatar_url} name={p.ign} />
                            <div>
                              <div className="font-semibold">{p.ign}</div>
                              <div className="text-xs text-muted">{p.game_roles?.join(" · ")}</div>
                            </div>
                          </div>
                        </td>
                        <td>{p.matches}</td>
                        <td>{p.kills}</td>
                        <td>{p.wins}</td>
                        <td>{p.kd}</td>
                        <td>{p.win_rate}%</td>
                        <td className="font-bold text-ember-2">{num(p.points)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <Empty title="No verified results yet">Rankings appear once leaders and managers approve match results.</Empty>
          )
        ) : null}

        {tab === "squads" ? (
          teams.length ? (
            <div className="card overflow-x-auto">
              <table className="tbl min-w-[600px]">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Team</th>
                    <th>Matches</th>
                    <th>Wins</th>
                    <th>Kills</th>
                    <th>Avg kills</th>
                    <th>Points</th>
                  </tr>
                </thead>
                <tbody>
                  {teams.map((t, i) => (
                    <tr key={t.id}>
                      <td className="font-mono text-muted">{i + 1}</td>
                      <td>
                        <div className="font-semibold">{t.name}</div>
                        <div className="text-xs text-muted">{t.team_type}</div>
                      </td>
                      <td>{t.matches}</td>
                      <td>{t.wins}</td>
                      <td>{t.kills}</td>
                      <td>{t.avg_kills}</td>
                      <td className="font-bold text-ember-2">{num(t.points)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No teams yet" />
          )
        ) : null}

        {tab === "fans" ? (
          fans.length ? (
            <>
              <Podium items={fans.slice(0, 3).map((f) => ({ name: f.display_name, avatar: f.avatar_url, value: `${num(f.xp)} XP` }))} />
              <ol className="grid gap-2">
                {fans.map((f, i) => (
                  <li key={f.user_id} className="card flex items-center gap-3 px-4 py-3">
                    <span className="w-8 font-mono text-muted">{i + 1}</span>
                    <Avatar src={f.avatar_url} name={f.display_name} />
                    <span className="font-semibold">{f.display_name}</span>
                    <span className="ml-auto font-mono font-bold text-ember-2">{num(f.xp)} XP</span>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <Empty title="No XP earned yet">Log in daily, vote in polls and post in the community to climb the board.</Empty>
          )
        ) : null}
      </section>
    </>
  );
}
