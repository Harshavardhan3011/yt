import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getFanLevels, getSetting } from "@/lib/settings";
import { fanLevelDistribution } from "@/lib/data";
import { DashBreadcrumbs, DashHeader, EmptyNote, Panel, Stat, TableWrap, Tabs } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { BarList } from "@/components/dash/charts";
import { FanLevelBuilder } from "@/components/dash/fan-level-builder";
import { saveFanLevel, saveAchievement, deleteAchievement } from "@/app/actions/fan-levels";
import { adjustXp, saveXpConfig } from "@/app/actions/engage";
import { compact, fmtDateTime, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const XP_RULE_FIELDS = [
  { key: "daily_login", label: "Daily check-in reward" },
  { key: "streak_3", label: "3-day login streak bonus" },
  { key: "streak_7", label: "7-day login streak bonus" },
  { key: "poll_vote", label: "Community poll vote" },
  { key: "approved_post", label: "Approved community post" },
  { key: "approved_fanart", label: "Approved fan art" },
  { key: "event_participation", label: "Event participation" },
] as const;

export default async function FanLevelsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; upload?: string; ach?: string }>;
}) {
  const sp = await searchParams;
  await requirePerm("xp.manage", "/dashboard/admin/fan-levels");
  const tab = sp.tab ?? "levels";

  const [levels, xpConfig, achievements, rewards, fanXps, recentAudit] = await Promise.all([
    getFanLevels({ includeDisabled: true }),
    getSetting("xp"),
    sql<{
      id: string;
      key: string;
      name: string;
      description: string;
      icon: string;
      color: string;
      metric: string;
      threshold: number;
      xp_bonus: number;
      enabled: boolean;
      holders: number;
    }[]>`
      select fa.*, (select count(*)::int from user_achievements ua where ua.achievement_id = fa.id) as holders
      from fan_achievements fa
      order by fa.sort_order asc, fa.threshold asc, fa.name asc`,
    sql<{ id: string; title: string; min_level_xp: number; min_level_id: string | null; status: string; stock: number | null; claims: number }[]>`
      select r.id, r.title, r.min_level_xp, r.min_level_id, r.status, r.stock,
             (select count(*)::int from reward_claims rc where rc.reward_id = r.id and rc.status <> 'rejected') as claims
      from rewards r order by r.min_level_xp asc`,
    sql<{ xp: number }[]>`
      select u.xp from users u
      where u.status = 'active' and u.fan_active = true
        and exists (select 1 from user_roles f where f.user_id = u.id and f.role_key = 'fan')
        and not exists (select 1 from user_roles sa where sa.user_id = u.id and sa.role_key in ('owner','super_admin','admin'))`,
    sql<{ user_id: string; name: string; amount: number; note: string | null; created_at: Date; by: string | null }[]>`
      select e.user_id, u.display_name as name, e.amount, e.note, e.created_at, g.display_name as by
      from xp_events e join users u on u.id = e.user_id left join users g on g.id = e.granted_by
      where e.reason = 'manual'
      order by e.created_at desc limit 25`,
  ]);

  const activeLevels = levels.filter((l) => l.enabled);
  const dist = await fanLevelDistribution(activeLevels);
  const editingLevel = levels.find((l) => l.id === sp.upload);
  const editingAch = achievements.find((a) => a.id === sp.ach);

  return (
    <div className="space-y-6">
      <DashBreadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Fan Management", href: "/dashboard/admin/fans" }, { label: "Fan Levels" }]} />
      <DashHeader
        eyebrow="Fan progression"
        title="Customizable Fan Levels"
        desc="Create, edit, color, icon, reorder, preview and safely publish Fan Levels. Admins remain excluded and earned fan XP is never lost."
      >
        <Link href="/dashboard/admin/fans" className="btn btn-ghost btn-sm">Fan Directory</Link>
        <Link href="/dashboard/admin/rewards" className="btn btn-ghost btn-sm">Rewards Manager</Link>
      </DashHeader>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Active levels" value={activeLevels.length} sub={`${levels.length} total configured`} tone="fire" />
        <Stat label="Eligible fans" value={compact(dist.total)} sub="Active non-admin fan profiles" />
        <Stat label="Achievements" value={achievements.filter((a) => a.enabled).length} sub="Automatic & manual milestones" />
        <Stat label="Fan rewards" value={rewards.filter((r) => r.status === "published").length} sub={`${rewards.length} total rewards`} />
      </div>

      <Tabs
        active={tab}
        items={[
          { key: "levels", label: "Levels & Preview", href: "/dashboard/admin/fan-levels?tab=levels", count: activeLevels.length },
          { key: "rules", label: "XP Rules & Audit", href: "/dashboard/admin/fan-levels?tab=rules" },
          { key: "achievements", label: "Achievements", href: "/dashboard/admin/fan-levels?tab=achievements", count: achievements.length },
          { key: "rewards", label: "Reward Tiers", href: "/dashboard/admin/fan-levels?tab=rewards", count: rewards.length },
        ]}
      />

      {tab === "levels" ? (
        <div className="space-y-6">
          <Panel
            title="Level tiers builder"
            desc="Edit thresholds, colors, icons, rank badges, enable toggles, and preview progression before publishing."
          >
            <FanLevelBuilder
              initialLevels={levels.map((l, i) => ({ ...l, sort_order: l.sort_order ?? i }))}
              fanDistributionXps={fanXps.map((r) => r.xp)}
            />
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Current level distribution" desc="Eligible fans per active tier (admins excluded).">
              {dist.rows.length ? (
                <BarList
                  items={dist.rows.map((r) => ({
                    label: r.name,
                    value: r.fans,
                    sub: r.next ? `${compact(r.xp)}–${compact(r.next - 1)} XP` : `${compact(r.xp)}+ XP`,
                  }))}
                />
              ) : (
                <EmptyNote>No active fan levels yet.</EmptyNote>
              )}
            </Panel>

            <Panel
              title={editingLevel ? `Upload custom icon — ${editingLevel.name}` : "Upload custom level icon image"}
              desc="Upload a custom badge/icon image file (PNG/WebP/JPG) for any tier."
            >
              <ActionForm key={editingLevel?.id ?? "upload-lvl"} action={saveFanLevel} submit="Save level icon & details">
                <Field label="Target level">
                  <select name="id" defaultValue={editingLevel?.id ?? levels[0]?.id ?? ""} className="select">
                    {levels.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.min_xp} XP)
                      </option>
                    ))}
                  </select>
                </Field>
                <input type="hidden" name="name" value={editingLevel?.name ?? levels[0]?.name ?? "New Fan"} />
                <input type="hidden" name="min_xp" value={String(editingLevel?.min_xp ?? levels[0]?.min_xp ?? 0)} />
                <input type="hidden" name="color" value={editingLevel?.color ?? levels[0]?.color ?? "#a855f7"} />
                <input type="hidden" name="icon" value={editingLevel?.icon ?? levels[0]?.icon ?? "star"} />
                <input type="hidden" name="rank_badge" value={editingLevel?.rank_badge ?? levels[0]?.rank_badge ?? ""} />
                <input type="hidden" name="description" value={editingLevel?.description ?? levels[0]?.description ?? ""} />
                <Field label="Icon image file" hint="PNG or WebP recommended (max 2 MB)">
                  <input name="icon_file" type="file" accept="image/*" className="input" />
                </Field>
                <label className="flex items-center gap-2 text-xs text-muted">
                  <input type="checkbox" name="clear_icon_url" className="check" /> Clear existing uploaded image and use preset icon
                </label>
              </ActionForm>
            </Panel>
          </div>
        </div>
      ) : null}

      {tab === "rules" ? (
        <div className="space-y-6">
          <Panel
            title="Website XP & streak rules"
            desc="Fan XP only comes from genuine website engagement: daily login, streaks, poll votes, approved posts/fanart and events."
          >
            <ActionForm action={saveXpConfig} submit="Save XP rules">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {XP_RULE_FIELDS.map((f) => (
                  <Field key={f.key} label={f.label}>
                    <input name={f.key} type="number" min={0} defaultValue={xpConfig[f.key] ?? 0} className="input" />
                  </Field>
                ))}
              </div>
            </ActionForm>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Manual Fan XP adjustment" desc="Requires a mandatory audit reason. Blocked for administrative accounts.">
              <ActionForm action={adjustXp} submit="Apply adjustment" resetOnSuccess>
                <Field label="Fan account" hint="User ID, email, username or Free Fire UID">
                  <input name="who" required className="input" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="XP change" hint="Use negative to deduct">
                    <input name="amount" type="number" required className="input" />
                  </Field>
                  <Field label="Mandatory audit reason">
                    <input name="note" required minLength={3} maxLength={200} className="input" placeholder="Why is this XP changing?" />
                  </Field>
                </div>
              </ActionForm>
            </Panel>

            <Panel title="Manual XP audit history" desc="Latest 25 administrative XP adjustments.">
              {recentAudit.length ? (
                <TableWrap>
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>Fan</th>
                        <th>Delta</th>
                        <th>Reason</th>
                        <th>By</th>
                        <th>When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentAudit.map((r, i) => (
                        <tr key={i}>
                          <td>
                            <Link href={`/dashboard/admin/fans/${r.user_id}`} className="font-medium text-ember-2 hover:underline">
                              {r.name}
                            </Link>
                          </td>
                          <td className={cn("font-mono font-bold", r.amount >= 0 ? "text-ok" : "text-bad")}>
                            {r.amount > 0 ? `+${r.amount}` : r.amount}
                          </td>
                          <td className="text-xs text-muted">{r.note || "—"}</td>
                          <td className="text-xs">{r.by ?? "System"}</td>
                          <td className="text-xs text-dim">{fmtDateTime(r.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              ) : (
                <EmptyNote>No manual XP adjustments recorded yet.</EmptyNote>
              )}
            </Panel>
          </div>
        </div>
      ) : null}

      {tab === "achievements" ? (
        <div className="space-y-6">
          <Panel
            title={editingAch ? `Edit achievement: ${editingAch.name}` : "Create fan achievement"}
            actions={editingAch ? <Link href="/dashboard/admin/fan-levels?tab=achievements" className="btn btn-ghost btn-sm">New achievement</Link> : null}
          >
            <ActionForm key={editingAch?.id ?? "new-ach"} action={saveAchievement} submit="Save achievement" resetOnSuccess={!editingAch}>
              {editingAch ? <input type="hidden" name="id" value={editingAch.id} /> : null}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Name">
                  <input name="name" required defaultValue={editingAch?.name} className="input" />
                </Field>
                <Field label="Trigger metric">
                  <select name="metric" defaultValue={editingAch?.metric ?? "xp"} className="select">
                    <option value="xp">Total Fan XP</option>
                    <option value="streak">Login streak days</option>
                    <option value="polls">Polls voted</option>
                    <option value="posts">Approved posts</option>
                    <option value="fanart">Approved fan art</option>
                    <option value="events">Events joined</option>
                    <option value="manual">Manual grant only</option>
                  </select>
                </Field>
                <Field label="Threshold">
                  <input name="threshold" type="number" min={0} defaultValue={editingAch?.threshold ?? 1} className="input" />
                </Field>
                <Field label="Bonus XP">
                  <input name="xp_bonus" type="number" min={0} defaultValue={editingAch?.xp_bonus ?? 0} className="input" />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-[1fr_140px_100px_140px]">
                <Field label="Description">
                  <input name="description" defaultValue={editingAch?.description} className="input" />
                </Field>
                <Field label="Icon">
                  <select name="icon" defaultValue={editingAch?.icon ?? "award"} className="select">
                    {["award", "sparkles", "flame", "zap", "crown", "trophy", "heart", "vote", "message", "palette"].map((ic) => (
                      <option key={ic} value={ic}>{ic}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Color">
                  <input name="color" type="color" defaultValue={editingAch?.color ?? "#a855f7"} className="input h-11 p-1" />
                </Field>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="enabled" defaultChecked={editingAch?.enabled ?? true} className="check" /> Enabled
                  </label>
                </div>
              </div>
            </ActionForm>
          </Panel>

          <Panel title="Configured achievements">
            <TableWrap>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Achievement</th>
                    <th>Condition</th>
                    <th>Bonus XP</th>
                    <th>Unlocked</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {achievements.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <div className="font-semibold" style={{ color: a.color }}>{a.name}</div>
                        <div className="text-xs text-muted">{a.description}</div>
                      </td>
                      <td className="font-mono text-xs">{a.metric === "manual" ? "Manual only" : `${a.metric} >= ${a.threshold}`}</td>
                      <td className="font-mono text-xs">+{a.xp_bonus}</td>
                      <td className="font-mono">{a.holders}</td>
                      <td><span className={cn("chip", a.enabled ? "chip-ok" : "")}>{a.enabled ? "active" : "disabled"}</span></td>
                      <td className="text-right space-x-2">
                        <Link href={`/dashboard/admin/fan-levels?tab=achievements&ach=${a.id}`} className="text-xs text-ember-2">Edit</Link>
                        <ActionButton action={deleteAchievement} fields={{ id: a.id }} className="text-xs text-bad" confirm={`Delete achievement “${a.name}”?`}>Delete</ActionButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </Panel>
        </div>
      ) : null}

      {tab === "rewards" ? (
        <Panel
          title="Configured fan rewards"
          desc="Rewards unlock dynamically as fans cross level XP thresholds."
          actions={<Link href="/dashboard/admin/rewards" className="btn btn-fire btn-sm">Open full Rewards & Claims manager</Link>}
        >
          {rewards.length ? (
            <TableWrap>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Reward</th>
                    <th>Min XP</th>
                    <th>Level tier</th>
                    <th>Claims / Stock</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rewards.map((r) => {
                    const tied = levels.find((l) => l.id === r.min_level_id);
                    return (
                      <tr key={r.id}>
                        <td className="font-semibold">{r.title}</td>
                        <td className="font-mono">{compact(r.min_level_xp)} XP</td>
                        <td className="text-xs text-muted">{tied?.name ?? "By XP threshold"}</td>
                        <td className="font-mono text-xs">{r.claims}{r.stock !== null ? ` / ${r.stock}` : ""}</td>
                        <td><span className="chip">{r.status}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <EmptyNote>No rewards created yet. Open Rewards Manager to add fan rewards.</EmptyNote>
          )}
        </Panel>
      ) : null}
    </div>
  );
}
