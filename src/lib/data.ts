import "server-only";
import { sql } from "./db";
import { cached } from "./cache";

export const GUILD_ROLE_KEYS = ["guild_member", "squad_leader", "team_manager", "co_leader", "guild_leader"];

export type PlayerStat = {
  user_id: string;
  ign: string;
  display_name: string;
  avatar_url: string | null;
  guild_role: string;
  game_roles: string[];
  current_rank: string | null;
  matches: number;
  kills: number;
  wins: number;
  deaths: number;
  points: number;
  damage: number;
  headshots: number;
  assists: number;
  survival_s: number;
  best_kills: number;
  kd: number;
  win_rate: number;
  avg_kills: number;
};

/** Verified stats only: aggregated from APPROVED match results. Nothing is ever generated. */
export async function playerStats(opts: { userIds?: string[]; since?: Date | null; limit?: number; orderBy?: "points" | "kills" | "kd" | "wins" } = {}) {
  const order =
    opts.orderBy === "kills" ? sql`kills desc` : opts.orderBy === "kd" ? sql`kd desc` : opts.orderBy === "wins" ? sql`wins desc` : sql`points desc, kills desc`;
  return sql<PlayerStat[]>`
    with agg as (
      select mp.user_id,
             count(distinct mp.match_id)::int as matches,
             coalesce(sum(mp.kills),0)::int as kills,
             count(*) filter (where m.won)::int as wins,
             count(*) filter (where mp.died)::int as deaths,
             (coalesce(sum(mp.points),0))::int as points,
             coalesce(sum(mp.damage),0)::int as damage,
             coalesce(sum(mp.headshots),0)::int as headshots,
             coalesce(sum(mp.assists),0)::int as assists,
             coalesce(sum(mp.survival_s),0)::int as survival_s,
             coalesce(max(mp.kills),0)::int as best_kills
      from match_players mp join matches m on m.id = mp.match_id and m.status = 'approved'
      where true ${opts.since ? sql`and m.played_at >= ${opts.since}` : sql``}
      group by mp.user_id
    )
    select u.id as user_id, coalesce(p.ign, u.display_name) as ign, u.display_name, u.avatar_url,
           coalesce(p.guild_role,'member') as guild_role, coalesce(p.game_roles,'{}') as game_roles, p.current_rank,
           a.matches, a.kills, a.wins, a.deaths, a.points, a.damage, a.headshots, a.assists, a.survival_s, a.best_kills,
           round(a.kills::numeric / greatest(a.deaths,1), 2)::float8 as kd,
           round(100.0 * a.wins / greatest(a.matches,1), 1)::float8 as win_rate,
           round(a.kills::numeric / greatest(a.matches,1), 2)::float8 as avg_kills
    from agg a join users u on u.id = a.user_id left join player_profiles p on p.user_id = u.id
    where u.status = 'active' ${opts.userIds ? sql`and u.id = any(${opts.userIds})` : sql``}
    order by ${order}
    limit ${opts.limit ?? 100}`;
}

export type TeamStat = {
  id: string;
  name: string;
  logo_url: string | null;
  team_type: string;
  description: string;
  active: boolean;
  visibility: string;
  matches: number;
  wins: number;
  kills: number;
  points: number;
  avg_kills: number;
  win_rate: number;
  members: number;
  achievements: string[];
  manager_id: string | null;
  captain_id: string | null;
};

