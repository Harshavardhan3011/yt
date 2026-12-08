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

export const YT_XP_DEFAULTS = { yt_chat: 2, yt_stream: 10, yt_chat_cap: 40 } as const;
const CHAT_WINDOW_MS = 5 * 60_000;
const COUNTED_TYPES = new Set(["textMessageEvent", "superChatEvent", "superStickerEvent"]);

/**
 * Website XP for chatting in PAVANI's live streams (only for viewers who linked their YouTube channel with !link).
 *  - yt_stream: once per stream, the first time they chat in it
 *  - yt_chat:   once per 5-minute window they are chatting in (spamming does not earn more), up to yt_chat_cap a day
 * Every award has a unique ref, so re-synced messages never pay twice. Moderated / backlog / bot messages never count.
 */
export async function awardYtChatXp(messages: { video_id: string | null; channel_id: string | null; type: string; route: string | null; published_at: Date | null; created_at: Date }[]) {
  const counted = messages.filter(
    // route is set once the bot has handled the message; unhandled ones are skipped so a message that
    // moderation removes a moment later can never earn XP
    (m) => m.video_id && m.channel_id && m.route && COUNTED_TYPES.has(m.type) && !["self", "backlog", "moderated", "error"].includes(m.route),
  );
  if (!counted.length) return 0;
  const channels = [...new Set(counted.map((m) => m.channel_id!))];
  const links = await sql<{ channel_id: string; user_id: string }[]>`
    select l.channel_id, l.user_id from ytbot_links l join users u on u.id = l.user_id
    where u.status = 'active' and l.channel_id = any(${channels})`;
  if (!links.length) return 0;
  const { xp, features } = await config();
  if (!features?.fan_xp) return 0;
  const perWindow = xp.yt_chat ?? YT_XP_DEFAULTS.yt_chat;
  const perStream = xp.yt_stream ?? YT_XP_DEFAULTS.yt_stream;
  const cap = xp.yt_chat_cap ?? YT_XP_DEFAULTS.yt_chat_cap;
  const today = istDay();
  let total = 0;
  for (const { channel_id, user_id } of links) {
    const mine = counted.filter((m) => m.channel_id === channel_id);
    for (const v of new Set(mine.map((m) => m.video_id!))) total += await awardXp(user_id, "yt_stream", perStream, { ref: `yt:${v}` });
    if (!perWindow || !cap) continue;
    let earned = (await sql<{ n: number }[]>`
      select coalesce(sum(amount), 0)::int as n from xp_events
      where user_id = ${user_id} and reason = 'yt_chat' and ref like ${`yt:${today}:%`}`)[0].n;
    const windows = new Set(mine.map((m) => `yt:${istDay(m.published_at ?? m.created_at)}:${m.video_id}:${Math.floor((m.published_at ?? m.created_at).getTime() / CHAT_WINDOW_MS)}`));
    for (const ref of windows) {
      if (!ref.startsWith(`yt:${today}:`)) continue; // only today's chat counts towards today's cap
      if (earned + perWindow > cap) break;
      const got = await awardXp(user_id, "yt_chat", perWindow, { ref });
      earned += got;
      total += got;
    }
  }
  return total;
}
