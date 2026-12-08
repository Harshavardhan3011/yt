import "server-only";
import { randomInt } from "node:crypto";
import { sql } from "./db";

/** One-time code for `!link CODE` in live chat (15 min, one active code per user). */
export async function createYtLinkCodeFor(userId: string): Promise<string> {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("");
  await sql`delete from ytbot_link_codes where user_id = ${userId}`;
  await sql`insert into ytbot_link_codes (code, user_id, expires_at) values (${code}, ${userId}, now() + interval '15 minutes')`;
  return code;
}

/**
 * A user's YouTube identity + PAVANI GAMING channel-membership status.
 *
 * Channel ownership is proven one of two ways:
 *  - "google":    OAuth connect (channels.list mine=true) → youtube_connections
 *  - "live_chat": typed `!link CODE` in PAVANI's live chat → ytbot_links (YouTube itself
 *                 tells the bot which channel sent the message, so the code can't be faked)
 *
 * Membership comes from YouTube live chat: every message carries authorDetails.isChatSponsor,
 * which the bot stores in ytbot_viewers.is_member. It reflects the member state at the viewer's
 * most recent chat message — so we always show *when* it was last checked, and "unknown" when the
 * channel has never chatted. Nothing here is self-reported by the user.
 */
export type MembershipState = "member" | "not_member" | "unknown";

export type YoutubeIdentity = {
  channels: { channelId: string; title: string | null; via: ("google" | "live_chat")[] }[];
  linked: boolean;
  membership: MembershipState;
  /** last time a linked channel chatted (when the member flag was last refreshed) */
  checkedAt: Date | null;
  memberChannelId: string | null;
};

export async function getYoutubeIdentity(userId: string): Promise<YoutubeIdentity> {
  const rows = await sql<{ channel_id: string; title: string | null; via: string; is_member: boolean | null; last_seen: Date | null }[]>`
    with ch as (
      select channel_id, channel_title as title, 'google' as via from youtube_connections
       where user_id = ${userId} and status = 'connected'
      union all
      select channel_id, display_name as title, 'live_chat' as via from ytbot_links where user_id = ${userId}
    )
    select ch.channel_id, ch.title, ch.via, v.is_member, v.last_seen
      from ch left join ytbot_viewers v on v.channel_id = ch.channel_id`.catch(() => []);

  const byId = new Map<string, YoutubeIdentity["channels"][number] & { is_member: boolean | null; last_seen: Date | null }>();
  for (const r of rows) {
    const cur = byId.get(r.channel_id) ?? { channelId: r.channel_id, title: r.title, via: [], is_member: r.is_member, last_seen: r.last_seen };
    if (!cur.via.includes(r.via as "google" | "live_chat")) cur.via.push(r.via as "google" | "live_chat");
    if (!cur.title && r.title) cur.title = r.title;
    byId.set(r.channel_id, cur);
  }
  const list = [...byId.values()];
  const seen = list.filter((c) => c.last_seen);
  const member = list.find((c) => c.is_member);
  const checkedAt = seen.length ? new Date(Math.max(...seen.map((c) => new Date(c.last_seen!).getTime()))) : null;

  return {
    channels: list.map(({ channelId, title, via }) => ({ channelId, title, via })),
    linked: list.length > 0,
    membership: member ? "member" : seen.length ? "not_member" : "unknown",
    checkedAt,
    memberChannelId: member?.channelId ?? null,
  };
}

/** Membership for many users at once (admin lists). userId → state */
export async function membershipByUser(userIds: string[]): Promise<Map<string, MembershipState>> {
  const out = new Map<string, MembershipState>();
  if (!userIds.length) return out;
  const rows = await sql<{ user_id: string; member: boolean; seen: boolean }[]>`
    with ch as (
      select user_id, channel_id from youtube_connections where user_id = any(${userIds}) and status = 'connected'
      union
      select user_id, channel_id from ytbot_links where user_id = any(${userIds})
    )
    select ch.user_id, bool_or(coalesce(v.is_member, false)) as member, bool_or(v.last_seen is not null) as seen
      from ch left join ytbot_viewers v on v.channel_id = ch.channel_id
     group by ch.user_id`.catch(() => []);
  for (const r of rows) out.set(r.user_id, r.member ? "member" : r.seen ? "not_member" : "unknown");
  return out;
}
