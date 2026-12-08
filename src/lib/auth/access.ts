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