export function teamStats(opts: { publicOnly?: boolean; teamIds?: string[] } = {}) {
  if (opts.publicOnly && !opts.teamIds) return cached("data:teams:public", 30_000, () => teamStatsRaw(opts));
  return teamStatsRaw(opts);
}
async function teamStatsRaw(opts: { publicOnly?: boolean; teamIds?: string[] }) {
  return sql<TeamStat[]>`
    select t.id, t.name, t.logo_url, t.team_type, t.description, t.active, t.visibility, t.achievements, t.manager_id, t.captain_id,
      coalesce(s.matches,0)::int as matches, coalesce(s.wins,0)::int as wins, coalesce(s.kills,0)::int as kills, coalesce(s.points,0)::int as points,
      round(coalesce(s.kills,0)::numeric / greatest(coalesce(s.matches,0),1), 2)::float8 as avg_kills,
      round(100.0 * coalesce(s.wins,0) / greatest(coalesce(s.matches,0),1), 1)::float8 as win_rate,
      (select count(*)::int from team_members tm where tm.team_id = t.id) as members
    from teams t
    left join lateral (
      select count(*) as matches, count(*) filter (where m.won) as wins, sum(m.points) as points,
             (select coalesce(sum(mp.kills),0) from match_players mp join matches m2 on m2.id = mp.match_id where m2.team_id = t.id and m2.status='approved') as kills
      from matches m where m.team_id = t.id and m.status = 'approved'
    ) s on true
    where true ${opts.publicOnly ? sql`and t.visibility = 'public' and t.active` : sql``}
      ${opts.teamIds ? sql`and t.id = any(${opts.teamIds})` : sql``}
    order by coalesce(s.points,0) desc, t.name`;
}

export async function teamRoster(teamId: string) {
  return sql<{ user_id: string; ign: string; display_name: string; avatar_url: string | null; game_role: string | null; roster: string; current_rank: string | null }[]>`
    select tm.user_id, coalesce(p.ign, u.display_name) as ign, u.display_name, u.avatar_url, tm.game_role, tm.roster, p.current_rank
    from team_members tm join users u on u.id = tm.user_id left join player_profiles p on p.user_id = u.id
    where tm.team_id = ${teamId} order by tm.roster, coalesce(p.ign, u.display_name)`;
}

export function guildCounts() {
  return cached("data:guildCounts", 30_000, guildCountsRaw);
}
async function guildCountsRaw() {
  const r = await sql<{ members: number; active: number; pending: number; teams: number; squads: number; tournament_teams: number }[]>`
    select
      (select count(distinct ur.user_id)::int from user_roles ur where ur.role_key = any(${GUILD_ROLE_KEYS})) as members,
      (select count(distinct ur.user_id)::int from user_roles ur join users u on u.id = ur.user_id where ur.role_key = any(${GUILD_ROLE_KEYS}) and u.status = 'active') as active,
      (select count(*)::int from applications where status in ('submitted','pending','trial','info_requested')) as pending,
      (select count(*)::int from teams where active) as teams,
      (select count(*)::int from teams where active and team_type ilike '%squad%') as squads,
      (select count(*)::int from teams where active and (team_type ilike '%tournament%' or team_type ilike '%roster%')) as tournament_teams`;
  return r[0];
}

export async function guildLeadership() {
  return sql<{ user_id: string; ign: string; display_name: string; avatar_url: string | null; guild_role: string }[]>`
    select u.id as user_id, coalesce(p.ign, u.display_name) as ign, u.display_name, u.avatar_url, p.guild_role
    from player_profiles p join users u on u.id = p.user_id
    where u.status = 'active' and p.guild_role in ('leader','co_leader','manager')
    order by case p.guild_role when 'leader' then 0 when 'co_leader' then 1 else 2 end, p.ign`;
}

export type RosterPlayer = {
  user_id: string;
  handle: string;
  ign: string;
  avatar_url: string | null;
  guild_role: string;
  ff_level: number | null;
  current_rank: string | null;
  highest_rank: string | null;
  stats: Record<string, unknown>;
  has_verified_youtube: boolean;
};

/** Every active guildmate with a player profile, leadership first, then by level. */
export function guildRoster() {
  return cached("data:roster", 60_000, () =>
    sql<RosterPlayer[]>`
      select u.id as user_id, coalesce(u.username, u.id::text) as handle, coalesce(p.ign, u.display_name) as ign, u.avatar_url,
             p.guild_role, p.ff_level, p.current_rank, p.highest_rank, p.stats,
             exists (
               select 1 from youtube_connections yc
               where yc.user_id = u.id and yc.public_visible = true and yc.status = 'connected'
             ) as has_verified_youtube
      from player_profiles p join users u on u.id = p.user_id
      where u.status = 'active' and exists (select 1 from user_roles r where r.user_id = u.id and r.role_key = any(${GUILD_ROLE_KEYS}))
      order by case p.guild_role when 'leader' then 0 when 'co_leader' then 1 when 'manager' then 2 else 3 end,
               p.ff_level desc nulls last, p.ign`,
  );
}

