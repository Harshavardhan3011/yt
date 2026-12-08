"use server";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { actor, DENIED, fail, ok, type R } from "@/lib/action";
import { audit } from "@/lib/audit";
import { invalidate } from "@/lib/cache";
import { maybeUpload } from "@/lib/storage";
import { levelFor, setSetting, type Level } from "@/lib/settings";
import { evaluateFanAchievements, isEligibleFanId } from "@/lib/xp";
import { notifyUsers } from "@/lib/notify";
import { intOrNull, str } from "@/lib/utils";

const HEX_RE = /^#[0-9a-f]{6}$/i;
const VALID_ICONS = new Set(["sparkles", "flame", "zap", "gem", "crown", "trophy", "star", "shield", "heart", "award", "swords"]);

async function syncSettingsLevelsFromTable() {
  const rows = await sql<{ name: string; min_xp: number }[]>`
    select name, min_xp from fan_levels where enabled = true order by min_xp asc, sort_order asc`;
  const compactLevels: Level[] = rows.map((r) => ({ name: r.name, xp: r.min_xp }));
  await setSetting("levels", compactLevels);
  invalidate("levels:");
  invalidate("settings:");
  invalidate("data:");
  return rows;
}

export async function saveFanLevel(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;

  const id = str(form.get("id"));
  const name = str(form.get("name")).slice(0, 40);
  if (name.length < 2) return fail("Level name must be at least 2 characters.");

  const minXp = intOrNull(form.get("min_xp"));
  if (minXp === null || minXp < 0 || minXp > 10_000_000) {
    return fail("XP threshold must be a whole number >= 0.");
  }

  const rawColor = str(form.get("color"));
  const color = HEX_RE.test(rawColor) ? rawColor : "#a855f7";
  const rawIcon = str(form.get("icon"));
  const icon = VALID_ICONS.has(rawIcon) ? rawIcon : "star";
  const rankBadge = str(form.get("rank_badge")).slice(0, 40);
  const description = str(form.get("description")).slice(0, 200);
  const enabled = form.get("enabled") !== "off";

  const prev = id
    ? (await sql<{ id: string; min_xp: number; enabled: boolean; icon_url: string | null }[]>`
        select id, min_xp, enabled, icon_url from fan_levels where id = ${id}`)[0]
    : null;
  if (id && !prev) return fail("Level not found.");

  let iconUrl: string | null = prev?.icon_url ?? (str(form.get("icon_url")).slice(0, 400) || null);
  if (form.get("clear_icon_url") === "on") iconUrl = null;
  try {
    iconUrl = await maybeUpload(form, "icon_file", "levels", iconUrl, { maxMB: 2, kinds: ["image"] });
  } catch (e: unknown) {
    return fail((e as Error).message);
  }

  // Prevent overlapping / duplicate enabled XP thresholds and guarantee an enabled 0 XP starter tier
  if (enabled) {
    const conflict = await sql<{ id: string; name: string }[]>`
      select id, name from fan_levels
      where enabled = true and min_xp = ${minXp} ${id ? sql`and id <> ${id}` : sql``}`;
    if (conflict.length) {
      return fail(`An active level (“${conflict[0].name}”) already uses ${minXp} XP. Ranges must not overlap.`);
    }
  } else if (prev?.min_xp === 0 && prev.enabled) {
    const otherZero = await sql<{ id: string }[]>`
      select id from fan_levels where enabled = true and min_xp = 0 and id <> ${id}`;
    if (!otherZero.length) return fail("At least one active level must start at 0 XP.");
  }

  const dupName = await sql<{ id: string }[]>`
    select id from fan_levels where lower(name) = lower(${name}) ${id ? sql`and id <> ${id}` : sql``}`;
  if (dupName.length) return fail(`Level name “${name}” already exists.`);

  let savedId = id;
  if (id) {
    await sql`
      update fan_levels
      set name = ${name},
          min_xp = ${minXp},
          color = ${color},
          icon = ${icon},
          icon_url = ${iconUrl},
          rank_badge = ${rankBadge},
          description = ${description},
          enabled = ${enabled},
          updated_at = now()
      where id = ${id}`;
  } else {
    const [maxSort] = await sql<{ s: number }[]>`select coalesce(max(sort_order), -1)::int as s from fan_levels`;
    const [ins] = await sql<{ id: string }[]>`
      insert into fan_levels (name, min_xp, color, icon, icon_url, rank_badge, description, sort_order, enabled)
      values (${name}, ${minXp}, ${color}, ${icon}, ${iconUrl}, ${rankBadge}, ${description}, ${maxSort.s + 1}, ${enabled})
      returning id`;
    savedId = ins.id;
  }

  // Ensure sort_order follows min_xp naturally unless manually fine-tuned on equal weights
  await sql`
    with ranked as (
      select id, (row_number() over (order by min_xp asc, sort_order asc, created_at asc) - 1)::int as ord
      from fan_levels
    )
    update fan_levels fl set sort_order = ranked.ord from ranked where fl.id = ranked.id`;

  const activeLevels = await syncSettingsLevelsFromTable();
  const impacted = (
    await sql<{ n: number }[]>`
      select count(*)::int as n from users u
      where u.fan_active = true
        and exists (select 1 from user_roles f where f.user_id = u.id and f.role_key = 'fan')
        and not exists (select 1 from user_roles sa where sa.user_id = u.id and sa.role_key in ('owner','super_admin','admin'))`
  )[0]?.n ?? 0;

  await audit(a.id, id ? "fan_levels.update" : "fan_levels.create", savedId, {
    name,
    min_xp: minXp,
    enabled,
    active_levels: activeLevels.length,
    eligible_fans: impacted,
  });

  revalidatePath("/dashboard/admin/fan-levels");
  revalidatePath("/dashboard/rewards");
  revalidatePath("/dashboard/admin/fans");
  return ok(`Saved level “${name}” (${minXp} XP). ${impacted} eligible fan profiles evaluated without altering earned XP.`);
}

