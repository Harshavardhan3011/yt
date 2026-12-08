import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "../db";
import { sha256, token } from "./crypto";
import { awardDailyLogin } from "../xp";
import { applyAccessGrants } from "./access";
import { defaultDashboardPath, isAdminUser, isFanEligible } from "./roles";

export const SESSION_COOKIE = "pg_session";
const SESSION_DAYS = 30;

export type SessionUser = {
  id: string;
  email: string | null;
  username: string | null;
  ff_uid: string | null;
  display_name: string;
  avatar_url: string | null;
  status: string;
  must_change_password: boolean;
  email_verified_at: Date | null;
  totp_enabled: boolean;
  discord_id: string | null;
  discord_username: string | null;
  google_id: string | null;
  xp: number;
  login_streak: number;
  fan_active: boolean;
  notification_prefs: Record<string, boolean>;
  roles: string[];
  permissions: string[];
  rank: number;
  requires2fa: boolean;
};

export type Session = { id: string; mfaPassed: boolean; user: SessionUser };

export async function clientMeta() {
  const h = await headers();
  return {
    ip: (h.get("x-forwarded-for") || h.get("x-real-ip") || "").split(",")[0].trim() || null,
    ua: h.get("user-agent")?.slice(0, 300) || null,
  };
}

export async function createSession(userId: string, mfaPassed: boolean) {
  // Every sign-in path ends here: apply any staff role assigned to this (verified) email.
  await applyAccessGrants(userId).catch((e) => console.error("[access] grant failed:", (e as Error).message));
  const raw = token(32);
  const meta = await clientMeta();
  await sql`insert into sessions (id, user_id, mfa_passed, ip, user_agent, expires_at)
            values (${sha256(raw)}, ${userId}, ${mfaPassed}, ${meta.ip}, ${meta.ua}, now() + ${SESSION_DAYS + " days"}::interval)`;
  const jar = await cookies();
  jar.set(SESSION_COOKIE, raw, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function markMfaPassed(sessionId: string) {
  await sql`update sessions set mfa_passed = true where id = ${sessionId}`;
}

export async function destroySession() {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (raw) await sql`delete from sessions where id = ${sha256(raw)}`;
  jar.delete(SESSION_COOKIE);
}

type UserRow = Omit<SessionUser, "roles" | "permissions" | "rank" | "requires2fa"> & {
  roles: string[] | null;
  permissions: string[] | null;
  rank: number | null;
  requires2fa: boolean | null;
  mfa_passed?: boolean;
  last_seen_at?: Date;
};

function userSelect(where: ReturnType<typeof sql>, sessionId?: string) {
  return sql<UserRow[]>`
    select u.id, u.email, u.username, u.ff_uid, u.display_name, u.avatar_url, u.status, u.must_change_password,
           u.email_verified_at, u.totp_enabled, u.discord_id, u.discord_username, u.google_id, u.xp, u.login_streak,
           u.fan_active, u.notification_prefs,
           array_remove(array_agg(distinct ur.role_key), null) as roles,
           array_remove(array_agg(distinct p.perm), null) as permissions,
           max(r.rank) as rank,
           bool_or(r.requires_2fa) as requires2fa
           ${sessionId ? sql`, bool_or(s.mfa_passed) as mfa_passed, max(s.last_seen_at) as last_seen_at` : sql``}
    from users u
    ${sessionId ? sql`join sessions s on s.user_id = u.id and s.id = ${sessionId} and s.expires_at > now()` : sql``}
    left join user_roles ur on ur.user_id = u.id
    left join roles r on r.key = ur.role_key
    left join lateral unnest(r.permissions) as p(perm) on true
    where ${where}
    group by u.id`;
}

function toUser(u: UserRow): SessionUser {
  const { mfa_passed: _m, last_seen_at: _l, ...rest } = u;
  return { ...rest, roles: u.roles ?? [], permissions: u.permissions ?? [], rank: u.rank ?? 0, requires2fa: !!u.requires2fa };
}

export async function loadUser(userId: string): Promise<SessionUser | null> {
  const rows = await userSelect(sql`u.id = ${userId}`);
  return rows[0] ? toUser(rows[0]) : null;
}

/** Raw session — may still be waiting on 2FA. One DB round trip, cached per request. */
export const getRawSession = cache(async (): Promise<Session | null> => {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const id = sha256(raw);
  const rows = await userSelect(sql`true`, id);
  const row = rows[0];
  if (!row || row.status !== "active") return null;
  if (row.last_seen_at && Date.now() - new Date(row.last_seen_at).getTime() > 5 * 60_000) {
    void sql`update sessions set last_seen_at = now() where id = ${id}`.catch(() => {});
    void sql`update users set last_active_at = now() where id = ${row.id}`.catch(() => {});
  }
  return { id, mfaPassed: !!row.mfa_passed, user: toUser(row) };
});

/** A fully signed-in session (2FA passed if the account uses it, no forced password reset pending). Awards daily-login XP to eligible fans once per IST day. */
export const getSession = cache(async (): Promise<Session | null> => {
  const s = await getRawSession();
  if (!s) return null;
  if (s.user.totp_enabled && !s.mfaPassed) return null;
  if (s.user.must_change_password) return null;
  if (isFanEligible(s.user)) {
    try {
      const gained = await awardDailyLogin(s.user.id);
      if (gained) s.user.xp += gained;
    } catch {
      /* XP is never allowed to break a page */
    }
  }
  return s;
});

export function can(user: SessionUser | null | undefined, perm: string) {
  if (!user) return false;
  return user.permissions.includes("*") || user.permissions.includes(perm);
}
export function hasRole(user: SessionUser | null | undefined, ...roles: string[]) {
  return !!user && user.roles.some((r) => roles.includes(r));
}
export function isStaff(user: SessionUser | null | undefined) {
  return !!user && user.rank >= 60;
}

/** Use in dashboard layouts/pages. Enforces password change and mandatory 2FA. */
export async function requireUser(nextPath = "/dashboard") {
  const raw = await getRawSession();
  if (!raw) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  if (raw.user.totp_enabled && !raw.mfaPassed) redirect(`/login/2fa?next=${encodeURIComponent(nextPath)}`);
  if (raw.user.must_change_password) redirect("/account/change-password");
  if (raw.user.requires2fa && !raw.user.totp_enabled) redirect("/account/2fa?required=1");
  const s = await getSession();
  return s!;
}

export async function requirePerm(perm: string | string[], nextPath = "/dashboard") {
  const s = await requireUser(nextPath);
  const perms = Array.isArray(perm) ? perm : [perm];
  if (!perms.some((p) => can(s.user, p))) redirect("/dashboard?denied=1");
  return s;
}

export async function requireFan(nextPath = "/dashboard/rewards") {
  const s = await requireUser(nextPath);
  if (isAdminUser(s.user)) redirect(`${defaultDashboardPath(s.user.roles)}?fan_excluded=1`);
  return s;
}
