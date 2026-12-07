import { notFound } from "next/navigation";
import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { GUILD_ROLE_KEYS, teamRoster } from "@/lib/data";
import { DashHeader, Panel, Avatar, EmptyNote } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { deleteTeam, removeTeamMember, setTeamMember } from "@/app/actions/guild";
import { TeamForm } from "../team-form";
import { TeamAnalytics, TeamMatchForm } from "../../../team-parts";

export default async function ManageTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requirePerm("teams.manage", `/dashboard/manage/teams/${id}`);
  const team = (await sql<{ id: string; name: string; team_type: string; description: string; manager_id: string | null; captain_id: string | null; visibility: string; active: boolean; achievements: string[] }[]>`
    select id, name, team_type, description, manager_id, captain_id, visibility, active, achievements from teams where id = ${id}`)[0];
  if (!team) notFound();
  const [roster, { team_types, recruitment }, people] = await Promise.all([
    teamRoster(id),
    getSettings(["team_types", "recruitment"]),
    sql<{ id: string; ign: string }[]>`
      select u.id, coalesce(p.ign, u.display_name) as ign from users u left join player_profiles p on p.user_id = u.id
      where u.status = 'active' and exists(select 1 from user_roles ur where ur.user_id = u.id and ur.role_key = any(${GUILD_ROLE_KEYS})) order by 2`,
  ]);
  const onTeam = new Set(roster.map((r) => r.user_id));

  return (
    <div className="space-y-6">
      <DashHeader eyebrow={team.team_type} title={team.name}>
        <ActionButton action={deleteTeam} fields={{ id }} className="btn btn-danger btn-sm" confirm="Delete this team and all its match history?">Delete team</ActionButton>
      </DashHeader>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Roster">
          {roster.length ? (
            <ul className="space-y-2">
              {roster.map((m) => (
                <li key={m.user_id} className="rounded-xl border border-line bg-void/40 p-3">
                  <div className="flex items-center gap-3">
                    <Avatar src={m.avatar_url} name={m.ign} size={32} />
                    <div className="flex-1 font-semibold">{m.ign}</div>
                    <ActionButton action={removeTeamMember} fields={{ team_id: id, user_id: m.user_id }} confirm={`Remove ${m.ign} from ${team.name}?`}>Remove</ActionButton>
                  </div>
                  <ActionForm action={setTeamMember} className="mt-3 grid-cols-[1fr_1fr_auto] items-end" submit="Save" submitClass="btn btn-ghost btn-sm">
                    <input type="hidden" name="team_id" value={id} />
                    <input type="hidden" name="user_id" value={m.user_id} />
                    <select name="roster" defaultValue={m.roster} className="select min-h-9 py-1 text-sm">
                      <option value="main">Main roster</option>
                      <option value="sub">Substitute</option>
                    </select>
                    <select name="game_role" defaultValue={m.game_role ?? ""} className="select min-h-9 py-1 text-sm">
                      <option value="">No role</option>
                      {recruitment.roles.map((r) => <option key={r}>{r}</option>)}
                    </select>
                  </ActionForm>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>Empty roster.</EmptyNote>
          )}
        </Panel>
        <Panel title="Add a player">
          <ActionForm action={setTeamMember} submit="Add to roster" resetOnSuccess>
            <input type="hidden" name="team_id" value={id} />
            <Field label="Guildmate">
              <select name="user_id" required className="select">
                <option value="">Choose…</option>
                {people.filter((p) => !onTeam.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.ign}</option>)}
              </select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Roster">
                <select name="roster" className="select"><option value="main">Main roster</option><option value="sub">Substitute</option></select>
              </Field>
              <Field label="In-game role">
                <select name="game_role" className="select">
                  <option value="">None</option>
                  {recruitment.roles.map((r) => <option key={r}>{r}</option>)}
                </select>
              </Field>
            </div>
          </ActionForm>
        </Panel>
      </div>

      <Panel title="Team details">
        <TeamForm team={team} types={team_types} people={people} />
      </Panel>

      <TeamAnalytics teamId={id} rosterIds={roster.map((r) => r.user_id)} />
      <TeamMatchForm teamId={id} roster={roster} verified={can(s.user, "stats.update")} />
    </div>
  );
}
