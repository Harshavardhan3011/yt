import { notFound } from "next/navigation";
import { requireUser, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { GUILD_ROLE_KEYS, teamRoster } from "@/lib/data";
import { DashHeader, Panel, Avatar, StatusChip, EmptyNote } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { requestRosterChange, setTeamRole } from "@/app/actions/guild";
import { TeamAnalytics, TeamMatchForm } from "../../team-parts";
import { fmtDateTime } from "@/lib/utils";

const ACTIONS: Record<string, string> = { add: "Add to roster", remove: "Remove", move_sub: "Move to substitutes", move_main: "Move to main roster" };

export default async function ManagedTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user: u } = await requireUser(`/dashboard/teams/${id}`);
  const team = (await sql<{ id: string; name: string; team_type: string; manager_id: string | null; captain_id: string | null; description: string }[]>`
    select id, name, team_type, manager_id, captain_id, description from teams where id = ${id}`)[0];
  if (!team) notFound();
  if (!(can(u, "teams.manage") || team.manager_id === u.id || team.captain_id === u.id)) notFound();
  const [roster, rec, guildmates, requests] = await Promise.all([
    teamRoster(id),
    getSetting("recruitment"),
    sql<{ id: string; ign: string }[]>`
      select u.id, coalesce(p.ign, u.display_name) as ign from users u left join player_profiles p on p.user_id = u.id
      where u.status = 'active' and exists(select 1 from user_roles ur where ur.user_id = u.id and ur.role_key = any(${GUILD_ROLE_KEYS}))
      order by 2`,
    sql<{ id: string; action: string; ign: string; status: string; created_at: Date }[]>`
      select r.id, r.action, coalesce(p.ign, u.display_name) as ign, r.status, r.created_at
      from roster_requests r join users u on u.id = r.user_id left join player_profiles p on p.user_id = u.id
      where r.team_id = ${id} order by r.created_at desc limit 15`,
  ]);
  const onTeam = new Set(roster.map((r) => r.user_id));

  return (
    <div className="space-y-6">
      <DashHeader eyebrow={team.team_type} title={team.name} desc={team.description || undefined} />
      <TeamAnalytics teamId={id} rosterIds={roster.map((r) => r.user_id)} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Roster & in-game roles">
          {roster.length ? (
            <ul className="space-y-2">
              {roster.map((m) => (
                <li key={m.user_id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-void/40 p-3">
                  <Avatar src={m.avatar_url} name={m.ign} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{m.ign} {m.user_id === team.captain_id ? <span className="chip chip-ok ml-1">Captain</span> : null}</div>
                    <div className="text-xs text-muted">{m.roster === "main" ? "Main roster" : "Substitute"}{m.current_rank ? ` · ${m.current_rank}` : ""}</div>
                  </div>
                  <ActionForm action={setTeamRole} className="flex items-center gap-2" submit="Set" submitClass="btn btn-ghost btn-sm">
                    <input type="hidden" name="team_id" value={id} />
                    <input type="hidden" name="user_id" value={m.user_id} />
                    <select name="game_role" defaultValue={m.game_role ?? ""} className="select min-h-9 w-36 py-1 text-sm">
                      <option value="">No role</option>
                      {rec.roles.map((r) => <option key={r}>{r}</option>)}
                    </select>
                  </ActionForm>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No players yet.</EmptyNote>
          )}
        </Panel>
        <Panel title="Request a roster change" desc="Guild leadership approves additions, removals and substitute swaps.">
          <ActionForm action={requestRosterChange} submit="Send request" resetOnSuccess>
            <input type="hidden" name="team_id" value={id} />
            <Field label="Change">
              <select name="action" className="select">
                {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Player">
              <select name="user_id" className="select" required>
                <option value="">Choose…</option>
                <optgroup label="On this team">{roster.map((r) => <option key={r.user_id} value={r.user_id}>{r.ign}</option>)}</optgroup>
                <optgroup label="Other guildmates">{guildmates.filter((g) => !onTeam.has(g.id)).map((g) => <option key={g.id} value={g.id}>{g.ign}</option>)}</optgroup>
              </select>
            </Field>
            <Field label="Note"><input name="note" maxLength={300} className="input" /></Field>
          </ActionForm>
          {requests.length ? (
            <ul className="mt-5 space-y-2 text-sm">
              {requests.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2">
                  <span>{ACTIONS[r.action]}: <b>{r.ign}</b> <span className="text-xs text-dim">{fmtDateTime(r.created_at)}</span></span>
                  <StatusChip status={r.status} />
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>
      </div>

      <TeamMatchForm teamId={id} roster={roster} verified={can(u, "stats.update")} />
    </div>
  );
}