export async function toggleFanLevel(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const row = (await sql<{ id: string; name: string; min_xp: number; enabled: boolean }[]>`
    select id, name, min_xp, enabled from fan_levels where id = ${id}`)[0];
  if (!row) return fail("Level not found.");

  const nextEnabled = !row.enabled;
  if (!nextEnabled && row.min_xp === 0) {
    const otherZero = await sql<{ id: string }[]>`
      select id from fan_levels where enabled = true and min_xp = 0 and id <> ${id}`;
    if (!otherZero.length) return fail("Cannot disable the only active 0 XP starter level.");
  }
  if (nextEnabled) {
    const conflict = await sql<{ name: string }[]>`
      select name from fan_levels where enabled = true and min_xp = ${row.min_xp} and id <> ${id}`;
    if (conflict.length) return fail(`Cannot enable: “${conflict[0].name}” already uses ${row.min_xp} XP.`);
  }

  await sql`update fan_levels set enabled = ${nextEnabled}, updated_at = now() where id = ${id}`;
  await syncSettingsLevelsFromTable();
  await audit(a.id, "fan_levels.toggle", id, { name: row.name, enabled: nextEnabled });
  revalidatePath("/dashboard/admin/fan-levels");
  revalidatePath("/dashboard/rewards");
  return ok(`Level “${row.name}” ${nextEnabled ? "enabled" : "disabled"}.`);
}

export async function moveFanLevel(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const dir = str(form.get("dir")) === "up" ? -1 : 1;
  const rows = await sql<{ id: string; sort_order: number }[]>`
    select id, sort_order from fan_levels order by sort_order asc, min_xp asc`;
  const idx = rows.findIndex((r) => r.id === id);
  const swap = idx + dir;
  if (idx === -1 || swap < 0 || swap >= rows.length) return ok("Already at boundary.");
  const cur = rows[idx];
  const target = rows[swap];
  await sql.begin(async (tx) => {
    await tx`update fan_levels set sort_order = ${swap}, updated_at = now() where id = ${cur.id}`;
    await tx`update fan_levels set sort_order = ${idx}, updated_at = now() where id = ${target.id}`;
  });
  await syncSettingsLevelsFromTable();
  await audit(a.id, "fan_levels.reorder", id, { dir: dir === -1 ? "up" : "down" });
  revalidatePath("/dashboard/admin/fan-levels");
  return ok("Level order updated.");
}

export async function deleteFanLevel(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const row = (await sql<{ id: string; name: string; min_xp: number; enabled: boolean }[]>`
    select id, name, min_xp, enabled from fan_levels where id = ${id}`)[0];
  if (!row) return fail("Level not found.");
  if (row.enabled && row.min_xp === 0) {
    const otherZero = await sql<{ id: string }[]>`
      select id from fan_levels where enabled = true and min_xp = 0 and id <> ${id}`;
    if (!otherZero.length) return fail("Cannot delete the starter 0 XP level.");
  }
  await sql`delete from fan_levels where id = ${id}`;
  await syncSettingsLevelsFromTable();
  await audit(a.id, "fan_levels.delete", id, { name: row.name, min_xp: row.min_xp });
  revalidatePath("/dashboard/admin/fan-levels");
  revalidatePath("/dashboard/rewards");
  return ok(`Deleted “${row.name}”. Earned fan XP was preserved and tiers recalculated.`);
}

