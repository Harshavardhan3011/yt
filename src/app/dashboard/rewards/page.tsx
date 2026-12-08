import { Award, Crown, Flame, Gavel, Gift, Heart, Shield, Sparkles, Swords, Trophy, Lock } from "lucide-react";
import { requireFan } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getFanLevels, getSettings, levelFor } from "@/lib/settings";
import { DashHeader, Panel, EmptyNote, StatusChip } from "@/components/dash/ui";
import { ActionButton } from "@/components/dash/form";
import { claimReward } from "@/app/actions/me";
import { compact, fmtDateTime, cn } from "@/lib/utils";

const ICONS: Record<string, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
  flame: Flame, crown: Crown, heart: Heart, shield: Shield, swords: Swords, trophy: Trophy, sparkles: Sparkles, gavel: Gavel, gift: Gift, award: Award,
};
const REASONS: Record<string, string> = {
  daily_login: "Daily login", streak_3: "3-day streak bonus", streak_7: "7-day streak bonus", poll_vote: "Voted in a poll",
  approved_post: "Post approved", approved_fanart: "Fan art approved", event_participation: "Event participation",
  achievement: "Achievement unlocked", manual: "Adjusted by team",
  yt_stream: "Legacy stream activity", yt_chat: "Legacy chat activity",
};

