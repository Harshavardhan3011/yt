import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getFanLevels, levelFor } from "@/lib/settings";
import { fanLevelDistribution } from "@/lib/data";
import { Avatar, DashBreadcrumbs, DashHeader, EmptyNote, Panel, Stat, StatusChip, TableWrap } from "@/components/dash/ui";
import { AreaChart, BarList } from "@/components/dash/charts";
import { LevelGlyph } from "@/components/dash/fan-level-builder";
import { compact, fmtDate, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

export default async function FansAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; level?: string; sort?: string; page?: string }>;
}) {
  const sp = await searchParams;
  await requirePerm(["xp.manage", "users.manage"], "/dashboard/admin/fans");

  const q = (sp.q ?? "").trim();
  const status = ["active", "suspended", "deactivated"].includes(sp.status ?? "") ? sp.status! : "all";
  const sort = ["xp_desc", "xp_asc", "streak_desc", "newest", "active"].includes(sp.sort ?? "") ? sp.sort! : "xp_desc";
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);

  const levels = await getFanLevels();
  const sortedLevels = [...levels].sort((a, b) => a.min_xp - b.min_xp);
  const selectedLevel = sortedLevels.find((l) => l.id === sp.level);
  const selectedIdx = selectedLevel ? sortedLevels.findIndex((l) => l.id === selectedLevel.id) : -1;
  const levelMin = selectedLevel ? selectedLevel.min_xp : null;
  const levelMax = selectedIdx >= 0 && sortedLevels[selectedIdx + 1] ? sortedLevels[selectedIdx + 1].min_xp : null;

  const eligibleWhere = sql`
    u.fan_active = true
    and exists (select 1 from user_roles f where f.user_id = u.id and f.role_key = 'fan')
    and not exists (
      select 1 from user_roles sa
      join roles r on r.key = sa.role_key
      where sa.user_id = u.id and (sa.role_key in ('owner','super_admin','admin') or r.rank >= 80)
    )`;

  const orderSql =
    sort === "xp_asc"
      ? sql`u.xp asc, u.created_at desc`
      : sort === "streak_desc"
        ? sql`u.login_streak desc, u.xp desc`
        : sort === "newest"
          ? sql`u.created_at desc`
          : sort === "active"
            ? sql`coalesce(u.last_active_at, u.created_at) desc`
            : sql`u.xp desc, u.created_at desc`;

  const [metricsRow, growthRows, dist, totalMatched, fans, recentFans] = await Promise.all([
    sql<{ total: number; active_30d: number; recent_7d: number; suspended: number; avg_xp: number }[]>`
      select
        count(*)::int as total,
        count(*) filter (where u.status = 'active' and coalesce(u.last_active_at, u.last_login_day::timestamptz, u.created_at) >= now() - interval '30 days')::int as active_30d,
        count(*) filter (where u.created_at >= now() - interval '7 days')::int as recent_7d,
        count(*) filter (where u.status = 'suspended')::int as suspended,
        coalesce(round(avg(u.xp))::int, 0) as avg_xp
      from users u
      where ${eligibleWhere}`.then((r) => r[0]),
    sql<{ day: string; value: number }[]>`
      select to_char((u.created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') as day,
             count(*)::int as value
      from users u
      where ${eligibleWhere} and u.created_at >= now() - interval '30 days'
      group by 1
      order by 1 asc`,
    fanLevelDistribution(sortedLevels),
    sql<{ n: number }[]>`
      select count(*)::int as n
      from users u
      where ${eligibleWhere}
        ${status !== "all" ? sql`and u.status = ${status}` : sql``}
        ${q ? sql`and (u.display_name ilike ${"%" + q + "%"} or coalesce(u.username,'') ilike ${"%" + q + "%"} or coalesce(u.ff_uid,'') ilike ${"%" + q + "%"})` : sql``}
        ${levelMin !== null ? sql`and u.xp >= ${levelMin}` : sql``}
        ${levelMax !== null ? sql`and u.xp < ${levelMax}` : sql``}`.then((r) => r[0].n),
    sql<{
      id: string;
      display_name: string;
      username: string | null;
      avatar_url: string | null;
      status: string;
      xp: number;
      login_streak: number;
      last_active_at: Date | null;
      created_at: Date;
      badges_count: number;
      ach_count: number;
      xp_events_count: number;
    }[]>`
      select u.id, u.display_name, u.username, u.avatar_url, u.status, u.xp, u.login_streak,
             u.last_active_at, u.created_at,
             (select count(*)::int from user_badges ub where ub.user_id = u.id) as badges_count,
             (select count(*)::int from user_achievements ua where ua.user_id = u.id) as ach_count,
             (select count(*)::int from xp_events x where x.user_id = u.id) as xp_events_count
      from users u
      where ${eligibleWhere}
        ${status !== "all" ? sql`and u.status = ${status}` : sql``}
        ${q ? sql`and (u.display_name ilike ${"%" + q + "%"} or coalesce(u.username,'') ilike ${"%" + q + "%"} or coalesce(u.ff_uid,'') ilike ${"%" + q + "%"})` : sql``}
        ${levelMin !== null ? sql`and u.xp >= ${levelMin}` : sql``}
        ${levelMax !== null ? sql`and u.xp < ${levelMax}` : sql``}
      order by ${orderSql}
      limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`,
    sql<{ id: string; display_name: string; avatar_url: string | null; created_at: Date; xp: number }[]>`
      select u.id, u.display_name, u.avatar_url, u.created_at, u.xp
      from users u
      where ${eligibleWhere}
      order by u.created_at desc
      limit 6`,
  ]);

  const totalPages = Math.max(1, Math.ceil(totalMatched / PAGE_SIZE));
  const qs = (override: Record<string, string>) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (status !== "all") p.set("status", status);
    if (sp.level) p.set("level", sp.level);
    if (sort !== "xp_desc") p.set("sort", sort);
    for (const [k, v] of Object.entries(override)) {
      if (!v) p.delete(k);
      else p.set(k, v);
    }
    return `/dashboard/admin/fans?${p.toString()}`;
  };

  return (
    <div className="space-y-6">
      <DashBreadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Fan Management" }]} />
      <DashHeader
        eyebrow="Community directory"
        title="Fan Management"
        desc="Registered eligible fans only. Administrative accounts and non-fan guild profiles are automatically excluded from counts, rankings and rewards."
      >
        <Link href="/dashboard/admin/fan-levels" className="btn btn-fire btn-sm">Customize Fan Levels</Link>
        <Link href="/dashboard/admin/xp" className="btn btn-ghost btn-sm">XP Rules & Badges</Link>
      </DashHeader>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Total eligible fans" value={compact(metricsRow.total)} sub={`Avg ${compact(metricsRow.avg_xp)} XP`} tone="fire" />
        <Stat label="Active fans (30d)" value={compact(metricsRow.active_30d)} sub="Visited in last 30 days" tone="ok" />
        <Stat label="Recently joined (7d)" value={compact(metricsRow.recent_7d)} sub="New fan sign-ups" />
        <Stat label="Suspended accounts" value={compact(metricsRow.suspended)} sub="Restricted from fan perks" tone={metricsRow.suspended > 0 ? "bad" : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Fan sign-up growth (30d)" className="lg:col-span-2">
          {growthRows.length ? (
            <AreaChart data={growthRows} label="Daily fan registrations" />
          ) : (
            <EmptyNote>No new fan registrations in the past 30 days.</EmptyNote>
          )}
        </Panel>
        <Panel title="Level distribution" desc={`${dist.total} active eligible fans`}>
          {dist.rows.length ? (
            <BarList items={dist.rows.map((r) => ({ label: r.name, value: r.fans, sub: `${compact(r.xp)}+ XP` }))} />
          ) : (
            <EmptyNote>Configure levels to see distribution.</EmptyNote>
          )}
        </Panel>
      </div>

      <Panel title="Recently joined fans">
        {recentFans.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recentFans.map((rf) => {
              const lv = levelFor(rf.xp, sortedLevels);
              return (
                <Link
                  key={rf.id}
                  href={`/dashboard/admin/fans/${rf.id}`}
                  className="flex items-center gap-3 rounded-xl border border-line bg-void/30 p-3 transition hover:border-ember/50"
                >
                  <Avatar src={rf.avatar_url} name={rf.display_name} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{rf.display_name}</div>
                    <div className="text-xs text-muted">
                      Joined {timeAgo(rf.created_at)} · {lv.current?.name ?? "New Fan"}
                    </div>
                  </div>
                  <span className="font-mono text-xs text-ember-2">{compact(rf.xp)} XP</span>
                </Link>
              );
            })}
          </div>
        ) : (
          <EmptyNote>No fans joined yet.</EmptyNote>
        )}
      </Panel>

      <Panel
        title="Fan directory"
        desc={`${totalMatched} matching eligible fan account(s)`}
        actions={
          <form className="flex flex-wrap gap-2">
            <input name="q" defaultValue={q} placeholder="Display name or @username" className="input min-h-9 w-52 py-1.5 text-sm" />
            <select name="status" defaultValue={status} className="select min-h-9 w-36 py-1.5 text-sm">
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="deactivated">Deactivated</option>
            </select>
            <select name="level" defaultValue={sp.level ?? ""} className="select min-h-9 w-40 py-1.5 text-sm">
              <option value="">All levels</option>
              {sortedLevels.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
            <select name="sort" defaultValue={sort} className="select min-h-9 w-40 py-1.5 text-sm">
              <option value="xp_desc">Highest XP</option>
              <option value="xp_asc">Lowest XP</option>
              <option value="streak_desc">Top streak</option>
              <option value="active">Recently active</option>
              <option value="newest">Newest joined</option>
            </select>
            <button className="btn btn-fire btn-sm">Apply</button>
          </form>
        }
      >
        {fans.length ? (
          <TableWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Fan</th>
                  <th>Level</th>
                  <th>XP</th>
                  <th>Streak</th>
                  <th>Badges / Ach.</th>
                  <th>Activity</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {fans.map((f) => {
                  const lv = levelFor(f.xp, sortedLevels);
                  return (
                    <tr key={f.id}>
                      <td>
                        <Link href={`/dashboard/admin/fans/${f.id}`} className="flex items-center gap-3 hover:text-ember-2">
                          <Avatar src={f.avatar_url} name={f.display_name} />
                          <div>
                            <div className="font-semibold">{f.display_name}</div>
                            <div className="text-xs text-muted">{f.username ? `@${f.username}` : `Joined ${fmtDate(f.created_at)}`}</div>
                          </div>
                        </Link>
                      </td>
                      <td>
                        {lv.current ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: lv.current.color }}>
                            <LevelGlyph icon={lv.current.icon ?? "star"} iconUrl={lv.current.icon_url} color={lv.current.color ?? "#a855f7"} className="size-3.5" />
                            {lv.current.name}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="font-mono font-semibold">{compact(f.xp)}</td>
                      <td className="font-mono text-xs">{f.login_streak}d</td>
                      <td className="text-xs text-muted">
                        {f.badges_count} badge · {f.ach_count} ach
                      </td>
                      <td className="text-xs text-muted">
                        <div>{f.last_active_at ? timeAgo(f.last_active_at) : "—"}</div>
                        <div className="text-[11px] text-dim">{f.xp_events_count} XP events</div>
                      </td>
                      <td><StatusChip status={f.status} /></td>
                      <td className="text-right">
                        <Link href={`/dashboard/admin/fans/${f.id}`} className="btn btn-ghost btn-sm">Inspect</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <EmptyNote>No fans match your filters.</EmptyNote>
        )}

        <div className="mt-4 flex items-center justify-between text-xs text-muted">
          <span>Page {page} of {totalPages}</span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Link href={qs({ page: String(page - 1) })} className="btn btn-ghost btn-sm">Previous</Link>
            ) : null}
            {page < totalPages ? (
              <Link href={qs({ page: String(page + 1) })} className="btn btn-ghost btn-sm">Next</Link>
            ) : null}
          </div>
        </div>
      </Panel>
    </div>
  );
}