export async function saveBatchFanLevels(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const raw = str(form.get("payload"));
  let items: {
    id?: string;
    name: string;
    min_xp: number;
    color: string;
    icon: string;
    icon_url?: string | null;
    rank_badge: string;
    description: string;
    enabled: boolean;
  }[];
  try {
    items = JSON.parse(raw);
    if (!Array.isArray(items) || !items.length) return fail("Provide at least one level.");
  } catch {
    return fail("Invalid level configuration payload.");
  }

  const clean = items.map((item, idx) => ({
    id: item.id && /^[0-9a-f-]{36}$/i.test(item.id) ? item.id : null,
    name: String(item.name ?? "").trim().slice(0, 40),
    min_xp: Math.max(0, Math.round(Number(item.min_xp) || 0)),
    color: HEX_RE.test(String(item.color ?? "")) ? String(item.color) : "#a855f7",
    icon: VALID_ICONS.has(String(item.icon ?? "")) ? String(item.icon) : "star",
    icon_url: item.icon_url ? String(item.icon_url).slice(0, 400) : null,
    rank_badge: String(item.rank_badge ?? "").trim().slice(0, 40),
    description: String(item.description ?? "").trim().slice(0, 200),
    enabled: item.enabled !== false,
    sort_order: idx,
  }));

  if (clean.some((l) => l.name.length < 2)) return fail("Every level name must be at least 2 characters.");
  const active = clean.filter((l) => l.enabled);
  if (!active.length) return fail("At least one level must remain enabled.");
  if (!active.some((l) => l.min_xp === 0)) return fail("One enabled level must start at 0 XP.");

  const seenXp = new Set<number>();
  for (const l of active) {
    if (seenXp.has(l.min_xp)) return fail(`Duplicate active XP threshold: ${l.min_xp} XP. Thresholds cannot overlap.`);
    seenXp.add(l.min_xp);
  }
  const seenNames = new Set<string>();
  for (const l of clean) {
    const key = l.name.toLowerCase();
    if (seenNames.has(key)) return fail(`Duplicate level name: “${l.name}”.`);
    seenNames.add(key);
  }

  // Safely compute before/after tier shift count without changing any user's earned XP
  const beforeLevels = await sql<{ name: string; min_xp: number }[]>`
    select name, min_xp from fan_levels where enabled = true order by min_xp asc`;
  const fans = await sql<{ id: string; xp: number }[]>`
    select u.id, u.xp from users u
    where u.fan_active = true
      and exists (select 1 from user_roles f where f.user_id = u.id and f.role_key = 'fan')
      and not exists (select 1 from user_roles sa where sa.user_id = u.id and sa.role_key in ('owner','super_admin','admin'))`;

  let shifted = 0;
  for (const f of fans) {
    const prev = levelFor(f.xp, beforeLevels.map((l) => ({ name: l.name, xp: l.min_xp }))).current?.name;
    const next = levelFor(f.xp, active.map((l) => ({ name: l.name, xp: l.min_xp }))).current?.name;
    if (prev !== next) shifted++;
  }

  await sql.begin(async (tx) => {
    const keepIds = clean.map((l) => l.id).filter(Boolean) as string[];
    if (keepIds.length) {
      await tx`delete from fan_levels where id <> all(${keepIds})`;
    } else {
      await tx`delete from fan_levels`;
    }
    for (const l of clean) {
      if (l.id) {
        await tx`
          update fan_levels
          set name = ${l.name}, min_xp = ${l.min_xp}, color = ${l.color}, icon = ${l.icon},
              icon_url = ${l.icon_url}, rank_badge = ${l.rank_badge}, description = ${l.description},
              sort_order = ${l.sort_order}, enabled = ${l.enabled}, updated_at = now()
          where id = ${l.id}`;
      } else {
        await tx`
          insert into fan_levels (name, min_xp, color, icon, icon_url, rank_badge, description, sort_order, enabled)
          values (${l.name}, ${l.min_xp}, ${l.color}, ${l.icon}, ${l.icon_url}, ${l.rank_badge}, ${l.description}, ${l.sort_order}, ${l.enabled})`;
      }
    }
  });

  await syncSettingsLevelsFromTable();
  await audit(a.id, "fan_levels.publish", null, { count: clean.length, active: active.length, shifted_fans: shifted });
  revalidatePath("/dashboard/admin/fan-levels");
  revalidatePath("/dashboard/rewards");
  revalidatePath("/dashboard/admin/fans");
  return ok(`Published ${clean.length} fan levels (${active.length} active). ${shifted} fan profile(s) recalculated seamlessly with XP intact.`);
}

