import { redirect } from "next/navigation";
import { can, requireUser } from "@/lib/auth/session";
import { defaultDashboardPath } from "@/lib/auth/roles";
import { isGuildmate } from "@/lib/dash-nav";
import { sql } from "@/lib/db";
import { playerStats } from "@/lib/data";
import { DashHeader, Panel, Stat, EmptyNote, StatusChip } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { submitPerformance } from "@/app/actions/me";
import { fmtDateTime, num } from "@/lib/utils";
import { DateTimeInput } from "@/components/date-time-input";

export default async function PerformancePage() {
  const { user: u } = await requireUser("/dashboard/guild/performance");
  if (!isGuildmate(u) && !can(u, "guild.manage") && !can(u, "stats.update")) {
    redirect(defaultDashboardPath(u.roles));
  }
  const [[stats], [month], matches, rank] = await Promise.all([
    playerStats({ userIds: [u.id] }),
    playerStats({ userIds: [u.id], since: new Date(Date.now() - 30 * 86400_000) }),
    sql<{ id: string; title: string; mode: string; played_at: Date; placement: number | null; won: boolean; status: string; team: string | null; kills: number; damage: number; note: string | null }[]>`
      select m.id, m.title, m.mode, m.played_at, m.placement, m.won, m.status, t.name as team, mp.kills, mp.damage, m.note
      from match_players mp join matches m on m.id = mp.match_id left join teams t on t.id = m.team_id
      where mp.user_id = ${u.id} order by m.played_at desc limit 40`,
    sql<{ pos: number | null }[]>`
      with s as (select mp.user_id, sum(mp.points + mp.kills)::int as score from match_players mp join matches m on m.id = mp.match_id and m.status = 'approved' group by mp.user_id)
      select (select count(*)::int + 1 from s where score > me.score) as pos from s me where me.user_id = ${u.id}`.then((r) => r[0]?.pos ?? null),
  ]);

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Verified stats only" title="My performance" desc="Numbers here come only from match results a leader or manager has verified. Pending submissions are not counted." />
      {stats ? (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Matches" value={num(stats.matches)} />
            <Stat label="Kills" value={num(stats.kills)} tone="fire" />
            <Stat label="K/D" value={stats.kd.toFixed(2)} />
            <Stat label="Booyahs" value={num(stats.wins)} sub={`${stats.win_rate}% win rate`} />
            <Stat label="Avg kills" value={stats.avg_kills.toFixed(2)} />
            <Stat label="Damage" value={num(stats.damage)} />
            <Stat label="Headshots" value={num(stats.headshots)} />
            <Stat label="Guild rank" value={rank ? `#${rank}` : "—"} sub={`Best: ${stats.best_kills} kills`} />
          </div>
          {month ? (
            <Panel title="Last 30 days">
              <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                <div><div className="text-muted">Matches</div><div className="font-display text-2xl font-bold">{month.matches}</div></div>
                <div><div className="text-muted">Kills</div><div className="font-display text-2xl font-bold">{month.kills}</div></div>
                <div><div className="text-muted">K/D</div><div className="font-display text-2xl font-bold">{month.kd.toFixed(2)}</div></div>
                <div><div className="text-muted">Booyahs</div><div className="font-display text-2xl font-bold">{month.wins}</div></div>
              </div>
            </Panel>
          ) : null}
        </>
      ) : (
        <EmptyNote>No verified matches yet. Submit a result below or ask your team manager to add your squad&apos;s match.</EmptyNote>
      )}

      <Panel title="Submit a match result" desc="Upload the result screenshot. A leader verifies it before it appears in your stats and the leaderboard.">
        <ActionForm action={submitPerformance} submit="Submit for verification" resetOnSuccess>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Title"><input name="title" placeholder="Ranked BR — Bermuda" maxLength={80} className="input" /></Field>
            <Field label="Mode">
              <select name="mode" className="select">
                {["Battle Royale", "Clash Squad", "Lone Wolf", "Custom Room", "Tournament"].map((m) => <option key={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Played at (IST)"><DateTimeInput name="played_at" placeholder="Now" /></Field>
            <Field label="Placement"><input name="placement" type="number" min={1} max={60} className="input" /></Field>
            <Field label="Kills"><input name="kills" type="number" min={0} max={60} required className="input" /></Field>
            <Field label="Damage"><input name="damage" type="number" min={0} className="input" /></Field>
            <Field label="Headshots"><input name="headshots" type="number" min={0} className="input" /></Field>
            <Field label="Assists"><input name="assists" type="number" min={0} className="input" /></Field>
            <Field label="Survival (minutes)"><input name="survival_min" type="number" min={0} max={60} className="input" /></Field>
          </div>
          <Field label="Result screenshot (required)">
            <input name="screenshot" type="file" accept="image/*" required className="text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-ember file:px-3 file:py-1.5 file:font-semibold file:text-black" />
          </Field>
          <Field label="Note"><input name="note" maxLength={300} className="input" /></Field>
        </ActionForm>
      </Panel>

      <Panel title="Match history">
        {matches.length ? (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th>Match</th><th>Team</th><th>Played</th><th>#</th><th>Kills</th><th>Damage</th><th>Status</th></tr>
              </thead>
              <tbody>
                {matches.map((m) => (
                  <tr key={m.id}>
                    <td>{m.title || m.mode}<div className="text-xs text-muted">{m.mode}</div></td>
                    <td>{m.team ?? "Personal"}</td>
                    <td className="text-xs">{fmtDateTime(m.played_at)}</td>
                    <td>{m.won ? "🏆" : m.placement ?? "—"}</td>
                    <td className="font-mono">{m.kills}</td>
                    <td className="font-mono">{m.damage}</td>
                    <td><StatusChip status={m.status} />{m.status === "rejected" && m.note ? <div className="mt-1 text-xs text-muted">{m.note}</div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyNote>No matches yet.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
