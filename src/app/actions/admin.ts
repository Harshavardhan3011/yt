"use server";
import { sql } from "@/lib/db";
import { actor, DENIED, fail, ok, type R } from "@/lib/action";
import { hashPassword, tempPassword } from "@/lib/auth/crypto";
import { audit } from "@/lib/audit";
import { invalidate } from "@/lib/cache";
import { CMS_KINDS, CONTENT_STATUSES, ALL_PERMISSIONS } from "@/lib/cms";
import { syncFanEligibility, SITE_ADMIN_ROLES } from "@/lib/auth/access";
import { revokeUserSessions } from "@/lib/auth/session";
import { maybeUpload } from "@/lib/storage";
import { getSetting, setSetting, type Creator, type DiscordConfig, type Features, type Recruitment } from "@/lib/settings";
import { syncChannel, syncPlaylists, syncUploads } from "@/lib/youtube";
import { checkLive } from "@/lib/jobs";
import { intOrNull, str } from "@/lib/utils";

const istDate = (v: string) => (v ? new Date(v.length <= 10 ? `${v}T00:00:00+05:30` : `${v}+05:30`) : null);

// ───────────────────────── CMS ─────────────────────────

export async function saveContent(_: R, form: FormData): Promise<R> {
  const a = await actor("content.manage");
  if (!a) return DENIED;
  const kind = CMS_KINDS.find((k) => k.key === str(form.get("kind")));
  if (!kind) return fail("Unknown content type.");
  const id = str(form.get("id"));
  const title = str(form.get("title")).slice(0, 200);
  if (!title && kind.key !== "legal") return fail("Title is required.");
  const status = str(form.get("status")) as (typeof CONTENT_STATUSES)[number];
  if (!CONTENT_STATUSES.includes(status)) return fail("Pick a status.");
  const publishAt = istDate(str(form.get("publish_at")));
  if (status === "scheduled" && (!publishAt || publishAt < new Date())) return fail("Pick a future publish time for scheduled content.");
  const data: Record<string, string> = {};
  for (const f of kind.fields) {
    const v = str(form.get(`data_${f.key}`));
    if (v) data[f.key] = f.type === "datetime" ? istDate(v)!.toISOString() : v;
  }
  const prev = id ? (await sql<{ media_url: string | null }[]>`select media_url from content_items where id = ${id}`)[0] : null;
  let media = str(form.get("media_url_text")) || prev?.media_url || null;
  try {
    media = await maybeUpload(form, "media", `cms/${kind.key}`, media, { maxMB: kind.media === "file" ? 20 : 10, kinds: kind.media === "file" ? ["image", "pdf"] : ["image", "video"] });
  } catch (e: any) {
    return fail(e.message);
  }
  if (form.get("remove_media") === "on") media = null;
  const row = {
    kind: kind.key,
    title: title || (data.page ? data.page[0].toUpperCase() + data.page.slice(1) : ""),
    body: str(form.get("body")).slice(0, 50000),
    media_url: media,
    data,
    status,
    visibility: ["public", "fans", "guild", "staff"].includes(str(form.get("visibility"))) ? str(form.get("visibility")) : "public",
    pinned: form.get("pinned") === "on",
    sort: intOrNull(form.get("sort")) ?? 0,
    publish_at: status === "scheduled" ? publishAt : null,
  };
  if (id) {
    await sql`update content_items set ${sql(row as never)}, updated_at = now() where id = ${id}`;
  } else {
    await sql`insert into content_items ${sql({ ...row, created_by: a.id } as never)}`;
  }
  await audit(a.id, `content.${id ? "update" : "create"}`, id || kind.key, { status });
  invalidate("content:");
  return ok(id ? "Saved." : status === "published" ? "Published." : "Saved.");
}

export async function setContentStatus(_: R, form: FormData): Promise<R> {
  const a = await actor("content.manage");
  if (!a) return DENIED;
  const status = str(form.get("status"));
  if (!CONTENT_STATUSES.includes(status as never)) return fail("Bad status.");
  await sql`update content_items set status = ${status}, updated_at = now() where id = ${str(form.get("id"))}`;
  await audit(a.id, `content.${status}`, str(form.get("id")));
  invalidate("content:");
  return ok(`Marked ${status}.`);
}