export async function saveAchievement(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const name = str(form.get("name")).slice(0, 50);
  if (name.length < 2) return fail("Achievement name is required.");
  const metricRaw = str(form.get("metric"));
  const metric = ["xp", "streak", "polls", "posts", "fanart", "events", "manual"].includes(metricRaw) ? metricRaw : "manual";
  const threshold = Math.max(0, intOrNull(form.get("threshold")) ?? 1);
  const xpBonus = Math.max(0, Math.min(10000, intOrNull(form.get("xp_bonus")) ?? 0));
  const color = HEX_RE.test(str(form.get("color"))) ? str(form.get("color")) : "#a855f7";
  const icon = str(form.get("icon")).slice(0, 30) || "award";
  const description = str(form.get("description")).slice(0, 200);
  const enabled = form.get("enabled") !== "off";

  if (id) {
    await sql`
      update fan_achievements
      set name = ${name}, description = ${description}, icon = ${icon}, color = ${color},
          metric = ${metric}, threshold = ${threshold}, xp_bonus = ${xpBonus}, enabled = ${enabled}
      where id = ${id}`;
  } else {
    const key = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 32) + "_" + Date.now().toString(36).slice(-4);
    await sql`
      insert into fan_achievements (key, name, description, icon, color, metric, threshold, xp_bonus, enabled)
      values (${key}, ${name}, ${description}, ${icon}, ${color}, ${metric}, ${threshold}, ${xpBonus}, ${enabled})`;
  }
  await audit(a.id, "achievements.save", id || name, { metric, threshold, xpBonus });
  revalidatePath("/dashboard/admin/fan-levels");
  revalidatePath("/dashboard/admin/achievements");
  return ok(`Achievement “${name}” saved.`);
}

export async function deleteAchievement(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  await sql`delete from fan_achievements where id = ${id}`;
  await audit(a.id, "achievements.delete", id);
  revalidatePath("/dashboard/admin/fan-levels");
  revalidatePath("/dashboard/admin/achievements");
  return ok("Achievement deleted.");
}

export async function grantAchievementToFan(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const userId = str(form.get("user_id"));
  const achId = str(form.get("achievement_id"));
  if (!(await isEligibleFanId(userId))) return fail("Only eligible fans can hold fan achievements.");
  const ach = (await sql<{ id: string; name: string; key: string; xp_bonus: number }[]>`
    select id, name, key, xp_bonus from fan_achievements where id = ${achId}`)[0];
  if (!ach) return fail("Achievement not found.");
  if (str(form.get("op")) === "revoke") {
    await sql`delete from user_achievements where user_id = ${userId} and achievement_id = ${achId}`;
    await audit(a.id, "achievements.revoke", userId, { achievement: ach.name });
    revalidatePath(`/dashboard/admin/fans/${userId}`);
    return ok(`Removed “${ach.name}”.`);
  }
  const ins = await sql`
    insert into user_achievements (user_id, achievement_id, granted_by)
    values (${userId}, ${achId}, ${a.id})
    on conflict do nothing returning user_id`;
  if (!ins.length) return fail("Fan already has this achievement.");
  if (ach.xp_bonus > 0) {
    const { awardXp } = await import("@/lib/xp");
    await awardXp(userId, "achievement", ach.xp_bonus, { ref: `ach:${ach.key}`, note: `Unlocked ${ach.name}`, grantedBy: a.id });
  }
  await notifyUsers([userId], "rewards", "Achievement unlocked", `You unlocked “${ach.name}”!`, "/dashboard/rewards");
  await audit(a.id, "achievements.grant", userId, { achievement: ach.name });
  revalidatePath(`/dashboard/admin/fans/${userId}`);
  return ok(`Granted “${ach.name}”.`);
}

export async function recalculateFanAchievements(_: R, form: FormData): Promise<R> {
  const a = await actor("xp.manage");
  if (!a) return DENIED;
  const userId = str(form.get("user_id"));
  if (!userId) return fail("Missing user id.");
  const count = await evaluateFanAchievements(userId);
  revalidatePath(`/dashboard/admin/fans/${userId}`);
  return ok(count ? `Unlocked ${count} new achievement(s).` : "All eligible achievements are already up to date.");
}
