import { ActionForm, Field, Toggle } from "@/components/dash/form";
import { saveTeam } from "@/app/actions/guild";

type Team = { id: string; name: string; team_type: string; description: string; manager_id: string | null; captain_id: string | null; visibility: string; active: boolean; achievements: string[] };

export function TeamForm({ team, types, people }: { team?: Team; types: string[]; people: { id: string; ign: string }[] }) {
  return (
    <ActionForm action={saveTeam} submit={team ? "Save team" : "Create team"} resetOnSuccess={!team}>
      {team ? <input type="hidden" name="id" value={team.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Team name"><input name="name" required defaultValue={team?.name} maxLength={60} className="input" /></Field>
        <Field label="Type">
          <select name="team_type" defaultValue={team?.team_type} className="select">
            {types.map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Logo"><input type="file" name="logo" accept="image/*" className="text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-ember file:px-3 file:py-1.5 file:font-semibold file:text-black" /></Field>
        <Field label="Team manager">
          <select name="manager_id" defaultValue={team?.manager_id ?? ""} className="select">
            <option value="">None</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.ign}</option>)}
          </select>
        </Field>
        <Field label="Captain / squad leader">
          <select name="captain_id" defaultValue={team?.captain_id ?? ""} className="select">
            <option value="">None</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.ign}</option>)}
          </select>
        </Field>
        <Field label="Visibility">
          <select name="visibility" defaultValue={team?.visibility ?? "public"} className="select">
            <option value="public">Public (shown on Teams page)</option>
            <option value="private">Private (guild only)</option>
          </select>
        </Field>
      </div>
      <Field label="Description"><textarea name="description" defaultValue={team?.description} maxLength={600} className="textarea min-h-20" /></Field>
      <Field label="Achievements" hint="One per line. Only real, verified achievements."><textarea name="achievements" defaultValue={team?.achievements.join("\n")} className="textarea min-h-20" /></Field>
      <Toggle name="active" label="Active" defaultChecked={team ? team.active : true} />
    </ActionForm>
  );
}