export async function deleteContent(_: R, form: FormData): Promise<R> {
  const a = await actor("content.manage");
  if (!a) return DENIED;
  await sql`delete from content_items where id = ${str(form.get("id"))}`;
  await audit(a.id, "content.delete", str(form.get("id")));
  invalidate("content:");
  return ok("Deleted.");
}

// ───────────────────────── videos ─────────────────────────

export async function updateVideo(_: R, form: FormData): Promise<R> {
  const a = await actor("content.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const cats = str(form.get("categories")).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10);
  await sql`update yt_videos set featured = ${form.get("featured") === "on"}, hidden = ${form.get("hidden") === "on"},
            categories = ${cats}, categories_locked = ${cats.length > 0} where id = ${id}`;
  await audit(a.id, "videos.update", id);
  invalidate("yt:");
  return ok("Video updated.");
}

export async function syncYoutubeNow(_: R): Promise<R> {
  const a = await actor(["content.manage", "integrations.view"]);
  if (!a) return DENIED;
  try {
    await syncChannel();
    await syncUploads();
    await syncPlaylists();
    await checkLive();
  } catch (e: any) {
    return fail(`Sync failed: ${e.message}`);
  }
  invalidate("yt:");
  await audit(a.id, "youtube.sync");
  return ok("YouTube data refreshed.");
}

// ───────────────────────── users & roles ─────────────────────────

async function rankOfUser(id: string) {
  const r = await sql<{ rank: number }[]>`select coalesce(max(r.rank),0)::int as rank from user_roles ur join roles r on r.key = ur.role_key where ur.user_id = ${id}`;
  return r[0]?.rank ?? 0;
}
function isOwner(a: { roles: string[] }) {
  return a.roles.includes("owner");
}

export async function setUserRoles(_: R, form: FormData): Promise<R> {
  const a = await actor("users.manage");
  if (!a) return DENIED;
  const id = str(form.get("user_id"));
  if (id === a.id) return fail("You can't change your own roles.");
  if (!isOwner(a) && (await rankOfUser(id)) >= a.rank) return fail("You can't modify a user with an equal or higher role.");
  const wanted = [...new Set(form.getAll("roles").map(String))];
  const all = await sql<{ key: string; rank: number }[]>`select key, rank from roles`;
  const grantable = all.filter((r) => (isOwner(a) ? r.key !== "owner" : r.rank < a.rank)).map((r) => r.key);
  const bad = wanted.filter((k) => !grantable.includes(k));
  if (bad.length) return fail(`You can't grant: ${bad.join(", ")}`);
  const isWantedAdmin = wanted.some((r) => (SITE_ADMIN_ROLES as readonly string[]).includes(r));
  await sql.begin(async (tx) => {
    await tx`delete from user_roles where user_id = ${id} and role_key = any(${grantable})`;
    for (const k of wanted) {
      if (k === "fan" && isWantedAdmin) continue;
      await tx`insert into user_roles (user_id, role_key, granted_by) values (${id}, ${k}, ${a.id}) on conflict do nothing`;
    }
    const curRoles = await tx<{ role_key: string; rank: number }[]>`
      select ur.role_key, r.rank from user_roles ur join roles r on r.key = ur.role_key where ur.user_id = ${id}`;
    if (!curRoles.length) {
      await tx`insert into user_roles (user_id, role_key) values (${id}, 'fan') on conflict do nothing`;
    }
    const promotedAdmin = curRoles.some((r) => (SITE_ADMIN_ROLES as readonly string[]).includes(r.role_key) || r.rank >= 80);
    if (promotedAdmin) {
      await syncFanEligibility(id, tx, "Promoted to administrative role");
    } else if (wanted.includes("fan")) {
      await tx`update users set fan_active = true, fan_deactivated_at = null, fan_deactivated_reason = null where id = ${id}`;
    } else {
      await tx`update users set fan_active = false, fan_deactivated_reason = 'Non-fan role classification' where id = ${id} and fan_active = true`;
    }
  });
  await audit(a.id, "roles.assign", id, { roles: wanted });
  invalidate("data:");
  return ok("Roles updated.");
}

export async function adminUserAction(_: R, form: FormData): Promise<R> {
  const a = await actor("users.manage");
  if (!a) return DENIED;
  const id = str(form.get("user_id"));
  const op = str(form.get("op"));
  if (id === a.id) return fail("Use your own Security page for your account.");
  if (!isOwner(a) && (await rankOfUser(id)) >= a.rank) return fail("You can't modify a user with an equal or higher role.");
  if ((await sql`select 1 from user_roles where user_id = ${id} and role_key = 'owner'`).length) return fail("The owner account can't be changed here.");
  switch (op) {
    case "suspend":
    case "deactivate":
    case "activate": {
      const status = op === "activate" ? "active" : op === "suspend" ? "suspended" : "deactivated";
      await sql`update users set status = ${status} where id = ${id}`;
      if (status !== "active") await revokeUserSessions(id, `account_${status}`);
      await audit(a.id, `users.${op}`, id);
      return ok(`User ${status}.`);
    }
    case "reset_password": {
      const pw = tempPassword();
      const r = await sql<{ ff_uid: string | null }[]>`update users set password_hash = ${await hashPassword(pw)}, must_change_password = true where id = ${id} returning ff_uid`;
      await revokeUserSessions(id, "admin_password_reset");
      await audit(a.id, "users.reset_password", id);
      return ok("Temporary password created. Share it privately — shown once.", { uid: r[0]?.ff_uid, password: pw });
    }
    case "reset_2fa": {
      await sql`update users set totp_enabled = false, totp_secret = null where id = ${id}`;
      await sql`delete from recovery_codes where user_id = ${id}`;
      await revokeUserSessions(id, "admin_2fa_reset");
      await audit(a.id, "users.reset_2fa", id);
      return ok("2FA reset. They'll set it up again on next login if their role requires it.");
    }
    case "signout": {
      await revokeUserSessions(id, "admin_signout");
      await audit(a.id, "users.signout", id);
      return ok("Signed out everywhere.");
    }
  }
  return fail("Unknown action.");
}

export async function saveRole(_: R, form: FormData): Promise<R> {
  const a = await actor("roles.manage");
  if (!a) return DENIED;
  const key = str(form.get("key")).toLowerCase();
  const existing = (await sql<{ key: string; rank: number; is_system: boolean }[]>`select key, rank, is_system from roles where key = ${key}`)[0];
  if (key === "owner") return fail("The owner role can't be edited.");
  if (existing && !isOwner(a) && existing.rank >= a.rank) return fail("You can't edit a role at or above your own.");
  const rank = Math.min(intOrNull(form.get("rank")) ?? existing?.rank ?? 15, 99);
  if (!isOwner(a) && rank >= a.rank) return fail("Rank must be below your own.");
  const known = new Set(ALL_PERMISSIONS.map((p) => p.key));
  const perms = form.getAll("permissions").map(String).filter((p) => known.has(p));
  if (!isOwner(a)) {
    const missing = perms.filter((p) => !a.permissions.includes(p) && !a.permissions.includes("*"));
    if (missing.length) return fail(`You can't grant permissions you don't have: ${missing.join(", ")}`);
  }
  const name = str(form.get("name")).slice(0, 40) || key;
  const requires2fa = form.get("requires_2fa") === "on";
  if (existing) {
    await sql`update roles set name = ${name}, rank = ${existing.is_system ? existing.rank : rank}, permissions = ${perms}, requires_2fa = ${requires2fa} where key = ${key}`;
  } else {
    if (!/^[a-z][a-z0-9_]{2,30}$/.test(key)) return fail("Role key: lowercase letters, numbers, underscore.");
    await sql`insert into roles (key, name, rank, permissions, requires_2fa, is_system) values (${key}, ${name}, ${rank}, ${perms}, ${requires2fa}, false)`;
  }
  await audit(a.id, "roles.save", key, { perms });
  return ok("Role saved.");
}

export async function deleteRole(_: R, form: FormData): Promise<R> {
  const a = await actor("roles.manage");
  if (!a) return DENIED;
  const key = str(form.get("key"));
  const existing = (await sql<{ key: string; rank: number; is_system: boolean }[]>`select key, rank, is_system from roles where key = ${key}`)[0];
  if (!existing) return fail("Role not found.");
  if (existing.is_system) return fail("System roles can't be deleted.");
  if (!isOwner(a) && existing.rank >= a.rank) return fail("You can't delete a role at or above your own.");
  const r = await sql`delete from roles where key = ${key} and not is_system returning key`;
  if (!r.length) return fail("System roles can't be deleted.");
  await audit(a.id, "roles.delete", key);
  return ok("Role deleted.");
}

// ───────────────────────── settings ─────────────────────────

const FEATURE_KEYS: (keyof Features)[] = ["recruitment", "community", "polls", "fan_xp", "rewards", "web_push", "discord", "tournaments", "scrims", "giveaways", "maintenance", "fan_posts_need_approval"];

export async function saveFeatures(_: R, form: FormData): Promise<R> {
  const a = await actor("site.settings");
  if (!a) return DENIED;
  const cur = await getSetting("features");
  const next = { ...cur } as Features;
  for (const k of FEATURE_KEYS) (next as Record<string, unknown>)[k] = form.get(k) === "on";
  const shot = str(form.get("application_screenshot"));
  next.application_screenshot = (["off", "optional", "required"].includes(shot) ? shot : "optional") as Features["application_screenshot"];
  await setSetting("features", next);
  await audit(a.id, "settings.features", null, next);
  return ok("Feature toggles saved.");
}

export async function saveCreator(_: R, form: FormData): Promise<R> {
  const a = await actor(["site.settings", "content.manage"]);
  if (!a) return DENIED;
  const keys: (keyof Creator)[] = ["name", "tagline", "intro", "journey", "streaming_journey", "gameplay", "business_email", "collab_info", "sponsor_info", "contact_email"];
  const next = {} as Creator;
  for (const k of keys) (next as Record<string, unknown>)[k] = str(form.get(k)).slice(0, 5000);
  next.categories = str(form.get("categories")).split(",").map((s) => s.trim()).filter(Boolean);
  await setSetting("creator", next);
  await audit(a.id, "settings.creator");
  return ok("Creator profile saved.");
}

export async function saveLists(_: R, form: FormData): Promise<R> {
  const a = await actor(["site.settings", "guild.manage"]);
  if (!a) return DENIED;
  const lines = (k: string) => str(form.get(k)).split("\n").map((s) => s.trim()).filter(Boolean);
  const rec: Recruitment = { roles: lines("roles"), play_styles: lines("play_styles"), ranks: lines("ranks"), min_level: intOrNull(form.get("min_level")) ?? 0 };
  if (!rec.roles.length || !rec.ranks.length) return fail("Roles and ranks can't be empty.");
  await setSetting("recruitment", rec);
  const types = lines("team_types");
  if (types.length) await setSetting("team_types", types);
  return ok("Saved.");
}

export async function saveDiscord(_: R, form: FormData): Promise<R> {
  const a = await actor(["site.settings", "discord.manage"]);
  if (!a) return DENIED;
  const pick = (prefix: string, keys: string[]) => Object.fromEntries(keys.map((k) => [k, str(form.get(`${prefix}_${k}`)).replace(/\D/g, "")]));
  const next: DiscordConfig = {
    channels: pick("ch", ["live", "videos", "announcements", "guild", "events", "polls"]),
    roles: pick("role", ["notify", "live_ping", "fan", "guild_member", "squad_leader", "team_manager", "co_leader", "guild_leader", "moderator"]),
    stat_channels: pick("stat", ["subscribers", "live_viewers", "live_status", "videos", "guild_members"]),
  };
  await setSetting("discord", next);
  await audit(a.id, "settings.discord");
  return ok("Discord settings saved. The bot picks them up within a minute.");
}

// ───────────────────────── inbox ─────────────────────────

export async function updateContact(_: R, form: FormData): Promise<R> {
  const a = await actor("submissions.review");
  if (!a) return DENIED;
  const status = str(form.get("status"));
  if (!["new", "in_progress", "responded", "closed"].includes(status)) return fail("Bad status.");
  await sql`update contact_messages set status = ${status}, response = coalesce(nullif(${str(form.get("response"))}, ''), response), responded_by = ${a.id} where id = ${str(form.get("id"))}`;
  return ok("Updated.");
}

export async function runLiveCheck(_: R): Promise<R> {
  const a = await actor("integrations.view");
  if (!a) return DENIED;
  try {
    await checkLive();
  } catch (e: any) {
    return fail(e.message);
  }
  return ok("Live status checked.");
}
