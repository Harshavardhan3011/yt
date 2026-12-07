import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { GUILD_ROLE_KEYS, teamStats } from "@/lib/data";
import { DashHeader, Panel, EmptyNote } from "@/components/dash/ui";
import { ActionButton } from "@/components/dash/form";
import { reviewRosterRequest } from "@/app/actions/guild";
import { TeamForm } from "./team-form";
import { fmtDateTime } from "@/lib/utils";

const ACTIONS: Record<string, string> = { add: "Add", remove: "Remove", move_sub: "Move to subs", move_main: "Move to main" };

export default async function ManageTeamsPage() {
  await requirePerm("teams.manage", "/dashboard/manage/teams");
  const [teams, types, people, requests] = await Promise.all([
    teamStats(),
    getSetting("team_types"),
    sql<{ id: string; ign: string }[]>`
      select u.id, coalesce(p.ign, u.display_name) as ign from users u left join player_profiles p on p.user_id = u.id
      where u.status = 'active' and exists(select 1 from user_roles ur where ur.user_id = u.id and ur.role_key = any(${GUILD_ROLE_KEYS})) order by 2`,
    sql<{ id: string; action: string; team: string; ign: string; by: string | null; payload: { note?: string }; created_at: Date }[]>`
      select r.id, r.action, t.name as team, coalesce(p.ign, u.display_name) as ign, b.display_name as by, r.payload, r.created_at
      from roster_requests r join teams t on t.id = r.team_id join users u on u.id = r.user_id
      left join player_profiles p on p.user_id = u.id left join users b on b.id = r.requested_by
      where r.status = 'pending' order by r.created_at`,
  ]);
  const name = (id: string | null) => people.find((p) => p.id === id)?.ign ?? "—";

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Guild leadership" title="Squads & teams" desc="Create squads, tournament rosters and scrim teams. Assign managers, captains, main and substitute players." />

      {requests.length ? (
        <Panel title={`Roster requests (${requests.length})`}>
          <ul className="space-y-2">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-void/40 p-3 text-sm">
                <span className="flex-1">
                  <b>{r.team}</b>: {ACTIONS[r.action]} <b>{r.ign}</b> — requested by {r.by ?? "?"} <span className="text-xs text-dim">{fmtDateTime(r.created_at)}</span>
                  {r.payload?.note ? <span className="block text-xs text-muted">“{r.payload.note}”</span> : null}
                </span>
                <ActionButton action={reviewRosterRequest} fields={{ id: r.id, decision: "approved" }} className="btn btn-fire btn-sm">Approve</ActionButton>
                <ActionButton action={reviewRosterRequest} fields={{ id: r.id, decision: "rejected" }}>Reject</ActionButton>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel title="Teams">
        {teams.length ? (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Team</th><th>Type</th><th>Manager</th><th>Captain</th><th>Players</th><th>Matches</th><th>Status</th><th /></tr></thead>
              <tbody>
                {teams.map((t) => (
                  <tr key={t.id}>
                    <td className="font-semibold">{t.name}</td>
                    <td className="text-xs">{t.team_type}</td>
                    <td>{name(t.manager_id)}</td>
                    <td>{name(t.captain_id)}</td>
                    <td>{t.members}</td>
                    <td>{t.matches}</td>
                    <td>{t.active ? <span className="chip chip-ok">active</span> : <span className="chip">inactive</span>} {t.visibility === "private" ? <span className="chip">private</span> : null}</td>
                    <td><Link href={`/dashboard/manage/teams/${t.id}`} className="btn btn-ghost btn-sm">Manage</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyNote>No teams yet — create the first squad below.</EmptyNote>
        )}
      </Panel>

      <Panel title="Create a team">
        <TeamForm types={types} people={people} />
      </Panel>
    </div>
  );
}
