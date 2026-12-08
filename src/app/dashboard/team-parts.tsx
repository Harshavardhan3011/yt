import { sql } from "@/lib/db";
import { playerStats, teamStats } from "@/lib/data";
import { Panel, Stat, StatusChip, EmptyNote } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { submitTeamMatch } from "@/app/actions/guild";
import { fmtDateTime, num } from "@/lib/utils";
import { DateTimeInput } from "@/components/date-time-input";

type RosterRow = { user_id: string; ign: string };

export function TeamMatchForm({ teamId, roster, verified }: { teamId: string; roster: RosterRow[]; verified: boolean }) {
  return (
    <Panel title="Record a match result" desc={verified ? "You can verify stats — this result counts immediately." : "A guild leader verifies the result before it counts. Attach the result screenshot."}>
      {roster.length ? (
        <ActionForm action={submitTeamMatch} submit={verified ? "Save verified result" : "Submit for verification"} resetOnSuccess>
          <input type="hidden" name="team_id" value={teamId} />
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <Field label="Title" className="sm:col-span-2"><input name="title" placeholder="Scrim — Bermuda #3" className="input" /></Field>
            <Field label="Mode">
              <select name="mode" className="select">
                {["Battle Royale", "Clash Squad", "Custom Room", "Scrim", "Tournament"].map((m) => <option key={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Played (IST)"><DateTimeInput name="played_at" placeholder="Now" /></Field>
            <Field label="Placement"><input name="placement" type="number" min={1} max={60} className="input" /></Field>
            <Field label="Team points"><input name="points" type="number" min={0} className="input" /></Field>
          </div>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th>Played</th><th>Player</th><th>Kills</th><th>Damage</th><th>HS</th><th>Assists</th><th>Surv. min</th><th>Pts</th><th>Alive</th></tr>
              </thead>
              <tbody>
                {roster.map((p) => (
                  <tr key={p.user_id}>
                    <td>
                      <input type="hidden" name="player" value={p.user_id} />
                      <input type="checkbox" name={`played_${p.user_id}`} defaultChecked className="check" />
                    </td>
                    <td className="whitespace-nowrap">{p.ign}</td>
                    {["kills", "damage", "headshots", "assists", "survival", "pts"].map((k) => (
                      <td key={k}><input name={`${k}_${p.user_id}`} type="number" min={0} className="input min-h-9 w-20 px-2 py-1 text-sm" /></td>
                    ))}
                    <td><input type="checkbox" name={`alive_${p.user_id}`} className="check" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={verified ? "Screenshot (optional)" : "Result screenshot (required)"}>
              <input name="screenshot" type="file" accept="image/*" required={!verified} className="text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-ember file:px-3 file:py-1.5 file:font-semibold file:text-black" />
            </Field>
            <Field label="Note"><input name="note" maxLength={300} className="input" /></Field>
          </div>
        </ActionForm>
      ) : (
        <EmptyNote>Add players to the roster first.</EmptyNote>
      )}
    </Panel>
  );
}

export async function TeamAnalytics({ teamId, rosterIds }: { teamId: string; rosterIds: string[] }) {
  const [[t], players, matches] = await Promise.all([
    teamStats({ teamIds: [teamId] }),
    rosterIds.length ? playerStats({ userIds: rosterIds }) : Promise.resolve([]),
    sql<{ id: string; title: string; mode: string; played_at: Date; placement: number | null; won: boolean; points: number; status: string; kills: number }[]>`
      select m.id, m.title, m.mode, m.played_at, m.placement, m.won, m.points, m.status,
             (select coalesce(sum(kills),0)::int from match_players where match_id = m.id) as kills
      from matches m where m.team_id = ${teamId} order by m.played_at desc limit 25`,
  ]);
  return (
    <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        <Stat label="Matches" value={num(t?.matches ?? 0)} />
        <Stat label="Booyahs" value={num(t?.wins ?? 0)} tone="fire" sub={`${t?.win_rate ?? 0}% win rate`} />
        <Stat label="Kills" value={num(t?.kills ?? 0)} />
        <Stat label="Avg kills" value={(t?.avg_kills ?? 0).toFixed(2)} />
        <Stat label="Points" value={num(t?.points ?? 0)} />
      </div>
      <Panel title="Player analytics" desc="Verified matches only.">
        {players.length ? (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Player</th><th>M</th><th>Kills</th><th>K/D</th><th>Avg</th><th>Wins</th><th>Damage</th><th>HS</th></tr></thead>
              <tbody>
                {players.map((p) => (
                  <tr key={p.user_id}>
                    <td>{p.ign}</td><td>{p.matches}</td><td className="font-mono">{p.kills}</td><td className="font-mono">{p.kd.toFixed(2)}</td>
                    <td className="font-mono">{p.avg_kills.toFixed(2)}</td><td>{p.wins}</td><td className="font-mono">{num(p.damage)}</td><td>{p.headshots}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyNote>No verified matches yet.</EmptyNote>
        )}
      </Panel>
      <Panel title="Recent matches">
        {matches.length ? (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Match</th><th>Played</th><th>#</th><th>Kills</th><th>Pts</th><th>Status</th></tr></thead>
              <tbody>
                {matches.map((m) => (
                  <tr key={m.id}>
                    <td>{m.title || m.mode}</td><td className="text-xs">{fmtDateTime(m.played_at)}</td><td>{m.won ? "🏆" : m.placement ?? "—"}</td>
                    <td className="font-mono">{m.kills}</td><td className="font-mono">{m.points}</td><td><StatusChip status={m.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyNote>No matches recorded.</EmptyNote>
        )}
      </Panel>
    </>
  );
}
