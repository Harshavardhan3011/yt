import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { ALL_PERMISSIONS } from "@/lib/cms";
import { DashHeader, Panel } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { deleteRole, saveRole } from "@/app/actions/admin";

export default async function RolesAdmin() {
  const s = await requirePerm("roles.manage", "/dashboard/admin/roles");
  const me = s.user;
  const isOwner = me.roles.includes("owner");
  const roles = await sql<{ key: string; name: string; rank: number; permissions: string[]; requires_2fa: boolean; is_system: boolean; members: number }[]>`
    select r.*, (select count(*)::int from user_roles ur where ur.role_key = r.key) as members from roles r order by rank desc`;
  const groups = [...new Set(ALL_PERMISSIONS.map((p) => p.group))];

  const PermBoxes = ({ selected }: { selected: string[] }) => (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {groups.map((g) => (
        <div key={g}>
          <div className="mb-2 font-mono text-[0.65rem] text-dim">{g}</div>
          <div className="space-y-1.5">
            {ALL_PERMISSIONS.filter((p) => p.group === g).map((p) => (
              <label key={p.key} className="flex items-start gap-2 text-sm" title={p.key}>
                <input type="checkbox" name="permissions" value={p.key} defaultChecked={selected.includes(p.key)} className="check mt-0.5" disabled={!isOwner && !me.permissions.includes(p.key)} />
                {p.label}
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Access control" title="Roles & permissions" desc="Customise what each role can do. You can only edit roles below your own rank and grant permissions you hold." />
      {roles.map((r) => {
        const locked = r.key === "owner" || (!isOwner && r.rank >= me.rank);
        return (
          <Panel key={r.key} title={`${r.name}`} desc={`key: ${r.key} · rank ${r.rank} · ${r.members} user(s)${r.is_system ? " · system role" : ""}`} actions={r.requires_2fa ? <span className="chip chip-ok">2FA required</span> : null}>
            {r.key === "owner" ? (
              <p className="text-sm text-muted">The owner has every permission and can&apos;t be modified.</p>
            ) : locked ? (
              <div className="flex flex-wrap gap-1">{r.permissions.map((p) => <span key={p} className="chip">{p}</span>)}</div>
            ) : (
              <ActionForm action={saveRole} submit="Save role" submitClass="btn btn-ghost btn-sm">
                <input type="hidden" name="key" value={r.key} />
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Display name"><input name="name" defaultValue={r.name} className="input" /></Field>
                  <Field label="Rank" hint={r.is_system ? "System role rank is fixed." : "Higher ranks can manage lower ones."}><input name="rank" type="number" defaultValue={r.rank} disabled={r.is_system} min={1} max={99} className="input" /></Field>
                  <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" name="requires_2fa" defaultChecked={r.requires_2fa} className="check" /> Require 2FA</label>
                </div>
                <PermBoxes selected={r.permissions} />
                {!r.is_system ? (
                  <div><ActionButton action={deleteRole} fields={{ key: r.key }} className="btn btn-ghost btn-sm text-bad" confirm="Delete this role? Users lose its permissions.">Delete role</ActionButton></div>
                ) : null}
              </ActionForm>
            )}
          </Panel>
        );
      })}
      <Panel title="Create a custom role" desc="e.g. Content Editor, Clip Moderator, Event Host.">
        <ActionForm action={saveRole} submit="Create role" resetOnSuccess>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Key" hint="lowercase_with_underscores"><input name="key" required pattern="[a-z][a-z0-9_]{2,30}" className="input" /></Field>
            <Field label="Display name"><input name="name" required className="input" /></Field>
            <Field label="Rank (1–99)"><input name="rank" type="number" min={1} max={Math.min(99, me.rank - 1)} defaultValue={30} className="input" /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="requires_2fa" className="check" /> Require 2FA</label>
          <PermBoxes selected={[]} />
        </ActionForm>
      </Panel>
    </div>
  );
}
