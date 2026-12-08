import "server-only";
import { sql } from "./db";
import { istDay } from "./utils";
import type { XpConfig, Features } from "./settings";

async function config() {
  const rows = await sql<{ key: string; value: unknown }[]>`select key, value from settings where key in ('xp','features')`;
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { xp: map.xp as XpConfig, features: map.features as Features };
}

export async function isEligibleFanId(userId: string): Promise<boolean> {
  const rows = await sql<{ ok: boolean }[]>`
    select (
      u.status = 'active'
      and u.fan_active = true
      and exists (select 1 from user_roles f where f.user_id = u.id and f.role_key = 'fan')
      and not exists (
        select 1 from user_roles a
        join roles r on r.key = a.role_key
        where a.user_id = u.id and (a.role_key in ('owner', 'super_admin', 'admin') or r.rank >= 80)
      )
    ) as ok
    from users u
    where u.id = ${userId}`;
  return !!rows[0]?.ok;
}

/**
 * Awards XP exactly once to eligible fans. Uniqueness is enforced by DB indexes on (user, reason, day)
 * and (user, reason, ref), and administrative/inactive-fan accounts are blocked at SQL & trigger level.
 */
export async function awardXp(
  userId: string,
  reason: string,
  amount: number,
  opts: { day?: string; ref?: string; note?: string; grantedBy?: string } = {},
) {
  if (!amount) return 0;
  const rows = await sql<{ id: number }[]>`
    insert into xp_events (user_id, amount, reason, day, ref, note, granted_by)
    select ${userId}, ${amount}, ${reason}, ${opts.day ?? null}, ${opts.ref ?? null}, ${opts.note ?? null}, ${opts.grantedBy ?? null}
    from users u
    where u.id = ${userId}
      and u.status = 'active'
      and u.fan_active = true
      and exists (select 1 from user_roles f where f.user_id = u.id and f.role_key = 'fan')
      and not exists (
        select 1 from user_roles r
        join roles ro on ro.key = r.role_key
        where r.user_id = u.id and (r.role_key in ('owner', 'super_admin', 'admin') or ro.rank >= 80)
      )
    on conflict do nothing
    returning id`;
  if (!rows[0]) return 0;
  await sql`update users set xp = greatest(0, xp + ${amount}) where id = ${userId}`;
  if (reason !== "achievement" && amount > 0) {
    await evaluateFanAchievements(userId).catch(() => {});
  }
  return amount;
}

const dailyDone = new Map<string, string>(); // userId -> IST day already processed

export async function awardDailyLogin(userId: string) {
  const today = istDay();
  if (dailyDone.get(userId) === today) return 0;
  dailyDone.set(userId, today);
  if (dailyDone.size > 20000) dailyDone.clear();
  if (!(await isEligibleFanId(userId))) return 0;
  const u = await sql<{ last_login_day: string | null; login_streak: number }[]>`
    select to_char(last_login_day, 'YYYY-MM-DD') as last_login_day, login_streak from users where id = ${userId}`;
  if (!u[0] || u[0].last_login_day === today) return 0;
  const { xp, features } = await config();
  const yesterday = istDay(new Date(Date.now() - 86400000));
  const streak = u[0].last_login_day === yesterday ? u[0].login_streak + 1 : 1;
  const upd = await sql`
    update users set last_login_day = ${today}::date, login_streak = ${streak}
    where id = ${userId}
      and fan_active = true
      and (last_login_day is null or last_login_day <> ${today}::date)
      and not exists (
        select 1 from user_roles r
        join roles ro on ro.key = r.role_key
        where r.user_id = ${userId} and (r.role_key in ('owner', 'super_admin', 'admin') or ro.rank >= 80)
      )
    returning id`;
  if (!upd.length || !features?.fan_xp) return 0;
  let gained = await awardXp(userId, "daily_login", xp.daily_login, { day: today });
  if (streak > 0 && streak % 7 === 0) gained += await awardXp(userId, "streak_7", xp.streak_7, { day: today });
  else if (streak > 0 && streak % 3 === 0) gained += await awardXp(userId, "streak_3", xp.streak_3, { day: today });
  await evaluateFanAchievements(userId).catch(() => {});
  return gained;
}

export async function awardFor(
  userId: string,
  kind: "poll_vote" | "approved_post" | "approved_fanart" | "event_participation",
  ref: string,
) {
  const { xp, features } = await config();
  if (!features?.fan_xp) return 0;
  const got = await awardXp(userId, kind, xp[kind] ?? 0, { ref });
  await evaluateFanAchievements(userId).catch(() => {});
  return got;
}

export async function evaluateFanAchievements(userId: string) {
  if (!(await isEligibleFanId(userId))) return 0;
  const achs = await sql<{
    id: string;
    key: string;
    name: string;
    metric: string;
    threshold: number;
    xp_bonus: number;
  }[]>`
    select fa.id, fa.key, fa.name, fa.metric, fa.threshold, fa.xp_bonus
    from fan_achievements fa
    where fa.enabled = true
      and fa.metric <> 'manual'
      and not exists (
        select 1 from user_achievements ua where ua.user_id = ${userId} and ua.achievement_id = fa.id
      )`;
  if (!achs.length) return 0;

  const [metrics] = await sql<{
    xp: number;
    streak: number;
    polls: number;
    posts: number;
    fanart: number;
    events: number;
  }[]>`
    select
      u.xp,
      u.login_streak as streak,
      (select count(distinct pv.poll_id)::int from poll_votes pv where pv.user_id = u.id) as polls,
      (select count(*)::int from posts p where p.author_id = u.id and p.status = 'published') as posts,
      (select count(*)::int from posts p where p.author_id = u.id and p.status = 'published' and p.kind = 'fanart') as fanart,
      (select count(*)::int from event_entries ee where ee.user_id = u.id) as events
    from users u
    where u.id = ${userId}`;
  if (!metrics) return 0;

  let unlocked = 0;
  for (const a of achs) {
    const val =
      a.metric === "xp"
        ? metrics.xp
        : a.metric === "streak"
          ? metrics.streak
          : a.metric === "polls"
            ? metrics.polls
            : a.metric === "posts"
              ? metrics.posts
              : a.metric === "fanart"
                ? metrics.fanart
                : a.metric === "events"
                  ? metrics.events
                  : 0;
    if (val < a.threshold) continue;
    const ins = await sql`
      insert into user_achievements (user_id, achievement_id)
      values (${userId}, ${a.id})
      on conflict do nothing
      returning user_id`;
    if (!ins.length) continue;
    unlocked++;
    if (a.xp_bonus > 0) {
      await awardXp(userId, "achievement", a.xp_bonus, { ref: `ach:${a.key}`, note: `Unlocked ${a.name}` });
    }
  }
  return unlocked;
}
