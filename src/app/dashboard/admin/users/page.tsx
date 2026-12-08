import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, StatusChip, Avatar } from "@/components/dash/ui";
import { ActionForm } from "@/components/dash/form";
import { adminUserAction, setUserRoles } from "@/app/actions/admin";
import { compact, fmtDate, timeAgo } from "@/lib/utils";

export default async function UsersAdmin({ searchParams }: { searchParams: Promise<{ q?: string; role?: string; page?: string }> }) {
  const sp = await searchParams;
  const s = await requirePerm("users.manage", "/dashboard/admin/users");
  const me = s.user;
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const q = (sp.q ?? "").trim();
  const [roles, users, total] = await Promise.all([
    sql<{ key: string; name: string; rank: number }[]>`select key, name, rank from roles order by rank desc`,
    sql<{ id: string; display_name: string; email: string | null; username: string | null; ff_uid: string | null; avatar_url: string | null; status: string; xp: number; totp_enabled: boolean; created_at: Date; roles: string[]; rank: number; last_seen: Date | null; discord_username: string | null }[]>`
      select u.id, u.display_name, u.email, u.username, u.ff_uid, u.avatar_url, u.status, u.xp, u.totp_enabled, u.created_at, u.discord_username,
             coalesce(array_agg(ur.role_key) filter (where ur.role_key is not null), '{}') as roles,
             coalesce(max(r.rank), 0)::int as rank,
             (select max(last_seen_at) from sessions s where s.user_id = u.id) as last_seen
      from users u left join user_roles ur on ur.user_id = u.id left join roles r on r.key = ur.role_key
      where true
        ${q ? sql`and (u.display_name ilike ${"%" + q + "%"} or u.email ilike ${"%" + q + "%"} or u.username ilike ${"%" + q + "%"} or u.ff_uid like ${"%" + q + "%"} or u.discord_username ilike ${"%" + q + "%"})` : sql``}
        ${sp.role ? sql`and exists(select 1 from user_roles x where x.user_id = u.id and x.role_key = ${sp.role})` : sql``}
      group by u.id order by rank desc, u.created_at desc limit 30 offset ${(page - 1) * 30}`,
    sql<{ n: number }[]>`select count(*)::int as n from users`.then((r) => r[0].n),
  ]);
  const isOwner = me.roles.includes("owner");
  const grantable = roles.filter((r) => (isOwner ? r.key !== "owner" : r.rank < me.rank));

  return (
    <div className="space-y-6">
      <DashHeader eyebrow={`${compact(total)} accounts`} title="Users & roles" desc="Users can't assign roles to themselves, and no one below the owner can modify the owner or anyone ranked at or above them." />
      <Panel
        actions={
          <form className="flex flex-wrap gap-2">
            <input name="q" defaultValue={q} placeholder="Name, email, username, UID, Discord" className="input min-h-9 w-64 py-1.5 text-sm" />
            <select name="role" defaultValue={sp.role ?? ""} className="select min-h-9 w-40 py-1.5 text-sm">
              <option value="">All roles</option>
              {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
            </select>
            <button className="btn btn-ghost btn-sm">Search</button>
          </form>
        }
      >
        {users.length ? (
          <div className="space-y-2">
            {users.map((u) => {
              const locked = u.id === me.id || u.roles.includes("owner") || (!isOwner && u.rank >= me.rank);
              return (
                <details key={u.id} className="rounded-xl border border-line bg-void/30">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-3">
                    <Avatar src={u.avatar_url} name={u.display_name} />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{u.display_name}</div>
                      <div className="truncate text-xs text-muted">
                        {[u.email, u.username && `@${u.username}`, u.ff_uid && `UID ${u.ff_uid}`, u.discord_username && `Discord ${u.discord_username}`].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </div>
                     <div className="flex flex-wrap gap-1">
                      {u.roles.map((r) => (
                        <span key={r} className={r === "owner" ? "chip chip-fire" : ["super_admin", "admin"].includes(r) ? "chip chip-warn" : "chip"}>
                          {roles.find((x) => x.key === r)?.name ?? r}
                        </span>
                      ))}
                    </div>
                    {u.totp_enabled ? <span className="chip chip-ok">2FA</span> : null}
                    <StatusChip status={u.status} />
                  </summary>
                  <div className="grid gap-6 border-t border-line p-4 lg:grid-cols-[1fr_260px]">
                    {locked ? (
                      <p className="text-sm text-muted">{u.id === me.id ? "This is you — manage your account from Security." : "Protected account: you can't modify this user."}</p>
                    ) : (
                      <ActionForm action={setUserRoles} submit="Save roles" submitClass="btn btn-fire btn-sm">
                        <input type="hidden" name="user_id" value={u.id} />
                        <div className="flex flex-wrap gap-2">
                          {grantable.map((r) => (
                            <label key={r.key} className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm has-[:checked]:border-ember has-[:checked]:bg-ember/10">
                              <input type="checkbox" name="roles" value={r.key} defaultChecked={u.roles.includes(r.key)} className="check" /> {r.name}
                            </label>
                          ))}
                        </div>
                      </ActionForm>
                    )}
                    <div className="space-y-2 text-xs text-muted">
                      <div className="flex items-center justify-between gap-2">
                        <span>Joined {fmtDate(u.created_at)} · seen {u.last_seen ? timeAgo(u.last_seen) : "never"}</span>
                        {u.roles.some((r) => ["owner", "super_admin", "admin"].includes(r)) ? (
                          <span className="chip">Admin (Fan XP off)</span>
                        ) : u.roles.includes("fan") ? (
                          <a href={`/dashboard/admin/fans/${u.id}`} className="text-ember-2 hover:underline">
                            {compact(u.xp)} XP →
                          </a>
                        ) : (
                          <span>Guild-only</span>
                        )}
                      </div>
                      {!locked ? (
                        <ActionForm action={adminUserAction} className="gap-2">
                          <input type="hidden" name="user_id" value={u.id} />
                          <div className="flex flex-wrap gap-2">
                            {u.status === "active" ? <button name="op" value="suspend" className="btn btn-ghost btn-sm">Suspend</button> : <button name="op" value="activate" className="btn btn-ghost btn-sm">Activate</button>}
                            {u.status !== "deactivated" ? <button name="op" value="deactivate" className="btn btn-ghost btn-sm">Deactivate</button> : null}
                            <button name="op" value="reset_password" className="btn btn-ghost btn-sm">Temp password</button>
                            {u.totp_enabled ? <button name="op" value="reset_2fa" className="btn btn-ghost btn-sm">Reset 2FA</button> : null}
                            <button name="op" value="signout" className="btn btn-ghost btn-sm">Sign out</button>
                          </div>
                        </ActionForm>
                      ) : null}
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        ) : (
          <EmptyNote>No users found.</EmptyNote>
        )}
        <div className="mt-4 flex justify-between text-sm">
          {page > 1 ? <a href={`?q=${encodeURIComponent(q)}&role=${sp.role ?? ""}&page=${page - 1}`} className="text-ember-2">← Previous</a> : <span />}
          {users.length === 30 ? <a href={`?q=${encodeURIComponent(q)}&role=${sp.role ?? ""}&page=${page + 1}`} className="text-ember-2">Next →</a> : null}
        </div>
      </Panel>
    </div>
  );
}