export default async function RewardsPage() {
  const { user: u } = await requireFan("/dashboard/rewards");
  const [{ features }, levels, badges, rewards, history, rank] = await Promise.all([
    getSettings(["features"]),
    getFanLevels(),
    sql<{ id: string; name: string; description: string; icon: string; color: string; granted_at: Date | null }[]>`
      select b.id, b.name, b.description, b.icon, b.color, ub.granted_at
      from badges b left join user_badges ub on ub.badge_id = b.id and ub.user_id = ${u.id}
      order by ub.granted_at is null, b.name`,
    sql<{ id: string; title: string; description: string; image_url: string | null; min_level_xp: number; stock: number | null; claimed: number; my_status: string | null }[]>`
      select r.id, r.title, r.description, r.image_url, coalesce(fl.min_xp, r.min_level_xp) as min_level_xp, r.stock,
             (select count(*)::int from reward_claims c where c.reward_id = r.id and c.status <> 'rejected') as claimed,
             (select status from reward_claims c where c.reward_id = r.id and c.user_id = ${u.id}) as my_status
      from rewards r left join fan_levels fl on fl.id = r.min_level_id and fl.enabled = true
      where r.status = 'published' order by min_level_xp`,
    sql<{ amount: number; reason: string; note: string | null; created_at: Date }[]>`
      select amount, reason, note, created_at from xp_events where user_id = ${u.id} order by created_at desc limit 30`,
    sql<{ pos: number }[]>`
      select (count(*) + 1)::int as pos
      from users u
      where u.xp > ${u.xp}
        and u.status = 'active'
        and u.fan_active = true
        and exists (select 1 from user_roles f where f.user_id = u.id and f.role_key = 'fan')
        and not exists (select 1 from user_roles sa where sa.user_id = u.id and sa.role_key in ('owner','super_admin','admin'))
    `.then((r) => r[0].pos),
  ]);
  const lv = levelFor(u.xp, levels);
  const sorted = [...levels].sort((a, b) => a.xp - b.xp);

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Fan progress" title="XP & Rewards" desc="Earn XP for daily logins, streaks, poll votes, approved posts and fan art. Level up to unlock rewards." />

      <div className="card relative overflow-hidden p-6">


        <div className="relative grid gap-6 sm:grid-cols-3">
          <div>
            <div className="eyebrow">Total XP</div>
            <div className="h-display mt-2 text-5xl">{compact(u.xp)}</div>
          </div>
          <div>
            <div className="eyebrow">Level</div>
            <div className="h-display mt-2 text-3xl">{lv.current?.name}</div>
          </div>
          <div>
            <div className="eyebrow">All-time rank</div>
            <div className="h-display mt-2 text-3xl">#{rank}</div>
          </div>
        </div>
        <div className="relative mt-6">
          <div className="flex justify-between text-xs text-muted">
            <span>{lv.current?.name}</span>
            <span>{lv.next ? `${compact(lv.next.xp)} XP · ${lv.next.name}` : "Max level reached"}</span>
          </div>
          <div className="mt-2 h-3 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-ember" style={{ width: `${Math.round(lv.progress * 100)}%` }} />
          </div>
        </div>
        <div className="relative mt-6 flex gap-2 overflow-x-auto pb-1">
          {sorted.map((l) => (
            <div key={l.name} className={cn("min-w-32 rounded-xl border px-3 py-2 text-xs", u.xp >= l.xp ? "border-ember/50 bg-ember/10" : "border-line text-dim")}>
              <div className="font-semibold">{l.name}</div>
              <div>{compact(l.xp)} XP</div>
            </div>
          ))}
        </div>
      </div>

      <Panel title="Badges">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {badges.map((b) => {
            const Icon = ICONS[b.icon] ?? Award;
            const has = !!b.granted_at;
            return (
              <div key={b.id} className={cn("rounded-2xl border p-4 text-center transition", has ? "border-line-2 bg-panel-2/60" : "border-line opacity-45")} title={b.description}>
                <div className="mx-auto grid size-14 place-items-center rounded-2xl" style={{ background: has ? `${b.color}22` : undefined }}>
                  {has ? <Icon className="size-7" style={{ color: b.color }} /> : <Lock className="size-6 text-dim" />}
                </div>
                <div className="mt-3 text-sm font-semibold">{b.name}</div>
                <div className="mt-0.5 text-[0.7rem] text-muted">{b.description}</div>
              </div>
            );
          })}
        </div>
      </Panel>

      <Panel title="Rewards" desc={features.rewards ? "Claims are reviewed by the team." : "Reward claims are paused right now."}>
        {rewards.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rewards.map((r) => {
              const out = r.stock !== null && r.claimed >= r.stock;
              const locked = u.xp < r.min_level_xp;
              return (
                <div key={r.id} className="card overflow-hidden">
                  {r.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.image_url} alt="" className="aspect-video w-full object-cover" />
                  ) : (
                    <div className="dots grid aspect-video place-items-center bg-panel-2">
                      <Gift className="size-10 text-ember-2" />
                    </div>
                  )}
                  <div className="p-4">
                    <div className="font-semibold">{r.title}</div>
                    <p className="mt-1 text-sm text-muted">{r.description}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      <span className="chip chip-fire">{compact(r.min_level_xp)} XP</span>
                      {r.stock !== null ? <span className="chip">{Math.max(0, r.stock - r.claimed)} left</span> : null}
                    </div>
                    <div className="mt-4">
                      {r.my_status ? (
                        <StatusChip status={r.my_status} />
                      ) : (
                        <ActionButton action={claimReward} fields={{ reward_id: r.id }} className="btn btn-fire btn-sm" confirm={`Claim “${r.title}”?`}>
                          {locked ? `Need ${compact(r.min_level_xp - u.xp)} more XP` : out ? "Out of stock" : "Claim"}
                        </ActionButton>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyNote>No rewards are live yet.</EmptyNote>
        )}
      </Panel>

      <Panel title="XP history">
        {history.length ? (
          <div className="overflow-x-auto">
          <table className="tbl">
            <tbody>
              {history.map((h, i) => (
                <tr key={i}>
                  <td>{REASONS[h.reason] ?? h.reason}{h.note ? <span className="text-muted"> — {h.note}</span> : null}</td>
                  <td className="text-xs text-muted">{fmtDateTime(h.created_at)}</td>
                  <td className={cn("text-right font-mono font-bold", h.amount >= 0 ? "text-ok" : "text-bad")}>{h.amount >= 0 ? "+" : ""}{h.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : (
          <EmptyNote>Log in tomorrow to start your streak.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
