import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, Stat, EmptyNote } from "@/components/dash/ui";
import { fmtDateTime } from "@/lib/utils";

const GROUPS: Record<string, string> = { auth: "Sign-in & accounts", roles: "Roles", users: "User admin", guild: "Guild", stats: "Stats", content: "Content", settings: "Settings", notifications: "Notifications", moderation: "Moderation", ytbot: "YouTube bot" };

export default async function SecurityLog({ searchParams }: { searchParams: Promise<{ group?: string; q?: string }> }) {
  const sp = await searchParams;
  await requirePerm("security.view", "/dashboard/admin/security");
  const [rows, stats] = await Promise.all([
    sql<{ id: number; action: string; target: string | null; meta: Record<string, unknown>; created_at: Date; actor: string | null }[]>`
      select a.id, a.action, a.target, a.meta, a.created_at, u.display_name as actor from audit_log a left join users u on u.id = a.actor_id
      where true ${sp.group ? sql`and a.action like ${sp.group + ".%"}` : sql``}
        ${sp.q ? sql`and (a.action ilike ${"%" + sp.q + "%"} or u.display_name ilike ${"%" + sp.q + "%"} or a.target ilike ${"%" + sp.q + "%"})` : sql``}
      order by a.id desc limit 200`,
    sql<{ failed24: number; logins24: number; sessions: number; twofa_fail: number; no2fa_staff: number }[]>`
      select (select count(*)::int from audit_log where action = 'auth.login_failed' and created_at > now() - interval '24 hours') as failed24,
             (select count(*)::int from audit_log where action = 'auth.login' and created_at > now() - interval '24 hours') as logins24,
             (select count(*)::int from sessions where expires_at > now() and revoked_at is null) as sessions,
             (select count(*)::int from audit_log where action = 'auth.2fa_failed' and created_at > now() - interval '24 hours') as twofa_fail,
             (select count(distinct u.id)::int from users u join user_roles ur on ur.user_id = u.id join roles r on r.key = ur.role_key where r.requires_2fa and not u.totp_enabled) as no2fa_staff`.then((r) => r[0]),
  ]);
  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Audit trail" title="Security log" desc="Every sign-in, permission change and admin action is recorded. Secrets are never logged." />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        <Stat label="Logins (24h)" value={stats.logins24} />
        <Stat label="Failed logins (24h)" value={stats.failed24} tone={stats.failed24 > 20 ? "bad" : undefined} />
        <Stat label="Failed 2FA (24h)" value={stats.twofa_fail} tone={stats.twofa_fail > 5 ? "warn" : undefined} />
        <Stat label="Active sessions" value={stats.sessions} />
        <Stat label="Staff without 2FA" value={stats.no2fa_staff} tone={stats.no2fa_staff ? "warn" : "ok"} sub="Blocked until set up" />
      </div>
      <Panel
        actions={
          <form className="flex flex-wrap gap-2">
            <select name="group" defaultValue={sp.group ?? ""} className="select min-h-9 w-48 py-1.5 text-sm">
              <option value="">All events</option>
              {Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input name="q" defaultValue={sp.q} placeholder="Search" className="input min-h-9 w-48 py-1.5 text-sm" />
            <button className="btn btn-ghost btn-sm">Filter</button>
          </form>
        }
      >
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>When (IST)</th><th>Who</th><th>Event</th><th>Target</th><th>Details</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-xs">{fmtDateTime(r.created_at)}</td>
                    <td>{r.actor ?? <span className="text-dim">anonymous</span>}</td>
                    <td><span className={r.action.includes("failed") ? "chip chip-bad" : "chip"}>{r.action}</span></td>
                    <td className="max-w-40 truncate font-mono text-xs">{r.target ?? ""}</td>
                    <td className="max-w-72 truncate font-mono text-xs text-muted">{Object.keys(r.meta ?? {}).length ? JSON.stringify(r.meta) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyNote>No events.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
