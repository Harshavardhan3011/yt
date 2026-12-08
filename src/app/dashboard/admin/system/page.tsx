import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { analyticsConnectionStatus } from "@/lib/ytanalytics-oauth";
import { DashBreadcrumbs, DashHeader, Panel, Stat, StatusChip, TableWrap } from "@/components/dash/ui";
import { compact, fmtDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SystemControlsPage() {
  const { user: u } = await requireUser("/dashboard/admin/system");
  if (!u.roles.includes("owner")) {
    redirect("/dashboard?denied=1");
  }

  const [migrations, healthRows, ytConn, dbStats] = await Promise.all([
    sql<{ name: string; applied_at: Date }[]>`select name, applied_at from _migrations order by name desc`,
    sql<{ key: string; value: Record<string, unknown>; updated_at: Date }[]>`
      select key, value, updated_at from settings where key like 'health:%' order by updated_at desc`,
    analyticsConnectionStatus().catch(() => null),
    sql<{ users: number; eligible_fans: number; videos: number; revenue_rows: number; sessions_active: number }[]>`
      select
        (select count(*)::int from users) as users,
        (select count(*)::int from users f where f.fan_active = true and exists (select 1 from user_roles ur where ur.user_id = f.id and ur.role_key = 'fan') and not exists (select 1 from user_roles sa where sa.user_id = f.id and sa.role_key in ('owner','super_admin','admin'))) as eligible_fans,
        (select count(*)::int from yt_videos) as videos,
        (select count(*)::int from revenue_entries) as revenue_rows,
        (select count(*)::int from sessions where expires_at > now() and revoked_at is null) as sessions_active`.then((r) => r[0]),
  ]);

  const checks = [
    { name: "Postgres DATABASE_URL", ok: !!(process.env.DIRECT_URL || process.env.DATABASE_URL) },
    { name: "Session AUTH_SECRET", ok: !!process.env.AUTH_SECRET },
    { name: "Google OAuth Client", ok: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) },
    { name: "Creator Analytics OAuth", ok: !!ytConn?.tokenValid },
    { name: "Monetary Scope (yt-analytics-monetary.readonly)", ok: !!ytConn?.hasMonetaryScope },
    { name: "Bot API Secret (BOT_API_SECRET)", ok: !!process.env.BOT_API_SECRET },
    { name: "YouTube Bot Channel ID", ok: !!process.env.YOUTUBE_CHAT_BOT_CHANNEL_ID },
    { name: "Resend Email Key", ok: !!process.env.RESEND_API_KEY },
  ];

  return (
    <div className="space-y-6">
      <DashBreadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "System Controls" }]} />
      <DashHeader
        eyebrow="Owner exclusive"
        title="System Controls & Infrastructure"
        desc="Strictly reserved for the designated Owner account. Inspect database migrations, background job beacons and integration readiness."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Total Users" value={compact(dbStats.users)} />
        <Stat label="Eligible Fans" value={compact(dbStats.eligible_fans)} tone="fire" />
        <Stat label="Active Sessions" value={compact(dbStats.sessions_active)} />
        <Stat label="Synced Videos" value={compact(dbStats.videos)} />
        <Stat label="Migrations Applied" value={migrations.length} tone="ok" />
      </div>

      <Panel title="Environment & Credential Readiness" desc="Boolean health checks only — secret values are never rendered.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {checks.map((c) => (
            <div key={c.name} className="flex items-center justify-between rounded-xl border border-line bg-void/40 px-4 py-3 text-sm">
              <span>{c.name}</span>
              <StatusChip status={c.ok ? "active" : "failed"} />
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Service & Background Job Health Beacons">
          <TableWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Beacon</th>
                  <th>Status</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {healthRows.map((h) => (
                  <tr key={h.key}>
                    <td className="font-mono text-xs">{h.key.replace(/^health:/, "")}</td>
                    <td className="text-xs">
                      <span className={h.value?.ok === false ? "chip chip-bad" : "chip chip-ok"}>
                        {h.value?.ok === false ? "error" : "healthy"}
                      </span>
                      {h.value?.error ? <span className="ml-2 text-bad">{String(h.value.error).slice(0, 80)}</span> : null}
                    </td>
                    <td className="text-xs text-dim">{fmtDateTime(h.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>

        <Panel title="Database Migrations History (_migrations)">
          <TableWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Migration file</th>
                  <th>Applied at</th>
                </tr>
              </thead>
              <tbody>
                {migrations.map((m) => (
                  <tr key={m.name}>
                    <td className="font-mono text-xs">{m.name}</td>
                    <td className="text-xs text-muted">{fmtDateTime(m.applied_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      </div>
    </div>
  );
}
