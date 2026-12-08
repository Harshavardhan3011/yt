import webpush from "web-push";
import { sql } from "./db";
import { setKv } from "./settings";

export const CATEGORIES = {
  live: { label: "Live stream started", pref: "live", discord: "live", push: true },
  upcoming: { label: "Upcoming stream", pref: "upcoming", discord: "live", push: true },
  reminder: { label: "Stream reminder", pref: "upcoming", discord: "live", push: true },
  stream_ended: { label: "Stream ended", pref: "live", discord: "live", push: false },
  new_video: { label: "New video", pref: "videos", discord: "videos", push: true },
  new_short: { label: "New Short", pref: "shorts", discord: "videos", push: true },
  announcement: { label: "Announcement", pref: "community", discord: "announcements", push: true },
  community: { label: "Community", pref: "community", discord: "announcements", push: true },
  guild: { label: "Guild update", pref: "guild", discord: "guild", push: true },
  application: { label: "Application status", pref: "guild", discord: "dm", push: true },
  squad: { label: "Squad announcement", pref: "guild", discord: "dm", push: true },
  poll: { label: "New poll", pref: "polls", discord: "polls", push: false },
  giveaway: { label: "Giveaway update", pref: "giveaways", discord: "events", push: true },
  tournament: { label: "Tournament update", pref: "events", discord: "events", push: true },
  scrim: { label: "Scrim update", pref: "events", discord: "events", push: true },
  rewards: { label: "Rewards & badges", pref: "rewards", discord: "none", push: false },
} as const;
export type Category = keyof typeof CATEGORIES;

export const PREF_KEYS: { key: string; label: string; defaultOn: boolean }[] = [
  { key: "live", label: "Live stream starts", defaultOn: true },
  { key: "upcoming", label: "Upcoming streams & reminders", defaultOn: true },
  { key: "videos", label: "New videos", defaultOn: true },
  { key: "shorts", label: "New Shorts", defaultOn: true },
  { key: "guild", label: "Guild updates", defaultOn: true },
  { key: "community", label: "Community announcements", defaultOn: true },
  { key: "polls", label: "Polls & voting", defaultOn: true },
  { key: "giveaways", label: "Giveaway updates", defaultOn: true },
  { key: "events", label: "Tournament & scrim updates", defaultOn: true },
  { key: "rewards", label: "Rewards & badges", defaultOn: true },
];

export type Audience =
  | { type: "all" }
  | { type: "fans" }
  | { type: "guild" }
  | { type: "staff" }
  | { type: "managers" }
  | { type: "teams"; teamIds: string[] }
  | { type: "roles"; roles: string[] }
  | { type: "users"; userIds: string[] };

export type BroadcastInput = {
  category: Category;
  title: string;
  body?: string;
  url?: string | null;
  image?: string | null;
  audience?: Audience;
  channels?: ("site" | "push" | "discord")[];
  sendAt?: Date | null;
  dedupeKey?: string | null;
  createdBy?: string | null;
  isTest?: boolean;
};

/** Queues a notification. Returns null if an identical dedupe key was already queued (no duplicates, ever). */
export async function createBroadcast(b: BroadcastInput) {
  const rows = await sql<{ id: string }[]>`
    insert into broadcasts (category, title, body, url, image, audience, channels, send_at, dedupe_key, created_by, is_test)
    values (${b.category}, ${b.title.slice(0, 200)}, ${(b.body ?? "").slice(0, 1000)}, ${b.url ?? null}, ${b.image ?? null},
            ${sql.json((b.audience ?? { type: "all" }) as never)}, ${b.channels ?? ["site", "push", "discord"]},
            ${b.sendAt ?? new Date()}, ${b.dedupeKey ?? null}, ${b.createdBy ?? null}, ${b.isTest ?? false})
    on conflict (dedupe_key) do nothing returning id`;
  return rows[0]?.id ?? null;
}

const GUILD_ROLES = ["guild_member", "squad_leader", "team_manager", "co_leader", "guild_leader"];

