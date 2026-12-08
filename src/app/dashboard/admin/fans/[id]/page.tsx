import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getFanLevels, levelFor } from "@/lib/settings";
import { isAdminUser, isFanEligible, roleBadgesFor } from "@/lib/auth/roles";
import { Avatar, DashBreadcrumbs, DashHeader, EmptyNote, Panel, Stat, StatusChip, TableWrap } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { LevelGlyph } from "@/components/dash/fan-level-builder";
import { adjustXp, grantBadge } from "@/app/actions/engage";
import { grantAchievementToFan, recalculateFanAchievements } from "@/app/actions/fan-levels";
import { adminUserAction } from "@/app/actions/admin";
import { cn, compact, fmtDate, fmtDateTime, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function FanInspectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requirePerm(["xp.manage", "users.manage"], `/dashboard/admin/fans/${id}`);

  const [fanRow, roleRows, levels, xpHistory, earnedBadges, allBadges, earnedAch, allAch, claims, posts] = await Promise.all([
    sql<{
      id: string;
      display_name: string;
      username: string | null;
      avatar_url: string | null;
      status: string;
      xp: number;
      login_streak: number;
      last_login_day: string | null;
      last_active_at: Date | null;
      fan_active: boolean;
      fan_deactivated_reason: string | null;
      created_at: Date;
    }[]>`
      select id, display_name, username, avatar_url, status, xp, login_streak,
             to_char(last_login_day, 'YYYY-MM-DD') as last_login_day,
             last_active_at, fan_active, fan_deactivated_reason, created_at
      from users where id = ${id}`.then((r) => r[0]),
    sql<{ role_key: string }[]>`select role_key from user_roles where user_id = ${id}`,
    getFanLevels(),
    sql<{ id: number; amount: number; reason: string; note: string | null; created_at: Date; by_name: string | null }[]>`
      select e.id, e.amount, e.reason, e.note, e.created_at, g.display_name as by_name
      from xp_events e left join users g on g.id = e.granted_by
      where e.user_id = ${id}
      order by e.created_at desc limit 50`,
    sql<{ id: string; name: string; color: string; granted_at: Date }[]>`
      select b.id, b.name, b.color, ub.granted_at
      from user_badges ub join badges b on b.id = ub.badge_id
      where ub.user_id = ${id} order by ub.granted_at desc`,
    sql<{ id: string; name: string }[]>`select id, name from badges order by name`,
    sql<{ id: string; name: string; color: string; granted_at: Date }[]>`
      select fa.id, fa.name, fa.color, ua.granted_at
      from user_achievements ua join fan_achievements fa on fa.id = ua.achievement_id
      where ua.user_id = ${id} order by ua.granted_at desc`,
    sql<{ id: string; name: string }[]>`select id, name from fan_achievements order by sort_order asc, name asc`,
    sql<{ id: string; title: string; status: string; created_at: Date }[]>`
      select rc.id, r.title, rc.status, rc.created_at
      from reward_claims rc join rewards r on r.id = rc.reward_id
      where rc.user_id = ${id} order by rc.created_at desc limit 20`,
    sql<{ id: string; kind: string; body: string; status: string; created_at: Date }[]>`
      select id, kind, body, status, created_at
      from posts where author_id = ${id} order by created_at desc limit 15`,
  ]);

  if (!fanRow) notFound();
  const roles = roleRows.map((r) => r.role_key);
  const eligible = isFanEligible({ roles, fan_active: fanRow.fan_active });
  const isAdminTarget = isAdminUser({ roles });
  const badgesDisplay = roleBadgesFor(roles);
  const lv = levelFor(fanRow.xp, levels);

  const [rankRow] = eligible
    ? await sql<{ pos: number }[]>`
        select (count(*) + 1)::int as pos from users u
        where u.xp > ${fanRow.xp} and u.status = 'active' and u.fan_active = true
          and exists (select 1 from user_roles f where f.user_id = u.id and f.role_key = 'fan')
          and not exists (select 1 from user_roles sa where sa.user_id = u.id and sa.role_key in ('owner','super_admin','admin'))`
    : [{ pos: 0 }];

  const canManageUsers = s.user.permissions.includes("*") || s.user.permissions.includes("users.manage");

  return (
    <div className="space-y-6">
      <DashBreadcrumbs
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Fan Management", href: "/dashboard/admin/fans" },
          { label: fanRow.display_name },
        ]}
      />
      <DashHeader
        eyebrow="Fan profile inspection"
        title={fanRow.display_name}
        desc="Public community activity, progression, badges and audit ledger. Private credentials and sensitive data remain hidden."
      >
        <Link href="/dashboard/admin/fans" className="btn btn-ghost btn-sm">Back to Fan Directory</Link>
      </DashHeader>

      <div className="card flex flex-wrap items-center gap-4 p-5">
        <Avatar src={fanRow.avatar_url} name={fanRow.display_name} size={64} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display text-xl font-bold">{fanRow.display_name}</span>
            {fanRow.username ? <span className="text-sm text-muted">@{fanRow.username}</span> : null}
            <StatusChip status={fanRow.status} />
            {!eligible ? (
              <span className="chip chip-warn">
                {isAdminTarget ? "Administrative (Fan XP locked)" : "Fan profile inactive"}
              </span>
            ) : (
              <span className="chip chip-ok">Eligible Fan</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {badgesDisplay.map((b) => (
              <span key={b.key} className="chip text-[11px]">{b.label}</span>
            ))}
          </div>
          <div className="text-xs text-muted">
            Joined {fmtDate(fanRow.created_at)} · Last active {fanRow.last_active_at ? timeAgo(fanRow.last_active_at) : "never"}
            {fanRow.fan_deactivated_reason ? ` · Note: ${fanRow.fan_deactivated_reason}` : ""}
          </div>
        </div>
        {canManageUsers && !isAdminTarget ? (
          <ActionForm action={adminUserAction} className="flex-row gap-2">
            <input type="hidden" name="user_id" value={fanRow.id} />
            {fanRow.status === "active" ? (
              <button name="op" value="suspend" className="btn btn-ghost btn-sm text-bad">Suspend fan</button>
            ) : (
              <button name="op" value="activate" className="btn btn-fire btn-sm">Reactivate fan</button>
            )}
          </ActionForm>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Total Fan XP" value={compact(fanRow.xp)} sub={eligible ? "Eligible & active" : "Preserved historical XP"} tone="fire" />
        <Stat
          label="Level & Rank badge"
          value={
            lv.current ? (
              <span className="inline-flex items-center gap-2">
                <LevelGlyph icon={lv.current.icon ?? "star"} iconUrl={lv.current.icon_url} color={lv.current.color ?? "#a855f7"} className="size-5" />
                {lv.current.name}
              </span>
            ) : "—"
          }
          sub={lv.current?.rank_badge || (eligible && rankRow.pos > 0 ? `Leaderboard #${rankRow.pos}` : "Unranked")}
        />
        <Stat label="Login streak" value={`${fanRow.login_streak} days`} sub={fanRow.last_login_day ? `Last check-in ${fanRow.last_login_day}` : "No check-ins"} />
        <Stat label="Unlocks" value={`${earnedBadges.length} / ${earnedAch.length}`} sub="Badges / Achievements" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Manual XP adjustment"
          desc={eligible ? "Every adjustment requires an audit reason." : "Disabled for administrative or inactive fan accounts."}
        >
          {eligible ? (
            <ActionForm action={adjustXp} submit="Apply XP adjustment" resetOnSuccess>
              <input type="hidden" name="who" value={fanRow.id} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="XP change" hint="Positive to reward, negative to deduct">
                  <input name="amount" type="number" required className="input" />
                </Field>
                <Field label="Mandatory reason">
                  <input name="note" required minLength={3} maxLength={200} className="input" placeholder="e.g. Community contest winner" />
                </Field>
              </div>
            </ActionForm>
          ) : (
            <EmptyNote>
              XP progression is disabled because {isAdminTarget ? "this account holds an administrative role" : "the fan profile is inactive"}. Historical records remain preserved below.
            </EmptyNote>
          )}
        </Panel>

        <Panel title="Badges & Achievements">
          {eligible ? (
            <div className="space-y-4">
              <ActionForm action={grantBadge} submit="Update badge">
                <input type="hidden" name="who" value={fanRow.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Badge">
                    <select name="badge_id" className="select">
                      {allBadges.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Action">
                    <select name="op" className="select">
                      <option value="grant">Give badge</option>
                      <option value="revoke">Remove badge</option>
                    </select>
                  </Field>
                </div>
              </ActionForm>

              <ActionForm action={grantAchievementToFan} submit="Update achievement">
                <input type="hidden" name="user_id" value={fanRow.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Achievement">
                    <select name="achievement_id" className="select">
                      {allAch.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Action">
                    <select name="op" className="select">
                      <option value="grant">Unlock achievement</option>
                      <option value="revoke">Remove achievement</option>
                    </select>
                  </Field>
                </div>
              </ActionForm>

              <ActionForm action={recalculateFanAchievements} submit="Recalculate eligible achievements" submitClass="btn btn-ghost btn-sm">
                <input type="hidden" name="user_id" value={fanRow.id} />
              </ActionForm>
            </div>
          ) : (
            <EmptyNote>Badges and fan achievements only apply to active non-admin fan profiles.</EmptyNote>
          )}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Unlocked badges & achievements">
          <div className="flex flex-wrap gap-2">
            {earnedBadges.map((b) => (
              <span key={b.id} className="chip" style={{ borderColor: `${b.color}66`, color: b.color }}>
                Badge: {b.name}
              </span>
            ))}
            {earnedAch.map((a) => (
              <span key={a.id} className="chip" style={{ borderColor: `${a.color}66`, color: a.color }}>
                Ach: {a.name}
              </span>
            ))}
            {!earnedBadges.length && !earnedAch.length ? <EmptyNote>No badges or achievements unlocked yet.</EmptyNote> : null}
          </div>
        </Panel>

        <Panel title="Reward claims">
          {claims.length ? (
            <TableWrap>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Reward</th>
                    <th>Status</th>
                    <th>Requested</th>
                  </tr>
                </thead>
                <tbody>
                  {claims.map((c) => (
                    <tr key={c.id}>
                      <td className="font-medium">{c.title}</td>
                      <td><StatusChip status={c.status} /></td>
                      <td className="text-xs text-muted">{fmtDateTime(c.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <EmptyNote>No reward claims submitted.</EmptyNote>
          )}
        </Panel>
      </div>

      <Panel title="XP transaction history">
        {xpHistory.length ? (
          <TableWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Delta</th>
                  <th>Note / Audit reason</th>
                  <th>Granted by</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {xpHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="font-medium">{h.reason.replace(/_/g, " ")}</td>
                    <td className={cn("font-mono font-bold", h.amount >= 0 ? "text-ok" : "text-bad")}>
                      {h.amount > 0 ? `+${h.amount}` : h.amount}
                    </td>
                    <td className="text-xs text-muted">{h.note ?? "—"}</td>
                    <td className="text-xs">{h.by_name ?? "Automated"}</td>
                    <td className="text-xs text-dim">{fmtDateTime(h.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <EmptyNote>No XP transactions recorded.</EmptyNote>
        )}
      </Panel>

      <Panel title="Recent community posts">
        {posts.length ? (
          <TableWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Excerpt</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {posts.map((p) => (
                  <tr key={p.id}>
                    <td><span className="chip">{p.kind}</span></td>
                    <td className="max-w-md truncate text-xs text-muted">{p.body || "Media post"}</td>
                    <td><StatusChip status={p.status} /></td>
                    <td className="text-xs text-dim">{fmtDateTime(p.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <EmptyNote>No community posts by this fan yet.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
