import Link from "next/link";
import { can, requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashBreadcrumbs, DashHeader, EmptyNote, Panel, TableWrap } from "@/components/dash/ui";
import { fmtDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function PendingActionsPage() {
  const { user: u } = await requireUser("/dashboard/actions");
  const [counts, logs] = await Promise.all([
    sql<{
      apps: number;
      posts: number;
      reports: number;
      claims: number;
      inbox: number;
      matches: number;
      roster: number;
      modq: number;
    }[]>`
      select
        (select count(*)::int from applications where status in ('submitted','pending','info_requested')) as apps,
        (select count(*)::int from posts where status = 'pending') as posts,
        (select count(*)::int from reports where status = 'open') as reports,
        (select count(*)::int from reward_claims where status = 'pending') as claims,
        (select count(*)::int from contact_messages where status = 'new') as inbox,
        (select count(*)::int from matches where status = 'pending') as matches,
        (select count(*)::int from roster_requests where status = 'pending') as roster,
        (select count(*)::int from ytbot_mod_queue where status = 'pending') as modq`.then((r) => r[0]),
    can(u, "security.view") || can(u, "users.manage")
      ? sql<{ id: number; action: string; actor_name: string | null; target: string | null; created_at: Date }[]>`
          select a.id, a.action, us.display_name as actor_name, a.target, a.created_at
          from audit_log a left join users us on us.id = a.actor_id
          order by a.created_at desc limit 30`
      : Promise.resolve([]),
  ]);

  const items = [
    can(u, "guild.manage") || can(u, "guild.members") ? { label: "Guild applications pending review", n: counts.apps, href: "/dashboard/manage/applications" } : null,
    can(u, "stats.update") ? { label: "Match results awaiting verification", n: counts.matches, href: "/dashboard/manage/matches" } : null,
    can(u, "teams.manage") ? { label: "Roster requests", n: counts.roster, href: "/dashboard/manage/teams" } : null,
    can(u, "community.moderate") ? { label: "Community posts awaiting approval", n: counts.posts, href: "/dashboard/admin/community" } : null,
    can(u, "community.moderate") ? { label: "Open user reports", n: counts.reports, href: "/dashboard/admin/community?tab=reports" } : null,
    can(u, "ytbot.moderate") ? { label: "PG MANAGER live chat moderation queue", n: counts.modq, href: "/dashboard/admin/ytbot/moderation" } : null,
    can(u, "rewards.manage") ? { label: "Reward claims awaiting approval", n: counts.claims, href: "/dashboard/admin/rewards" } : null,
    can(u, "submissions.review") ? { label: "New support inbox messages", n: counts.inbox, href: "/dashboard/admin/inbox" } : null,
  ].filter((x): x is { label: string; n: number; href: string } => !!x);

  return (
    <div className="space-y-6">
      <DashBreadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Activity & Pending Actions" }]} />
      <DashHeader eyebrow="Workspace" title="Activity Center & Pending Actions" desc="Live operational items requiring moderation, approval or review." />

      <Panel title="Pending Action Queues">
        {items.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <Link
                key={item.href + item.label}
                href={item.href}
                className="flex items-center justify-between rounded-xl border border-line bg-void/40 px-4 py-3.5 transition hover:border-ember/60"
              >
                <span className="text-sm font-medium">{item.label}</span>
                <span className={item.n > 0 ? "chip chip-fire" : "chip"}>{item.n}</span>
              </Link>
            ))}
          </div>
        ) : (
          <EmptyNote>No moderation or review queues assigned to your role.</EmptyNote>
        )}
      </Panel>

      {logs.length ? (
        <Panel title="Recent platform activity">
          <TableWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Target</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="font-mono text-xs">{l.action}</td>
                    <td className="text-xs">{l.actor_name ?? "System"}</td>
                    <td className="font-mono text-xs text-muted">{l.target ?? "—"}</td>
                    <td className="text-xs text-dim">{fmtDateTime(l.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      ) : null}
    </div>
  );
}