export type PublicYoutubeBadge = {
  channel_id: string;
  channel_title: string;
  channel_handle: string | null;
  channel_url: string;
  avatar_url: string | null;
  subscriber_count: number | null;
  hidden_subscriber_count: boolean;
  view_count: number | null;
  video_count: number | null;
};

export type PlayerPage = RosterPlayer & {
  display_name: string;
  bio: string | null;
  game_roles: string[];
  achievements: string[];
  showcase_url: string | null;
  joined: Date;
  badges: { key: string; name: string }[];
  youtube: PublicYoutubeBadge | null;
};

/** Public player page by username (or user id). Only active guildmates have one. */
export async function playerByHandle(handle: string) {
  const isId = /^[0-9a-f-]{36}$/i.test(handle);
  const rows = await sql<PlayerPage[]>`
    select u.id as user_id, coalesce(u.username, u.id::text) as handle, coalesce(p.ign, u.display_name) as ign, u.display_name, u.avatar_url,
           p.guild_role, p.ff_level, p.current_rank, p.highest_rank, p.stats, p.bio, p.game_roles, p.achievements, p.showcase_url,
           u.created_at as joined,
           (yc.user_id is not null) as has_verified_youtube,
           coalesce((select json_agg(json_build_object('key', b.key, 'name', b.name)) from user_badges ub join badges b on b.id = ub.badge_id where ub.user_id = u.id), '[]') as badges,
           case when yc.user_id is not null then json_build_object(
             'channel_id', yc.channel_id,
             'channel_title', yc.channel_title,
             'channel_handle', yc.channel_handle,
             'channel_url', yc.channel_url,
             'avatar_url', yc.avatar_url,
             'subscriber_count', case when yc.hidden_subscriber_count then null else yc.subscriber_count end,
             'hidden_subscriber_count', yc.hidden_subscriber_count,
             'view_count', yc.view_count,
             'video_count', yc.video_count
           ) else null end as youtube
    from player_profiles p join users u on u.id = p.user_id
    left join youtube_connections yc on yc.user_id = u.id and yc.public_visible = true and yc.status = 'connected'
    where u.status = 'active'
      and ${isId ? sql`u.id = ${handle}::uuid` : sql`u.username = ${handle.toLowerCase()}`}
      and exists (select 1 from user_roles r where r.user_id = u.id and r.role_key = any(${GUILD_ROLE_KEYS}))`;
  return rows[0] ?? null;
}

export type GameUpdate = { id: string; body: string; media_urls: string[]; visibility: string; status: string; created_at: Date };

export function playerUpdates(userId: string, opts: { visibility: string[]; includePending?: boolean; limit?: number }) {
  return sql<GameUpdate[]>`
    select id, body, media_urls, visibility, status, created_at from posts
    where author_id = ${userId} and kind = 'update' and visibility = any(${opts.visibility})
      and status = any(${opts.includePending ? ["published", "pending"] : ["published"]})
    order by created_at desc limit ${opts.limit ?? 20}`;
}

export function featuredPlayers(limit = 8) {
  return cached(`data:featured:${limit}`, 60_000, () => featuredPlayersRaw(limit));
}
async function featuredPlayersRaw(limit: number) {
  return sql<{ user_id: string; ign: string; avatar_url: string | null; guild_role: string; game_roles: string[]; current_rank: string | null; bio: string | null }[]>`
    select u.id as user_id, coalesce(p.ign, u.display_name) as ign, u.avatar_url, p.guild_role, p.game_roles, p.current_rank, p.bio
    from player_profiles p join users u on u.id = p.user_id
    where u.status = 'active' and p.featured order by p.ign limit ${limit}`;
}

export type ContentItem = {
  id: string;
  kind: string;
  title: string;
  body: string;
  media_url: string | null;
  data: Record<string, any>;
  status: string;
  visibility: string;
  pinned: boolean;
  sort: number;
  publish_at: Date | null;
  created_at: Date;
  team_id: string | null;
};