async function audienceUserIds(a: Audience): Promise<string[]> {
  switch (a.type) {
    case "all":
      return (await sql<{ id: string }[]>`select id from users where status = 'active'`).map((r) => r.id);
    case "fans":
      return (
        await sql<{ id: string }[]>`
          select distinct u.id
          from users u
          join user_roles r on r.user_id = u.id
          where u.status = 'active'
            and u.fan_active = true
            and r.role_key = 'fan'
            and not exists (
              select 1 from user_roles sa
              where sa.user_id = u.id and sa.role_key in ('owner', 'super_admin', 'admin')
            )`
      ).map((r) => r.id);
    case "guild":
      return (await sql<{ id: string }[]>`select distinct u.id from users u join user_roles r on r.user_id = u.id where u.status='active' and r.role_key = any(${GUILD_ROLES})`).map((r) => r.id);
    case "staff":
      return (await sql<{ id: string }[]>`select distinct u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.key = ur.role_key where u.status='active' and r.rank >= 60`).map((r) => r.id);
    case "managers":
      return (await sql<{ id: string }[]>`select distinct u.id from users u join user_roles r on r.user_id = u.id where u.status='active' and r.role_key in ('team_manager','squad_leader')`).map((r) => r.id);
    case "teams":
      return (
        await sql<{ id: string }[]>`
          select user_id as id from team_members where team_id = any(${a.teamIds})
          union select manager_id from teams where id = any(${a.teamIds}) and manager_id is not null
          union select captain_id from teams where id = any(${a.teamIds}) and captain_id is not null`
      ).map((r) => r.id);
    case "roles":
      return (await sql<{ id: string }[]>`select distinct u.id from users u join user_roles r on r.user_id = u.id where u.status='active' and r.role_key = any(${a.roles})`).map((r) => r.id);
    case "users":
      return a.userIds;
  }
}

let vapidReady = false;
function initVapid() {
  if (vapidReady) return true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT?.startsWith("mailto:") || process.env.VAPID_SUBJECT?.startsWith("https://") ? process.env.VAPID_SUBJECT : "https://pavanigaming.payxa.in", pub, priv);
  vapidReady = true;
  return true;
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };

export async function sendPush(sub: Sub, payload: object, broadcastId: string | null) {
  if (!initVapid()) return false;
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: "high" });
    await sql`update push_subscriptions set failures = 0, last_success_at = now() where id = ${sub.id}`;
    if (broadcastId) await sql`insert into push_deliveries (broadcast_id, subscription_id, ok, status_code) values (${broadcastId}, ${sub.id}, true, 201)`;
    return true;
  } catch (e: any) {
    const code = e?.statusCode ?? null;
    if (code === 404 || code === 410) {
      await sql`delete from push_subscriptions where id = ${sub.id}`;
    } else {
      await sql`update push_subscriptions set failures = failures + 1 where id = ${sub.id}`;
      if (broadcastId)
        await sql`insert into push_deliveries (broadcast_id, subscription_id, ok, status_code, error) values (${broadcastId}, ${sub.id}, false, ${code}, ${String(e?.body || e?.message || e).slice(0, 300)})`;
    }
    return false;
  }
}

type BroadcastRow = {
  id: string;
  category: Category;
  title: string;
  body: string;
  url: string | null;
  image: string | null;
  audience: Audience;
  channels: string[];
  is_test: boolean;
  created_by: string | null;
};

