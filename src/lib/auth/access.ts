import "server-only";
import { sql } from "../db";
import { getKv } from "../settings";
import { audit } from "../audit";
import { SITE_ADMIN_ROLES } from "./roles";

export { SITE_ADMIN_ROLES };

/**
 * Staff access by email, kept in the database (settings key `access.grants`) rather than in code:
 *   { "someone@example.com": ["super_admin"], "other@example.com": "owner" }
 * Applied on every sign-in, and only to a verified email, so an account created later
 * (e.g. first Google sign-in) picks up its role automatically.
 */
type StaffRow = { id: string; status: string; totp_enabled: boolean; must_change_password: boolean };

/**
 * Staff Discord accounts, also kept in the database (settings key `access.discord`):
 *   { "<discord user id>": "staff@example.com" }
 * A Discord sign-in with a listed ID always opens that staff account, even when the Discord
 * account's own email differs, the ID was linked to another account earlier, or one person signs
 * in with several Discord accounts. The account is created (email treated as verified, since the
 * owner listed it) if it doesn't exist yet; its roles then come from `access.grants` as usual.
 */
export async function staffAccountForDiscord(discordId: string, profile: { name: string; username?: string | null; avatar: string | null }) {
  const map = await getKv<Record<string, string>>("access.discord").catch(() => null);
  const email = map && typeof map === "object" ? map[discordId]?.trim().toLowerCase() : null;
  if (!email) return null;
  const grants = await getKv<Record<string, string | string[]>>("access.grants").catch(() => null);
  const grantedRoles = grants && typeof grants === "object" ? grants[email] : null;
  const roleList = (Array.isArray(grantedRoles) ? grantedRoles : grantedRoles ? [grantedRoles] : []).map(String);
  const isAdminGrant = roleList.some((r) => (SITE_ADMIN_ROLES as readonly string[]).includes(r));
  const holder = (await sql<{ id: string }[]>`select id from users where discord_id = ${discordId}`)[0];
  let [u] = await sql<StaffRow[]>`
    update users set email_verified_at = coalesce(email_verified_at, now()) where lower(email) = ${email}
    returning id, status, totp_enabled, must_change_password`;
  if (!u) {
    [u] = await sql<StaffRow[]>`
      insert into users (email, display_name, avatar_url, email_verified_at, discord_id, discord_username, fan_active, fan_deactivated_at, fan_deactivated_reason)
      values (${email}, ${profile.name.slice(0, 40)}, ${profile.avatar}, now(),
              ${holder ? null : discordId}, ${holder ? null : (profile.username ?? profile.name)},
              ${!isAdminGrant}, ${isAdminGrant ? new Date() : null}, ${isAdminGrant ? "Administrative account" : null})
      returning id, status, totp_enabled, must_change_password`;
    if (!isAdminGrant && !roleList.length) {
      await sql`insert into user_roles (user_id, role_key) values (${u.id}, 'fan') on conflict do nothing`;
    }
    await audit(u.id, "auth.register", null, { provider: "discord", via: "access.discord" });
  } else if (!holder) {
    // Link the first listed Discord account; extra ones keep working through the map.
    await sql`update users set discord_id = ${discordId}, discord_username = ${profile.username ?? profile.name}
              where id = ${u.id} and discord_id is null`;
  } else if (holder.id !== u.id) {
    await reclaimStaffDiscord(discordId, u.id, profile.username ?? profile.name);
  }
  await syncFanEligibility(u.id);
  return u;
}

// accounts holding one of these are never stripped of their Discord link
const PROTECTED_ROLES = ["owner", "super_admin", "admin", "guild_leader", "co_leader", "moderator", "team_manager"];
// who may use the Discord bot's admin tools (/setup, /ytbot, owner dashboard)
const BOT_ADMIN_ROLES = ["owner", "super_admin", "admin"];

/**
 * A listed staff Discord ID is held by some other account â€” typically a plain fan account that an
 * earlier Discord sign-in created before the ID was listed. Move the Discord link to the staff
 * account so role sync, /guild profile and the bot see the right person. Nothing is deleted: the
 * other account stays as it was, just without this Discord link. Never takes it from another staff account.
 */
export async function reclaimStaffDiscord(discordId: string, staffUserId: string, username: string | null) {
  const holder = (await sql<{ id: string; staff: boolean }[]>`
    select u.id, exists(select 1 from user_roles ur where ur.user_id = u.id and ur.role_key = any(${PROTECTED_ROLES})) as staff
    from users u where u.discord_id = ${discordId}`)[0];
  if (!holder || holder.id === staffUserId || holder.staff) return false;
  const moved = await sql.begin(async (tx) => {
    await tx`update users set discord_id = null, discord_username = null, updated_at = now() where id = ${holder.id} and discord_id = ${discordId}`;
    return tx`update users set discord_id = ${discordId}, discord_username = ${username}, updated_at = now()
              where id = ${staffUserId} and discord_id is null returning id`;
  });
  await audit(staffUserId, "auth.discord_reclaimed", holder.id, { discordId, linked: moved.length > 0 });
  return true;
}

