"use server";
import { sql } from "@/lib/db";
import { actor, fail, ok, type R } from "@/lib/action";
import { PREF_KEYS, createBroadcast } from "@/lib/notify";
import { isAdminUser, isFanEligible } from "@/lib/auth/roles";
import { maybeUpload, uploadFile } from "@/lib/storage";
import { audit, rateLimit } from "@/lib/audit";
import { getSetting } from "@/lib/settings";
import { intOrNull, str } from "@/lib/utils";
import { invalidate } from "@/lib/cache";
import { isGuildmate } from "@/lib/dash-nav";
import { cleanStats } from "@/lib/player";

const NEED_LOGIN: R = { error: "Please log in again." };

export async function updateProfile(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  const name = str(form.get("display_name")).slice(0, 40);
  const username = str(form.get("username")).toLowerCase();
  if (name.length < 2) return fail("Display name must have at least 2 characters.");
  if (username && !/^[a-z0-9_.]{3,24}$/.test(username)) return fail("Username: 3–24 letters, numbers, _ or .");
  if (username) {
    const taken = await sql`select 1 from users where username = ${username} and id <> ${u.id}`;
    if (taken.length) return fail("That username is taken.");
  }
  let avatar = u.avatar_url;
  try {
    avatar = await maybeUpload(form, "avatar", "avatars", u.avatar_url, { maxMB: 3, kinds: ["image"] });
  } catch (e: any) {
    return fail(e.message);
  }
  if (form.get("remove_avatar") === "on") avatar = null;
  await sql`update users set display_name = ${name}, username = ${username || null}, avatar_url = ${avatar}, updated_at = now() where id = ${u.id}`;
  invalidate("data:");
  return ok("Profile updated.");
}

export async function updatePlayerProfile(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  if (!isGuildmate(u)) return fail("Only guild members have a player profile.");
  const ign = str(form.get("ign")).slice(0, 32);
  if (!ign) return fail("In-game name is required.");
  const roles = form.getAll("game_roles").map(String).slice(0, 6);
  await sql`
    insert into player_profiles (user_id, ign, ff_level, current_rank, highest_rank, game_roles, bio)
    values (${u.id}, ${ign}, ${intOrNull(form.get("ff_level"))}, ${str(form.get("current_rank")) || null}, ${str(form.get("highest_rank")) || null}, ${roles}, ${str(form.get("bio")).slice(0, 400) || null})
    on conflict (user_id) do update set ign = excluded.ign, ff_level = excluded.ff_level, current_rank = excluded.current_rank,
      highest_rank = excluded.highest_rank, game_roles = excluded.game_roles, bio = excluded.bio, updated_at = now()`;
  invalidate("data:");
  return ok("Player profile saved.");
}

/** Rank card + show-off screenshot on the guildmate's public player page. */
export async function updateShowoff(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  if (!isGuildmate(u)) return fail("Only guild members have a player profile.");
  if (!rateLimit(`showoff:${u.id}`, 20, 3600_000)) return fail("Too many changes — try again later.");
  const cur = (await sql<{ showcase_url: string | null }[]>`select showcase_url from player_profiles where user_id = ${u.id}`)[0];
  if (!cur) return fail("Save your player profile first.");
  const stats = cleanStats({
    mode: str(form.get("mode")),
    points: form.get("points"),
    season: str(form.get("season")),
    heroic: form.get("heroic"),
    role: str(form.get("role")),
    role_level: form.get("role_level"),
    likes: form.get("likes"),
    titles: str(form.get("titles")),
    as_of: new Date().toISOString().slice(0, 10),
  });
  let showcase: string | null = cur.showcase_url;
  try {
    showcase = form.get("remove_showcase") === "on" ? null : await maybeUpload(form, "showcase", `guild/showcase/${u.id}`, cur.showcase_url, { maxMB: 6 });
  } catch (e) {
    return fail((e as Error).message);
  }
  await sql`update player_profiles set stats = ${sql.json(stats)}, showcase_url = ${showcase}, updated_at = now() where user_id = ${u.id}`;
  invalidate("data:");
  return ok("Show-off card saved.");
}

