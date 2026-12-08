import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { GUILD_ROLE_KEYS, playerStats, teamStats } from "@/lib/data";
import { DashBreadcrumbs, DashHeader, EmptyNote, Panel, Stat, TableWrap } from "@/components/dash/ui";
import { compact, num } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function GuildReportsPage() {
  await requirePerm(["guild.manage", "guild.members", "teams.manage", "stats.update"], "/dashboard/manage/reports");

  const [players, teams, queues] = await Promise.all([
    playerStats({ limit: 25 }),
    teamStats(),
    sql<{ members: number; apps_pending: number; matches_pending: number; approved_matches: number; roster_pending: number }[]>`
      select
        (select count(distinct ur.user_id)::int from user_roles ur join users u on u.id = ur.user_id
         where ur.role_key = any(${[...GUILD_ROLE_KEYS]}) and u.status = 'active') as members,
        (select count(*)::int from applications where status in ('submitted','pending','trial','info_requested')) as apps_pending,
        (select count(*)::int from matches where status = 'pending') as matches_pending,
        (select count(*)::int from matches where status = 'approved') as approved_matches,
        (select count(*)::int from roster_requests where status = 'pending') as roster_pending`.then((r) => r[0]),
  ]);

  return (
    <div className="space-y-6">
      <DashBreadcrumbs
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Guild Overview", href: "/dashboard/guild" },
          { label: "Guild Reports" },
        ]}
      />
      <DashHeader
        eyebrow="Guild leadership"
        title="Guild Esports & Roster Reports"
        desc="Verified competitive player performance, squad standings and recruitment pipeline metrics."
      >
        <Link href="/dashboard/manage/matches" className="btn btn-fire btn-sm">Review Matches ({queues.matches_pending})</Link>
        <Link href="/dashboard/manage/applications" className="btn btn-ghost btn-sm">Applications ({queues.apps_pending})</Link>
      </DashHeader>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Active Guild Roster" value={compact(queues.members)} tone="fire" />
        <Stat label="Verified Matches" value={num(queues.approved_matches)} tone="ok" />
        <Stat label="Matches Pending Verification" value={queues.matches_pending} tone={queues.matches_pending ? "warn" : undefined} />
        <Stat label="Open Applications / Roster Req." value={`${queues.apps_pending} / ${queues.roster_pending}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Squad & team standings">
          {teams.length ? (
            <TableWrap>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Team</th>
                    <th>Type</th>
                    <th>Matches</th>
                    <th>Wins</th>
                    <th>Win %</th>
                    <th>Points</th>
                  </tr>
                </thead>
                <tbody>
                  {teams.map((t) => (
                    <tr key={t.id}>
                      <td className="font-semibold">{t.name}</td>
                      <td className="text-xs text-muted">{t.team_type}</td>
                      <td className="font-mono">{t.matches}</td>
                      <td className="font-mono">{t.wins}</td>
                      <td className="font-mono">{t.win_rate}%</td>
                      <td className="font-mono font-bold text-ember-2">{compact(t.points)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <EmptyNote>No teams configured yet.</EmptyNote>
          )}
        </Panel>

        <Panel title="Top guild player performance">
          {players.length ? (
            <TableWrap>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Matches</th>
                    <th>Kills</th>
                    <th>K/D</th>
                    <th>Booyahs</th>
                  </tr>
                </thead>
                <tbody>
                  {players.map((p) => (
                    <tr key={p.user_id}>
                      <td className="font-semibold">{p.ign}</td>
                      <td className="font-mono">{p.matches}</td>
                      <td className="font-mono text-ember-2">{num(p.kills)}</td>
                      <td className="font-mono">{p.kd.toFixed(2)}</td>
                      <td className="font-mono">{num(p.wins)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <EmptyNote>No approved match stats recorded yet.</EmptyNote>
          )}
        </Panel>
      </div>
    </div>
  );
}
