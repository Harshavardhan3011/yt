import "server-only";
import { sql } from "../db";
import { getKv } from "../settings";
import { audit } from "../audit";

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
  const holder = (await sql<{ id: string }[]>`select id from users where discord_id = ${discordId}`)[0];
  let [u] = await sql<StaffRow[]>`
    update users set email_verified_at = coalesce(email_verified_at, now()) where lower(email) = ${email}
    returning id, status, totp_enabled, must_change_password`;
  if (!u) {
    [u] = await sql<StaffRow[]>`
      insert into users (email, display_name, avatar_url, email_verified_at, discord_id, discord_username)
      values (${email}, ${profile.name.slice(0, 40)}, ${profile.avatar}, now(),
              ${holder ? null : discordId}, ${holder ? null : (profile.username ?? profile.name)})
      returning id, status, totp_enabled, must_change_password`;
    await sql`insert into user_roles (user_id, role_key) values (${u.id}, 'fan') on conflict do nothing`;
    await audit(u.id, "auth.register", null, { provider: "discord", via: "access.discord" });
  } else if (!holder) {
    // Link the first listed Discord account; extra ones keep working through the map.
    await sql`update users set discord_id = ${discordId}, discord_username = ${profile.username ?? profile.name}
              where id = ${u.id} and discord_id is null`;
  }
  return u;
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
}