const UPDATES_PER_DAY = 3;

/** Daily game update: a short post (+ one screenshot) on the guildmate's player page. */
export async function postGameUpdate(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  if (!isGuildmate(u)) return fail("Only guild members can post game updates.");
  const body = str(form.get("body")).slice(0, 1000);
  const shot = form.get("media");
  const hasShot = shot instanceof File && shot.size > 0;
  if (!body && !hasShot) return fail("Write something or add a screenshot.");
  const today = (await sql<{ n: number }[]>`
    select count(*)::int as n from posts where author_id = ${u.id} and kind = 'update'
      and created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`)[0].n;
  if (today >= UPDATES_PER_DAY) return fail(`You've posted ${UPDATES_PER_DAY} updates today — come back tomorrow!`);
  let media: string[] = [];
  try {
    if (hasShot) media = [await uploadFile(shot, `posts/${u.id}`, { maxMB: 8 })];
  } catch (e) {
    return fail((e as Error).message);
  }
  const visibility = str(form.get("visibility")) === "guild" ? "guild" : "public";
  const features = await getSetting("features");
  // Guild-only updates go straight up; public ones follow the site's fan-post approval rule.
  const status = visibility === "public" && features.fan_posts_need_approval ? "pending" : "published";
  await sql`insert into posts (author_id, kind, body, media_urls, visibility, status) values (${u.id}, 'update', ${body}, ${media}, ${visibility}, ${status})`;
  invalidate("data:");
  return ok(status === "pending" ? "Update sent — it appears publicly after a moderator approves it." : "Update posted! 🔥");
}

export async function removeGameUpdate(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  const id = str(form.get("id"));
  const r = await sql`update posts set status = 'removed' where id = ${id} and author_id = ${u.id} and kind = 'update' returning id`;
  if (!r.length) return fail("Update not found.");
  invalidate("data:");
  return ok("Update removed.");
}

export async function savePrefs(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  const prefs: Record<string, boolean> = {};
  for (const p of PREF_KEYS) prefs[p.key] = form.get(p.key) === "on";
  await sql`update users set notification_prefs = ${sql.json(prefs)} where id = ${u.id}`;
  return ok("Notification preferences saved.");
}

export async function markAllRead(_: R): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  await sql`update notifications set read_at = now() where user_id = ${u.id} and read_at is null`;
  return ok("All caught up.");
}

export async function clearRead(_: R): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  await sql`delete from notifications where user_id = ${u.id} and read_at is not null`;
  return ok("Cleared.");
}

export async function markRead(id: string) {
  const u = await actor();
  if (!u) return;
  await sql`update notifications set read_at = now() where user_id = ${u.id} and id = ${id} and read_at is null`;
}

export async function removePushDevice(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  await sql`delete from push_subscriptions where id = ${str(form.get("id"))} and user_id = ${u.id}`;
  return ok("Device removed.");
}

export async function claimReward(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  if (isAdminUser(u) || !isFanEligible(u)) return fail("Administrative and non-fan accounts cannot claim fan rewards.");
  const features = await getSetting("features");
  if (!features.rewards) return fail("Rewards are paused right now.");
  const id = str(form.get("reward_id"));
  const r = (await sql<{ id: string; title: string; min_level_xp: number; min_level_id: string | null; req_xp: number | null; stock: number | null }[]>`
    select r.id, r.title, r.min_level_xp, r.min_level_id, fl.min_xp as req_xp, r.stock
    from rewards r left join fan_levels fl on fl.id = r.min_level_id and fl.enabled = true
    where r.id = ${id} and r.status = 'published'`)[0];
  if (!r) return fail("This reward is not available.");
  const requiredXp = r.req_xp ?? r.min_level_xp;
  if (u.xp < requiredXp) return fail(`You need ${requiredXp} XP to claim this.`);
  if (r.stock !== null) {
    const used = (await sql<{ n: number }[]>`select count(*)::int as n from reward_claims where reward_id = ${id} and status <> 'rejected'`)[0].n;
    if (used >= r.stock) return fail("Out of stock.");
  }
  const ins = await sql`insert into reward_claims (reward_id, user_id) values (${id}, ${u.id}) on conflict do nothing returning id`;
  if (!ins.length) return fail("You already claimed this reward.");
  await createBroadcast({ category: "rewards", title: "New reward claim", body: `${u.display_name} claimed “${r.title}”.`, url: "/dashboard/admin/rewards", audience: { type: "roles", roles: ["owner", "super_admin", "admin"] }, channels: ["site"] });
  return ok("Claim submitted — the team will review it.");
}