async function deliver(b: BroadcastRow) {
  const cat = CATEGORIES[b.category] ?? CATEGORIES.announcement;
  const audience: Audience = b.is_test && b.created_by ? { type: "users", userIds: [b.created_by] } : b.audience;
  const userIds = await audienceUserIds(audience);
  const allowed = userIds.length
    ? (
        await sql<{ id: string }[]>`
          select id from users where id = any(${userIds}) and status = 'active'
          and coalesce((notification_prefs ->> ${cat.pref})::boolean, true)`
      ).map((r) => r.id)
    : [];
  const stats = { site: 0, push_ok: 0, push_fail: 0, discord: 0 };

  if (b.channels.includes("site") && allowed.length) {
    await sql`insert into notifications (user_id, broadcast_id, category, title, body, url, image)
              select u, ${b.id}, ${b.category}, ${b.title}, ${b.body}, ${b.url}, ${b.image} from unnest(${allowed}::uuid[]) as u`;
    stats.site = allowed.length;
  }

  if (b.channels.includes("push")) {
    const isPublic = audience.type === "all";
    const subs = await sql<Sub[]>`
      select id, endpoint, p256dh, auth from push_subscriptions
      where (user_id = any(${allowed}::uuid[]))
         ${isPublic ? sql`or (user_id is null and (categories is null or ${cat.pref} = any(categories)))` : sql``}`;
    const payload = { title: b.title, body: b.body, url: b.url || "/", image: b.image, tag: `${b.category}-${b.id}`, category: b.category };
    const results = await Promise.allSettled(subs.map((s) => sendPush(s, payload, b.id)));
    for (const r of results) r.status === "fulfilled" && r.value ? stats.push_ok++ : stats.push_fail++;
    if (subs.length) await setKv("health:push", { ok: stats.push_fail === 0 || stats.push_ok > 0, at: new Date().toISOString(), sent: stats.push_ok, failed: stats.push_fail });
  }

  if (b.channels.includes("discord") && cat.discord !== "none" && !b.is_test) {
    const payload = { category: b.category, title: b.title, body: b.body, url: b.url, image: b.image };
    if (cat.discord === "dm") {
      const linked = await sql<{ discord_id: string }[]>`select discord_id from users where id = any(${allowed}::uuid[]) and discord_id is not null`;
      for (const l of linked) {
        await sql`insert into discord_outbox (broadcast_id, kind, target, payload) values (${b.id}, 'dm', ${l.discord_id}, ${sql.json(payload)})`;
        stats.discord++;
      }
    } else if (audience.type === "all" || audience.type === "guild" || audience.type === "fans") {
      await sql`insert into discord_outbox (broadcast_id, kind, target, payload) values (${b.id}, 'channel', ${cat.discord}, ${sql.json(payload)})`;
      stats.discord = 1;
    }
  }
  return stats;
}

/** Sends every queued broadcast whose time has come. Safe to call concurrently. */
export async function dispatchDue(limit = 10) {
  const due = await sql<BroadcastRow[]>`
    update broadcasts set status = 'sending'
    where id in (select id from broadcasts where status = 'scheduled' and send_at <= now() order by send_at limit ${limit} for update skip locked)
    returning id, category, title, body, url, image, audience, channels, is_test, created_by`;
  for (const b of due) {
    try {
      const stats = await deliver(b);
      await sql`update broadcasts set status = 'sent', sent_at = now(), stats = ${sql.json(stats)} where id = ${b.id}`;
      await setKv("health:last_notification", { at: new Date().toISOString(), id: b.id, title: b.title });
    } catch (e: any) {
      await sql`update broadcasts set status = 'failed', stats = ${sql.json({ error: String(e?.message || e).slice(0, 300) })} where id = ${b.id}`;
    }
  }
  // un-stick anything left in "sending" by a crash
  await sql`update broadcasts set status = 'scheduled' where status = 'sending' and send_at < now() - interval '10 minutes' and sent_at is null`;
  return due.length;
}

/** Retries failed web-push deliveries for one broadcast. */
export async function retryFailedPush(broadcastId: string) {
  const b = (await sql<BroadcastRow[]>`select id, category, title, body, url, image, audience, channels, is_test, created_by from broadcasts where id = ${broadcastId}`)[0];
  if (!b) return 0;
  const failed = await sql<Sub[]>`
    select distinct s.id, s.endpoint, s.p256dh, s.auth from push_deliveries d join push_subscriptions s on s.id = d.subscription_id
    where d.broadcast_id = ${broadcastId} and not d.ok
      and not exists (select 1 from push_deliveries d2 where d2.broadcast_id = d.broadcast_id and d2.subscription_id = d.subscription_id and d2.ok)`;
  let ok = 0;
  for (const s of failed) if (await sendPush(s, { title: b.title, body: b.body, url: b.url || "/", image: b.image, tag: `${b.category}-${b.id}` }, b.id)) ok++;
  return ok;
}

export async function notifyUsers(userIds: string[], category: Category, title: string, body: string, url?: string) {
  if (!userIds.length) return null;
  return createBroadcast({ category, title, body, url, audience: { type: "users", userIds } });
}
