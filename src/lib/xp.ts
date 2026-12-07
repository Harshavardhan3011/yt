import "server-only";
import { sql } from "./db";
import { istDay } from "./utils";
import type { XpConfig, Features } from "./settings";

async function config() {
  const rows = await sql<{ key: string; value: unknown }[]>`select key, value from settings where key in ('xp','features')`;
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { xp: map.xp as XpConfig, features: map.features as Features };
}

/**
 * Awards XP exactly once. Uniqueness is enforced by DB indexes on (user, reason, day) and (user, reason, ref),
 * so refreshes, double-clicks and parallel requests cannot farm XP.
 */
export async function awardXp(userId: string, reason: string, amount: number, opts: { day?: string; ref?: string; note?: string; grantedBy?: string } = {}) {
  if (!amount) return 0;
  const rows = await sql<{ id: number }[]>`
    insert into xp_events (user_id, amount, reason, day, ref, note, granted_by)
    values (${userId}, ${amount}, ${reason}, ${opts.day ?? null}, ${opts.ref ?? null}, ${opts.note ?? null}, ${opts.grantedBy ?? null})
    on conflict do nothing returning id`;
  if (!rows[0]) return 0;
  await sql`update users set xp = greatest(0, xp + ${amount}) where id = ${userId}`;
  return amount;
}

const dailyDone = new Map<string, string>(); // userId → IST day already processed (saves a query per page view)

export async function awardDailyLogin(userId: string) {
  const today = istDay();
  if (dailyDone.get(userId) === today) return 0;
  dailyDone.set(userId, today);
  if (dailyDone.size > 20000) dailyDone.clear();
  const u = await sql<{ last_login_day: string | null; login_streak: number }[]>`
    select to_char(last_login_day, 'YYYY-MM-DD') as last_login_day, login_streak from users where id = ${userId}`;
  if (!u[0] || u[0].last_login_day === today) return 0;
  const { xp, features } = await config();
  const yesterday = istDay(new Date(Date.now() - 86400000));
  const streak = u[0].last_login_day === yesterday ? u[0].login_streak + 1 : 1;
  const upd = await sql`update users set last_login_day = ${today}::date, login_streak = ${streak}
                        where id = ${userId} and (last_login_day is null or last_login_day <> ${today}::date) returning id`;
  if (!upd.length || !features?.fan_xp) return 0;
  let gained = await awardXp(userId, "daily_login", xp.daily_login, { day: today });
  if (streak > 0 && streak % 7 === 0) gained += await awardXp(userId, "streak_7", xp.streak_7, { day: today });
  else if (streak > 0 && streak % 3 === 0) gained += await awardXp(userId, "streak_3", xp.streak_3, { day: today });
  return gained;
}

export async function awardFor(userId: string, kind: "poll_vote" | "approved_post" | "approved_fanart" | "event_participation", ref: string) {
  const { xp, features } = await config();
  if (!features?.fan_xp) return 0;
  return awardXp(userId, kind, xp[kind] ?? 0, { ref });
}
