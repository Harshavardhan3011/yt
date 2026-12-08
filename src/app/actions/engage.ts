"use server";
import { sql } from "@/lib/db";
import { actor, DENIED, fail, ok, type R } from "@/lib/action";
import { audit } from "@/lib/audit";
import { invalidate } from "@/lib/cache";
import { awardFor, awardXp, isEligibleFanId } from "@/lib/xp";
import { createBroadcast, notifyUsers, retryFailedPush, CATEGORIES, type Audience, type Category } from "@/lib/notify";
import { maybeUpload } from "@/lib/storage";
import { setSetting, type Level, type XpConfig } from "@/lib/settings";
import { SITE_ADMIN_ROLES } from "@/lib/auth/roles";
import { intOrNull, str } from "@/lib/utils";

const istDate = (v: string) => (v ? new Date(`${v}+05:30`) : null);

// ───────────────────────── polls ─────────────────────────

export async function savePoll(_: R, form: FormData): Promise<R> {
  const a = await actor("polls.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const question = str(form.get("question")).slice(0, 200);
  if (!question) return fail("Question is required.");
  const labels = str(form.get("options")).split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 12);
  if (labels.length < 2) return fail("Add at least 2 options (one per line).");
  const visibility = ["public", "guild", "team"].includes(str(form.get("visibility"))) ? str(form.get("visibility")) : "public";
  const teamId = visibility === "team" ? str(form.get("team_id")) || null : null;
  if (visibility === "team" && !teamId) return fail("Pick the squad for a squad-only poll.");
  const startsAt = istDate(str(form.get("starts_at"))) ?? new Date();
  const endsAt = istDate(str(form.get("ends_at")));
  if (endsAt && endsAt <= startsAt) return fail("End time must be after the start.");
  const status = str(form.get("status")) === "draft" ? "draft" : "open";
  if (id) {
    const voted = (await sql<{ n: number }[]>`select count(*)::int as n from poll_votes where poll_id = ${id}`)[0].n;
    const prev = (await sql<{ options: { id: string; label: string }[] }[]>`select options from polls where id = ${id}`)[0];
    if (!prev) return fail("Poll not found.");
    // once votes exist, options keep their ids (labels may be corrected, none removed)
    if (voted && labels.length < prev.options.length) return fail("This poll has votes — you can rename or add options but not remove them.");
    const options = labels.map((label, i) => ({ id: prev.options[i]?.id ?? `o${i + 1}`, label }));
    await sql`update polls set question = ${question}, description = ${str(form.get("description"))}, options = ${sql.json(options)}, multi = ${form.get("multi") === "on"},
              anonymous = ${form.get("anonymous") === "on"}, visibility = ${visibility}, team_id = ${teamId}, starts_at = ${startsAt}, ends_at = ${endsAt}, status = ${status} where id = ${id}`;
  } else {
    const options = labels.map((label, i) => ({ id: `o${i + 1}`, label }));
    await sql`insert into polls (question, description, options, multi, anonymous, visibility, team_id, starts_at, ends_at, status, announced, created_by)
              values (${question}, ${str(form.get("description"))}, ${sql.json(options)}, ${form.get("multi") === "on"}, ${form.get("anonymous") === "on"},
                      ${visibility}, ${teamId}, ${startsAt}, ${endsAt}, ${status}, ${form.get("announce") !== "on"}, ${a.id})`;
  }
  await audit(a.id, id ? "polls.update" : "polls.create", id || question);
  invalidate("data:");
  return ok(id ? "Poll updated." : startsAt > new Date() ? "Poll scheduled." : "Poll is live.");
}