/** The website account a Discord ID belongs to: the staff map first, then the account linked to it. */
export async function userIdForDiscord(discordId: string): Promise<string | null> {
  const map = await getKv<Record<string, string>>("access.discord").catch(() => null);
  const email = map && typeof map === "object" ? map[discordId]?.trim().toLowerCase() : null;
  if (email) {
    const staff = (await sql<{ id: string }[]>`select id from users where lower(email) = ${email} and status = 'active'`)[0];
    if (staff) return staff.id;
  }
  return (await sql<{ id: string }[]>`select id from users where discord_id = ${discordId}`)[0]?.id ?? null;
}

/**
 * Discord IDs that may use the bot's admin tools: every ID in the staff map plus staff accounts with
 * a linked Discord, with their website roles (only staff roles are returned â€” no emails, nothing else).
 */
export async function staffDiscordIds(): Promise<{ id: string; roles: string[] }[]> {
  const [map, grants] = await Promise.all([
    getKv<Record<string, string>>("access.discord").catch(() => null),
    getKv<Record<string, string | string[]>>("access.grants").catch(() => null),
  ]);
  const out = new Map<string, Set<string>>();
  const add = (id: string, roles: string[]) => {
    if (!/^\d{17,22}$/.test(id)) return;
    const set = out.get(id) ?? new Set<string>();
    for (const r of roles) if (BOT_ADMIN_ROLES.includes(r)) set.add(r);
    if (set.size) out.set(id, set);
  };
  const emails = map && typeof map === "object" ? Object.values(map).map((e) => String(e).trim().toLowerCase()) : [];
  const byEmail = emails.length
    ? await sql<{ email: string; roles: string[] }[]>`
        select lower(u.email) as email, coalesce(array_agg(ur.role_key) filter (where ur.role_key is not null), '{}') as roles
        from users u left join user_roles ur on ur.user_id = u.id where lower(u.email) = any(${emails}) and u.status = 'active' group by u.id`
    : [];
  for (const [id, email] of Object.entries(map ?? {})) {
    const e = String(email).trim().toLowerCase();
    const granted = grants?.[e] ?? Object.entries(grants ?? {}).find(([k]) => k.toLowerCase() === e)?.[1];
    add(id, [...(byEmail.find((b) => b.email === e)?.roles ?? []), ...(Array.isArray(granted) ? granted : granted ? [granted] : [])]);
  }
  const linked = await sql<{ discord_id: string; roles: string[] }[]>`
    select u.discord_id, array_agg(ur.role_key) as roles from users u join user_roles ur on ur.user_id = u.id
    where u.discord_id is not null and u.status = 'active' and ur.role_key = any(${BOT_ADMIN_ROLES}) group by u.id`;
  for (const l of linked) add(l.discord_id, l.roles);
  return [...out.entries()].map(([id, roles]) => ({ id, roles: [...roles] }));
}

export async function applyAccessGrants(userId: string) {
  const grants = await getKv<Record<string, string | string[]>>("access.grants").catch(() => null);
  if (!grants || typeof grants !== "object") return;
  const [u] = await sql<{ email: string | null; verified: boolean }[]>`
    select email, email_verified_at is not null as verified from users where id = ${userId}`;
  if (!u?.email || !u.verified) return;
  const want = grants[u.email.toLowerCase()];
  if (!want) return;
  const roles = (Array.isArray(want) ? want : [want]).filter((r) => typeof r === "string");
  if (!roles.length) return;
  const added = await sql<{ role_key: string }[]>`
    insert into user_roles (user_id, role_key)
    select ${userId}, r.key from roles r where r.key = any(${roles})
    on conflict do nothing
    returning role_key`;
  if (added.length) await audit(userId, "access.granted", null, { roles: added.map((r) => r.role_key), via: "access.grants" });
  await dropFanRoleForAdmins(userId);
}

/** Ensures admins hold no 'fan' role and preserves their historical fan records as inactive. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- accepts `sql` or a transaction
export async function syncFanEligibility(userId: string, db: any = sql, reason = "Administrative account") {
  const adminRows = await db<{ key: string }[]>`
    select ur.role_key as key
    from user_roles ur
    join roles r on r.key = ur.role_key
    where ur.user_id = ${userId} and (ur.role_key = any(${[...SITE_ADMIN_ROLES]}) or r.rank >= 80)`;
  if (adminRows.length) {
    await db`delete from user_roles where user_id = ${userId} and role_key = 'fan'`;
    await db`
      update users
      set fan_active = false,
          fan_deactivated_at = coalesce(fan_deactivated_at, now()),
          fan_deactivated_reason = coalesce(fan_deactivated_reason, ${reason})
      where id = ${userId}`;
    return false;
  }
  return true;
}

/** Remove the fan role from an account that holds a site-admin role (no-op for everyone else). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- accepts `sql` or a transaction
export async function dropFanRoleForAdmins(userId: string, db: any = sql) {
  await syncFanEligibility(userId, db);
}