export async function acceptRule(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  await sql`insert into rule_acceptances (item_id, user_id) values (${str(form.get("item_id"))}, ${u.id}) on conflict do nothing`;
  return ok("Accepted.");
}

export async function discordLinkCode(_: R): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  if (!rateLimit(`dlink:${u.id}`, 6, 3600_000)) return fail("Too many codes. Try later.");
  const code = Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
  await sql`delete from discord_link_codes where user_id = ${u.id} or expires_at < now()`;
  await sql`insert into discord_link_codes (code, user_id, expires_at) values (${code}, ${u.id}, now() + interval '10 minutes')`;
  return { ok: true, data: { code } };
}

/** Personal performance submission. Stays pending until a leader verifies it — never counted before approval. */
export async function submitPerformance(_: R, form: FormData): Promise<R> {
  const u = await actor();
  if (!u) return NEED_LOGIN;
  if (!isGuildmate(u)) return fail("Only guild members can submit performance.");
  if (!rateLimit(`perf:${u.id}`, 20, 86400_000)) return fail("Daily submission limit reached.");
  const file = form.get("screenshot");
  if (!(file instanceof File) || !file.size) return fail("Attach the result screenshot as proof.");
  let shot: string;
  try {
    shot = await uploadFile(file, "matches", { maxMB: 6, kinds: ["image"] });
  } catch (e: any) {
    return fail(e.message);
  }
  const kills = Math.max(0, intOrNull(form.get("kills")) ?? 0);
  const placement = intOrNull(form.get("placement"));
  const playedAt = str(form.get("played_at"));
  const [m] = await sql<{ id: string }[]>`
    insert into matches (team_id, title, mode, played_at, placement, won, points, screenshot_url, status, note, submitted_by)
    values (null, ${str(form.get("title")).slice(0, 80) || "Personal match"}, ${str(form.get("mode")) || "Battle Royale"},
            ${playedAt ? new Date(playedAt + "+05:30") : new Date()}, ${placement}, ${placement === 1 || form.get("won") === "on"}, 0,
            ${shot}, 'pending', ${str(form.get("note")).slice(0, 300) || null}, ${u.id}) returning id`;
  await sql`insert into match_players (match_id, user_id, kills, damage, headshots, assists, survival_s, died)
            values (${m.id}, ${u.id}, ${kills}, ${Math.max(0, intOrNull(form.get("damage")) ?? 0)}, ${Math.max(0, intOrNull(form.get("headshots")) ?? 0)},
                    ${Math.max(0, intOrNull(form.get("assists")) ?? 0)}, ${Math.max(0, (intOrNull(form.get("survival_min")) ?? 0) * 60)}, ${!(placement === 1)})`;
  await audit(u.id, "stats.submitted", m.id);
  await createBroadcast({ category: "guild", title: "Performance submission", body: `${u.display_name} submitted a match result for review.`, url: "/dashboard/manage/matches", audience: { type: "roles", roles: ["guild_leader", "co_leader", "admin", "super_admin", "owner"] }, channels: ["site"] });
  return ok("Submitted for verification. It counts once a leader approves it.");
}