export async function contentByKind(kind: string, opts: { visibility?: string[]; limit?: number } = {}): Promise<ContentItem[]> {
  const vis = opts.visibility ?? ["public"];
  return [...await sql<ContentItem[]>`
    select id, kind, title, body, media_url, data, status, visibility, pinned, sort, publish_at, created_at, team_id
    from content_items where kind = ${kind} and status = 'published' and visibility = any(${vis})
    order by pinned desc, sort asc, created_at desc limit ${opts.limit ?? 200}`];
}

export type FeedPost = {
  id: string;
  kind: string;
  body: string;
  media_urls: string[];
  link_url: string | null;
  visibility: string;
  pinned: boolean;
  featured: boolean;
  created_at: Date;
  edited_at: Date | null;
  author_id: string | null;
  author_name: string | null;
  author_avatar: string | null;
  author_staff: boolean;
  reactions: number;
  comments: number;
  mine: boolean;
};

type FeedOpts = { viewerId?: string | null; visibility: string[]; teamIds?: string[]; kind?: string; limit?: number; before?: Date | null };
export function feed(opts: FeedOpts) {
  if (!opts.viewerId && !opts.before) return cached(`data:feed:${JSON.stringify(opts)}`, 15_000, () => feedRaw(opts));
  return feedRaw(opts);
}
async function feedRaw(opts: FeedOpts) {
  return sql<FeedPost[]>`
    select p.id, p.kind, p.body, p.media_urls, p.link_url, p.visibility, p.pinned, p.featured, p.created_at, p.edited_at,
           p.author_id, u.display_name as author_name, u.avatar_url as author_avatar,
           exists(select 1 from user_roles ur join roles r on r.key = ur.role_key where ur.user_id = p.author_id and r.rank >= 60) as author_staff,
           (select count(*)::int from post_reactions pr where pr.post_id = p.id) as reactions,
           (select count(*)::int from comments c where c.post_id = p.id and c.status = 'published') as comments,
           ${opts.viewerId ? sql`exists(select 1 from post_reactions pr where pr.post_id = p.id and pr.user_id = ${opts.viewerId})` : sql`false`} as mine
    from posts p left join users u on u.id = p.author_id
    where p.status = 'published'
      and (p.visibility = any(${opts.visibility}) ${opts.teamIds?.length ? sql`or (p.visibility = 'team' and p.team_id = any(${opts.teamIds}))` : sql``})
      ${opts.kind ? sql`and p.kind = ${opts.kind}` : sql``}
      ${opts.before ? sql`and p.created_at < ${opts.before}` : sql``}
    order by p.pinned desc, p.created_at desc
    limit ${opts.limit ?? 20}`;
}

export type PollView = {
  id: string;
  question: string;
  description: string;
  options: { id: string; label: string }[];
  multi: boolean;
  anonymous: boolean;
  visibility: string;
  starts_at: Date;
  ends_at: Date | null;
  status: string;
  counts: Record<string, number>;
  total: number;
  voters: number;
  myVotes: string[];
};

export async function pollsFor(opts: { visibility: string[]; teamIds?: string[]; viewerId?: string | null; includeClosed?: boolean; limit?: number }) {
  const rows = await sql<Omit<PollView, "counts" | "total" | "myVotes" | "voters">[]>`
    select id, question, description, options, multi, anonymous, visibility, starts_at, ends_at, status
    from polls
    where status <> 'draft' and starts_at <= now()
      and (visibility = any(${opts.visibility}) ${opts.teamIds?.length ? sql`or (visibility = 'team' and team_id = any(${opts.teamIds}))` : sql``})
      ${opts.includeClosed ? sql`` : sql`and status = 'open' and (ends_at is null or ends_at > now())`}
    order by (status = 'open') desc, created_at desc limit ${opts.limit ?? 30}`;
  if (!rows.length) return [] as PollView[];
  const ids = rows.map((r) => r.id);
  const counts = await sql<{ poll_id: string; option_id: string; n: number }[]>`
    select poll_id, option_id, count(*)::int as n from poll_votes where poll_id = any(${ids}) group by poll_id, option_id`;
  const voters = await sql<{ poll_id: string; n: number }[]>`select poll_id, count(distinct user_id)::int as n from poll_votes where poll_id = any(${ids}) group by poll_id`;
  const mine = opts.viewerId
    ? await sql<{ poll_id: string; option_id: string }[]>`select poll_id, option_id from poll_votes where poll_id = any(${ids}) and user_id = ${opts.viewerId}`
    : [];
  return rows.map((r) => {
    const c: Record<string, number> = {};
    for (const x of counts) if (x.poll_id === r.id) c[x.option_id] = x.n;
    return {
      ...r,
      counts: c,
      total: Object.values(c).reduce((a, b) => a + b, 0),
      voters: voters.find((v) => v.poll_id === r.id)?.n ?? 0,
      myVotes: mine.filter((m) => m.poll_id === r.id).map((m) => m.option_id),
    };
  });
}