export async function pollAction(_: R, form: FormData): Promise<R> {
  const a = await actor("polls.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const op = str(form.get("op"));
  if (op === "close") await sql`update polls set status = 'closed', ends_at = coalesce(ends_at, now()) where id = ${id}`;
  else if (op === "reopen") await sql`update polls set status = 'open', ends_at = null where id = ${id}`;
  else if (op === "delete") await sql`delete from polls where id = ${id}`;
  else return fail("Unknown action.");
  await audit(a.id, `polls.${op}`, id);
  invalidate("data:");
  return ok("Done.");
}

// ───────────────────────── XP, levels, badges ─────────────────────────

export async function saveXpConfig(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const keys: (keyof XpConfig)[] = ["daily_login", "streak_3", "streak_7", "poll_vote", "approved_post", "approved_fanart", "event_participation"];
  const next = Object.fromEntries(keys.map((k) => [k, Math.max(0, Math.min(10000, intOrNull(form.get(k)) ?? 0))])) as XpConfig;
  await setSetting("xp", next);
  if (form.has("levels")) {
    const levels: Level[] = str(form.get("levels"))
      .split("\n")
      .map((l) => l.split("|").map((s) => s.trim()))
      .filter((p) => p[0] && /^\d+$/.test(p[1] ?? ""))
      .map(([name, xp]) => ({ name: name.slice(0, 30), xp: parseInt(xp, 10) }))
      .sort((x, y) => x.xp - y.xp);
    if (!levels.length || levels[0].xp !== 0) return fail("Levels: one per line as “Name | XP”, the first must start at 0.");
    await setSetting("levels", levels);
  }
  await audit(a.id, "xp.config");
  invalidate("settings:");
  invalidate("levels:");
  return ok("XP rules saved.");
}

async function findUser(q: string) {
  const v = q.trim().toLowerCase();
  if (/^[0-9a-f-]{36}$/i.test(v)) {
    return (await sql<{ id: string; display_name: string }[]>`select id, display_name from users where id = ${v}::uuid limit 1`)[0];
  }
  return (await sql<{ id: string; display_name: string }[]>`
    select id, display_name from users where email = ${v} or username = ${v} or ff_uid = ${v.replace(/\s/g, "")} limit 1`)[0];
}

export async function adjustXp(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const u = await findUser(str(form.get("who")));
  if (!u) return fail("No user with that ID, email, username or UID.");
  if (!(await isEligibleFanId(u.id))) {
    return fail("Administrative and inactive fan accounts cannot receive or hold Fan XP progression.");
  }
  const amount = intOrNull(form.get("amount"));
  if (!amount) return fail("Enter a non-zero amount (negative to remove).");
  const note = str(form.get("note")).slice(0, 200);
  if (!note) return fail("Add a reason — it's shown in the user's XP history and audit log.");
  const applied = await awardXp(u.id, "manual", amount, { note, grantedBy: a.id });
  if (!applied) return fail("Could not apply XP change to this account.");
  await audit(a.id, "xp.adjust", u.id, { amount, note });
  if (amount > 0) await notifyUsers([u.id], "rewards", `+${amount} XP`, note, "/dashboard/rewards");
  invalidate("data:");
  return ok(`${amount > 0 ? "Gave" : "Removed"} ${Math.abs(amount)} XP ${amount > 0 ? "to" : "from"} ${u.display_name}.`);
}

export async function saveBadge(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const name = str(form.get("name")).slice(0, 40);
  if (!name) return fail("Badge name is required.");
  const fields = { name, description: str(form.get("description")).slice(0, 200), icon: str(form.get("icon")) || "award", color: /^#[0-9a-f]{6}$/i.test(str(form.get("color"))) ? str(form.get("color")) : "#ff6a1a" };
  if (id) await sql`update badges set ${sql(fields)} where id = ${id}`;
  else await sql`insert into badges ${sql({ ...fields, key: name.toLowerCase().replace(/[^a-z0-9]+/g, "_") + "_" + Date.now().toString(36) })}`;
  return ok("Badge saved.");
}

export async function grantBadge(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const u = await findUser(str(form.get("who")));
  if (!u) return fail("No user with that ID, email, username or UID.");
  const targetAdmin = await sql`
    select 1 from user_roles where user_id = ${u.id} and role_key = any(${[...SITE_ADMIN_ROLES]})`;
  if (targetAdmin.length) return fail("Administrative accounts receive role badges rather than fan badges.");
  const badge = (await sql<{ id: string; name: string }[]>`select id, name from badges where id = ${str(form.get("badge_id"))}`)[0];
  if (!badge) return fail("Pick a badge.");
  if (str(form.get("op")) === "revoke") {
    await sql`delete from user_badges where user_id = ${u.id} and badge_id = ${badge.id}`;
    return ok(`Removed “${badge.name}” from ${u.display_name}.`);
  }
  const r = await sql`insert into user_badges (user_id, badge_id, granted_by) values (${u.id}, ${badge.id}, ${a.id}) on conflict do nothing returning user_id`;
  if (!r.length) return fail(`${u.display_name} already has this badge.`);
  await notifyUsers([u.id], "rewards", "New badge unlocked", `You earned the “${badge.name}” badge!`, "/dashboard/rewards");
  await audit(a.id, "badges.grant", u.id, { badge: badge.name });
  return ok(`Gave “${badge.name}” to ${u.display_name}.`);
}

export async function deleteBadge(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  await sql`delete from badges where id = ${str(form.get("id"))}`;
  return ok("Badge deleted.");
}

// ───────────────────────── rewards ─────────────────────────

export async function saveReward(_: R, form: FormData): Promise<R> {
  const a = await actor("rewards.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const title = str(form.get("title")).slice(0, 120);
  if (!title) return fail("Title is required.");
  const status = str(form.get("status"));
  if (!["draft", "scheduled", "published", "unpublished", "archived"].includes(status)) return fail("Pick a status.");
  const publishAt = istDate(str(form.get("publish_at")));
  if (status === "scheduled" && !publishAt) return fail("Pick a publish time.");
  const prev = id ? (await sql<{ image_url: string | null }[]>`select image_url from rewards where id = ${id}`)[0] : null;
  let image = prev?.image_url ?? null;
  try {
    image = await maybeUpload(form, "image", "rewards", image, { maxMB: 5, kinds: ["image"] });
  } catch (e: any) {
    return fail(e.message);
  }
  const minLevelIdRaw = str(form.get("min_level_id"));
  const minLevelId = /^[0-9a-f-]{36}$/i.test(minLevelIdRaw) ? minLevelIdRaw : null;
  let minLevelXp = Math.max(0, intOrNull(form.get("min_level_xp")) ?? 0);
  if (minLevelId) {
    const lv = (await sql<{ min_xp: number }[]>`select min_xp from fan_levels where id = ${minLevelId}`)[0];
    if (lv) minLevelXp = lv.min_xp;
  }
  const fields = {
    title,
    description: str(form.get("description")).slice(0, 1000),
    image_url: image,
    min_level_xp: minLevelXp,
    min_level_id: minLevelId,
    stock: intOrNull(form.get("stock")),
    status,
    publish_at: status === "scheduled" ? publishAt : null,
  };
  if (id) await sql`update rewards set ${sql(fields)} where id = ${id}`;
  else await sql`insert into rewards ${sql(fields)}`;
  await audit(a.id, "rewards.save", id || title);
  return ok("Reward saved.");
}

export async function reviewClaim(_: R, form: FormData): Promise<R> {
  const a = await actor("rewards.manage");
  if (!a) return DENIED;
  const decision = str(form.get("decision")) === "approved" ? "approved" : "rejected";
  const c = (await sql<{ user_id: string; title: string }[]>`
    update reward_claims rc set status = ${decision}, note = ${str(form.get("note")) || null}, reviewed_by = ${a.id}
    from rewards r where rc.id = ${str(form.get("id"))} and r.id = rc.reward_id returning rc.user_id, r.title`)[0];
  if (!c) return fail("Claim not found.");
  await notifyUsers([c.user_id], "rewards", `Reward claim ${decision}`, `“${c.title}” — ${decision === "approved" ? "the team will contact you to deliver it." : str(form.get("note")) || "not approved this time."}`, "/dashboard/rewards");
  await audit(a.id, `rewards.claim_${decision}`, str(form.get("id")));
  return ok(`Claim ${decision}.`);
}

export async function deleteReward(_: R, form: FormData): Promise<R> {
  const a = await actor("rewards.manage");
  if (!a) return DENIED;
  await sql`delete from rewards where id = ${str(form.get("id"))}`;
  return ok("Reward deleted.");
}

// ───────────────────────── giveaways / tournaments / scrims ─────────────────────────

export async function saveEvent(_: R, form: FormData): Promise<R> {
  const a = await actor("events.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const kind = str(form.get("kind"));
  if (!["tournament", "scrim", "giveaway"].includes(kind)) return fail("Pick a type.");
  const title = str(form.get("title")).slice(0, 160);
  if (!title) return fail("Title is required.");
  const status = str(form.get("status"));
  if (!["draft", "scheduled", "published", "unpublished", "archived"].includes(status)) return fail("Pick a status.");
  const publishAt = istDate(str(form.get("publish_at")));
  if (status === "scheduled" && !publishAt) return fail("Pick a publish time.");
  const prev = id ? (await sql<{ banner_url: string | null }[]>`select banner_url from events where id = ${id}`)[0] : null;
  let banner = prev?.banner_url ?? null;
  try {
    banner = await maybeUpload(form, "banner", "events", banner, { maxMB: 6, kinds: ["image"] });
  } catch (e: any) {
    return fail(e.message);
  }
  const fields = {
    kind, title, banner_url: banner,
    description: str(form.get("description")).slice(0, 5000), rules: str(form.get("rules")).slice(0, 10000),
    prizes: str(form.get("prizes")).slice(0, 3000), eligibility: str(form.get("eligibility")).slice(0, 3000),
    event_at: istDate(str(form.get("event_at"))), status, publish_at: status === "scheduled" ? publishAt : null,
    registrations_open: form.get("registrations_open") === "on",
  };
  if (id) await sql`update events set ${sql(fields)}, updated_at = now() where id = ${id}`;
  else await sql`insert into events ${sql({ ...fields, created_by: a.id })}`;
  await audit(a.id, "events.save", id || title, { kind, status });
  return ok("Saved.");
}

export async function eventEntryAction(_: R, form: FormData): Promise<R> {
  const a = await actor("events.manage");
  if (!a) return DENIED;
  const status = str(form.get("status"));
  if (!["pending", "approved", "rejected", "winner"].includes(status)) return fail("Bad status.");
  const entryId = str(form.get("id"));
  const e = (await sql<{ user_id: string | null; title: string }[]>`
    update event_entries en set status = ${status} from events ev where en.id = ${entryId} and ev.id = en.event_id returning en.user_id, ev.title`)[0];
  if (e?.user_id && status === "winner") {
    await notifyUsers([e.user_id], "giveaway", "You won! 🎉", `You're a winner in “${e.title}”. The team will contact you.`, "/dashboard");
    await sql`insert into user_badges (user_id, badge_id, granted_by) select ${e.user_id}, id, ${a.id} from badges where key = 'giveaway_winner' on conflict do nothing`;
  }
  if (e?.user_id && (status === "approved" || status === "winner")) await awardFor(e.user_id, "event_participation", entryId);
  return ok("Entry updated.");
}

/** Announces an event to everyone who tapped "Notify me" on its coming-soon page (and optionally everyone). */
export async function announceEvent(_: R, form: FormData): Promise<R> {
  const a = await actor(["events.manage", "notifications.send"]);
  if (!a) return DENIED;
  const ev = (await sql<{ id: string; kind: "tournament" | "scrim" | "giveaway"; title: string; description: string; banner_url: string | null }[]>`
    select id, kind, title, description, banner_url from events where id = ${str(form.get("id"))}`)[0];
  if (!ev) return fail("Not found.");
  const topic = ev.kind === "tournament" ? "tournaments" : ev.kind === "scrim" ? "scrims" : "giveaways";
  const subs = await sql<{ user_id: string }[]>`select user_id from notify_me where topic = ${topic} and user_id is not null`;
  const everyone = form.get("everyone") === "on";
  const id = await createBroadcast({
    category: ev.kind, title: ev.title, body: ev.description.slice(0, 180), url: `/${topic}`, image: ev.banner_url,
    audience: everyone ? { type: "all" } : { type: "users", userIds: subs.map((s) => s.user_id) },
    dedupeKey: `event:${ev.id}:${everyone ? "all" : "notify"}`, createdBy: a.id,
  });
  // guests who subscribed to the topic by push only
  if (!everyone) await sql`update push_subscriptions set categories = array(select distinct unnest(coalesce(categories, '{}') || ${[CATEGORIES[ev.kind].pref]}::text[])) where endpoint in (select push_endpoint from notify_me where topic = ${topic} and push_endpoint is not null)`;
  if (!id) return fail("Already announced.");
  return ok(`Announcement queued for ${everyone ? "everyone" : `${subs.length} subscriber(s)`}.`);
}

export async function deleteEvent(_: R, form: FormData): Promise<R> {
  const a = await actor("events.manage");
  if (!a) return DENIED;
  await sql`delete from events where id = ${str(form.get("id"))}`;
  return ok("Deleted.");
}

// ───────────────────────── notification control center ─────────────────────────

export async function composeBroadcast(_: R, form: FormData): Promise<R> {
  const a = await actor("notifications.send");
  if (!a) return DENIED;
  const category = str(form.get("category")) as Category;
  if (!(category in CATEGORIES)) return fail("Pick a category.");
  const title = str(form.get("title")).slice(0, 120);
  if (!title) return fail("Title is required.");
  const channels = form.getAll("channels").map(String).filter((c): c is "site" | "push" | "discord" => ["site", "push", "discord"].includes(c));
  if (!channels.length) return fail("Pick at least one channel.");
  const at = str(form.get("audience"));
  let audience: Audience;
  if (at === "roles") {
    const roles = form.getAll("roles").map(String);
    if (!roles.length) return fail("Pick at least one role.");
    audience = { type: "roles", roles };
  } else if (at === "teams") {
    const teamIds = form.getAll("teams").map(String);
    if (!teamIds.length) return fail("Pick at least one team.");
    audience = { type: "teams", teamIds };
  } else if (["all", "fans", "guild", "staff", "managers"].includes(at)) {
    audience = { type: at as "all" };
  } else return fail("Pick an audience.");
  const url = str(form.get("url"));
  if (url && !url.startsWith("/") && !/^https:\/\//.test(url)) return fail("Link must start with / or https://");
  let image: string | null = str(form.get("image_url")) || null;
  try {
    image = await maybeUpload(form, "image", "notifications", image, { maxMB: 3, kinds: ["image"] });
  } catch (e: any) {
    return fail(e.message);
  }
  const test = str(form.get("mode")) === "test";
  const sendAt = test ? new Date() : istDate(str(form.get("send_at"))) ?? new Date();
  const id = await createBroadcast({ category, title, body: str(form.get("body")).slice(0, 600), url: url || null, image, audience, channels, sendAt, createdBy: a.id, isTest: test });
  await audit(a.id, test ? "notifications.test" : "notifications.compose", id, { category, audience: at });
  return ok(test ? "Test sent to you only (site + push)." : sendAt > new Date(Date.now() + 5000) ? "Scheduled." : "Queued — delivering now.");
}

export async function broadcastAction(_: R, form: FormData): Promise<R> {
  const a = await actor("notifications.send");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const op = str(form.get("op"));
  if (op === "cancel") {
    const r = await sql`update broadcasts set status = 'cancelled' where id = ${id} and status = 'scheduled' returning id`;
    if (!r.length) return fail("Only scheduled notifications can be cancelled.");
    await audit(a.id, "notifications.cancel", id);
    return ok("Cancelled.");
  }
  if (op === "retry") {
    const n = await retryFailedPush(id);
    await sql`update discord_outbox set status = 'pending', attempts = 0 where broadcast_id = ${id} and status = 'failed'`;
    const failed = await sql`update broadcasts set status = 'scheduled', send_at = now() where id = ${id} and status = 'failed' returning id`;
    return ok(`Retried: ${n} push deliveries recovered${failed.length ? ", broadcast re-queued" : ""}. Failed Discord posts re-queued.`);
  }
  return fail("Unknown action.");
}

// ───────────────────────── moderation ─────────────────────────

export async function resolveReport(_: R, form: FormData): Promise<R> {
  const a = await actor("community.moderate");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const op = str(form.get("op"));
  const rep = (await sql<{ target_type: string; target_id: string }[]>`select target_type, target_id from reports where id = ${id}`)[0];
  if (!rep) return fail("Report not found.");
  if (op === "remove") {
    if (rep.target_type === "post") await sql`update posts set status = 'removed' where id = ${rep.target_id}`;
    if (rep.target_type === "comment") await sql`update comments set status = 'removed' where id = ${rep.target_id}`;
  }
  await sql`update reports set status = ${op === "dismiss" ? "dismissed" : "resolved"}, resolution = ${op}, resolved_by = ${a.id} where id = ${id}`;
  await audit(a.id, `moderation.report_${op}`, id);
  invalidate("data:");
  return ok(op === "remove" ? "Content removed." : "Report closed.");
}

export async function moderate(_: R, form: FormData): Promise<R> {
  const a = await actor("community.moderate");
  if (!a) return DENIED;
  const { moderatePost } = await import("./community");
  const op = str(form.get("op")) as "approve" | "reject" | "pin" | "unpin" | "feature" | "remove";
  const r = await moderatePost(str(form.get("id")), op);
  if (r && "error" in r && r.error) return fail(r.error);
  return ok("Done.");
}