/** SQL condition: the user (alias u) is an eligible active fan (not admin/inactive-fan). */
const isEligibleFanSql = () => sql`
  u.fan_active = true
  and exists (select 1 from user_roles f where f.user_id = u.id and f.role_key = 'fan')
  and not exists (
    select 1 from user_roles sa
    join roles r on r.key = sa.role_key
    where sa.user_id = u.id and (sa.role_key in ('owner','super_admin','admin') or r.rank >= 80)
  )`;

export async function fanLeaderboard(period: "week" | "month" | "all", limit = 50) {
  if (period === "all")
    return sql<{ user_id: string; display_name: string; avatar_url: string | null; xp: number }[]>`
      select u.id as user_id, u.display_name, u.avatar_url, u.xp from users u
      where u.status = 'active' and u.xp > 0 and ${isEligibleFanSql()} order by u.xp desc limit ${limit}`;
  const since = period === "week" ? sql`now() - interval '7 days'` : sql`now() - interval '30 days'`;
  return sql<{ user_id: string; display_name: string; avatar_url: string | null; xp: number }[]>`
    select u.id as user_id, u.display_name, u.avatar_url, sum(e.amount)::int as xp
    from xp_events e join users u on u.id = e.user_id
    where e.created_at >= ${since} and u.status = 'active' and ${isEligibleFanSql()}
    group by u.id having sum(e.amount) > 0 order by xp desc limit ${limit}`;
}

export type FanLevelRow = { name: string; xp: number; next: number | null; fans: number };

/** How many eligible fans sit in each level (site admins & non-fan accounts excluded). */
export async function fanLevelDistribution(levels: { name: string; xp?: number; min_xp?: number }[]) {
  const sorted = [...levels]
    .map((l) => ({ name: l.name, xp: l.xp ?? l.min_xp ?? 0 }))
    .sort((a, b) => a.xp - b.xp);
  const xps = await sql<{ xp: number }[]>`select u.xp from users u where u.status = 'active' and ${isEligibleFanSql()}`;
  const rows: FanLevelRow[] = sorted.map((l, i) => ({ name: l.name, xp: l.xp, next: sorted[i + 1]?.xp ?? null, fans: 0 }));
  for (const { xp } of xps) {
    let idx = 0;
    for (let i = 0; i < sorted.length; i++) if (xp >= sorted[i].xp) idx = i;
    if (rows[idx]) rows[idx].fans++;
  }
  return { rows, total: xps.length };
}

export async function comingSoon(kind: "tournament" | "scrim" | "giveaway") {
  return sql<{ id: string; title: string; description: string; banner_url: string | null; rules: string; prizes: string; eligibility: string; event_at: Date | null; registrations_open: boolean }[]>`
    select id, title, description, banner_url, rules, prizes, eligibility, event_at, registrations_open
    from events where kind = ${kind} and status = 'published' order by event_at asc nulls last, created_at desc`;
}

export async function userTeams(userId: string) {
  return sql<{ id: string; name: string; team_type: string; roster: string; game_role: string | null; logo_url: string | null; manager_id: string | null; captain_id: string | null }[]>`
    select t.id, t.name, t.team_type, tm.roster, tm.game_role, t.logo_url, t.manager_id, t.captain_id
    from team_members tm join teams t on t.id = tm.team_id where tm.user_id = ${userId} and t.active order by t.name`;
}

export async function managedTeamIds(userId: string) {
  const r = await sql<{ id: string }[]>`select id from teams where manager_id = ${userId} or captain_id = ${userId}`;
  return r.map((x) => x.id);
}
