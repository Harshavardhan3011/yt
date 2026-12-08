import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "../db";
import { sha256, token } from "./crypto";
import { awardDailyLogin } from "../xp";
import { applyAccessGrants } from "./access";
import { defaultDashboardPath, isAdminUser, isFanEligible, SITE_ADMIN_ROLES } from "./roles";
import {
  clearCookieVariants,
  DOMAIN_MARKER_COOKIE,
  LOGGED_OUT_COOKIE,
  resolveCookieDomain,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "./cookie";

export { SESSION_COOKIE };

export const MEMBER_SESSION_IDLE_DAYS = 30;
export const MEMBER_SESSION_MAX_DAYS = 90;
export const ADMIN_SESSION_IDLE_DAYS = 3;
export const ADMIN_SESSION_MAX_DAYS = 7;

export class SessionNetworkError extends Error {
  constructor(message = "Temporary connection issue while checking your session.") {
    super(message);
    this.name = "SessionNetworkError";
  }
}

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
  discord_linked_at: Date | null;
  google_id: string | null;
  google_linked_at: Date | null;
  onboarding_progress: Record<string, unknown>;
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

export type SessionInspection =
  | {
      state: "authenticated";
      session: Session;
      sessionKind: "admin" | "member";
      expiresAt: Date;
      maxExpiresAt: Date | null;
    }
  | { state: "mfa_required"; session: Session }
  | { state: "password_change_required"; session: Session }
  | { state: "setup_2fa_required"; session: Session }
  | { state: "suspended"; status: string }
  | { state: "expired" }
  | { state: "revoked"; reason: string | null }
  | { state: "unauthenticated" }
  | { state: "network_error"; message: string };

export function sessionPolicyForRoles(roles: string[]) {
  const isAdmin = roles.some((r) => (SITE_ADMIN_ROLES as readonly string[]).includes(r));
  if (isAdmin) {
    return {
      kind: "admin" as const,
      idleDays: ADMIN_SESSION_IDLE_DAYS,
      maxDays: ADMIN_SESSION_MAX_DAYS,
      renewThresholdSeconds: 2 * 86400,
    };
  }
  return {
    kind: "member" as const,
    idleDays: MEMBER_SESSION_IDLE_DAYS,
    maxDays: MEMBER_SESSION_MAX_DAYS,
    renewThresholdSeconds: 25 * 86400,
  };
}

export function isTransientDbError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown; cause?: unknown };
  const code = String(e.code ?? "");
  if (
    [
      "ECONNRESET",
      "ETIMEDOUT",
      "ECONNREFUSED",
      "EAI_AGAIN",
      "ENOTFOUND",
      "EHOSTUNREACH",
      "ENETUNREACH",
      "CONNECTION_ENDED",
      "CONNECTION_DESTROYED",
      "CONNECT_TIMEOUT",
      "57P01",
      "57P02",
      "57P03",
      "08000",
      "08003",
      "08006",
      "53300",
    ].includes(code)
  ) {
    return true;
  }
  const msg = String(e.message ?? "").toLowerCase();
  if (
    msg.includes("timeout") ||
    msg.includes("connection") ||
    msg.includes("econn") ||
    msg.includes("emaxconnsession") ||
    msg.includes("too many clients") ||
    msg.includes("network")
  ) {
    return true;
  }
  return e.cause ? isTransientDbError(e.cause) : false;
}

export async function clientMeta() {
  const h = await headers();
  return {
    ip: (h.get("x-forwarded-for") || h.get("x-real-ip") || "").split(",")[0].trim() || null,
    ua: h.get("user-agent")?.slice(0, 300) || null,
    host: h.get("x-forwarded-host") || h.get("host") || null,
    proto: h.get("x-forwarded-proto") || null,
  };
}

async function setSessionCookies(rawToken: string, idleDays: number, host: string | null, proto: string | null) {
  const jar = await cookies();
  const maxAgeSeconds = idleDays * 86400;
  jar.set(SESSION_COOKIE, rawToken, sessionCookieOptions({ host, proto, maxAgeSeconds }));
  const domain = resolveCookieDomain(host);
  if (domain) {
    jar.set(DOMAIN_MARKER_COOKIE, "1", sessionCookieOptions({ host, proto, maxAgeSeconds }));
  }
  clearCookieVariants(jar, LOGGED_OUT_COOKIE, host, proto);
}

export async function createSession(
  userId: string,
  mfaPassed: boolean,
  opts?: { authMethod?: string; markLoggedIn?: boolean },
) {
  await applyAccessGrants(userId).catch((e) => console.error("[access] grant failed:", (e as Error).message));
  const roleRows = await sql<{ role_key: string }[]>`select role_key from user_roles where user_id = ${userId}`;
  const policy = sessionPolicyForRoles(roleRows.map((r) => r.role_key));
  const raw = token(32);
  const hash = sha256(raw);
  const meta = await clientMeta();
  await sql`
    insert into sessions (id, user_id, mfa_passed, ip, user_agent, session_kind, auth_method, expires_at, max_expires_at)
    values (
      ${hash},
      ${userId},
      ${mfaPassed},
      ${meta.ip},
      ${meta.ua},
      ${policy.kind},
      ${opts?.authMethod ?? null},
      now() + ${policy.idleDays + " days"}::interval,
      now() + ${policy.maxDays + " days"}::interval
    )`;
  await setSessionCookies(raw, policy.idleDays, meta.host, meta.proto);
  return { id: hash, policy };
}

export async function markMfaPassed(sessionId: string) {
  return rotateSession(sessionId, true);
}

/** Rotates session identifier (prevents session fixation after privilege/2FA/password changes). */
export async function rotateSession(sessionId: string, mfaPassed?: boolean) {
  const rows = await sql<{
    user_id: string;
    mfa_passed: boolean;
    ip: string | null;
    user_agent: string | null;
    session_kind: string | null;
    auth_method: string | null;
    max_expires_at: Date | null;
  }[]>`
    select user_id, mfa_passed, ip, user_agent, session_kind, auth_method, max_expires_at
    from sessions
    where id = ${sessionId} and revoked_at is null and expires_at > now()
    limit 1`;
  const cur = rows[0];
  if (!cur) return undefined;

  const roleRows = await sql<{ role_key: string }[]>`select role_key from user_roles where user_id = ${cur.user_id}`;
  const policy = sessionPolicyForRoles(roleRows.map((r) => r.role_key));
  const meta = await clientMeta();
  const raw = token(32);
  const newHash = sha256(raw);
  const nextMfa = mfaPassed ?? cur.mfa_passed;

  await sql.begin(async (tx) => {
    await tx`update sessions set revoked_at = now(), revoke_reason = 'rotated' where id = ${sessionId} and revoked_at is null`;
    await tx`
      insert into sessions (id, user_id, mfa_passed, ip, user_agent, session_kind, auth_method, expires_at, max_expires_at)
      values (
        ${newHash},
        ${cur.user_id},
        ${nextMfa},
        ${meta.ip ?? cur.ip},
        ${meta.ua ?? cur.user_agent},
        ${policy.kind},
        ${cur.auth_method},
        least(
          coalesce(${cur.max_expires_at}, now() + ${policy.maxDays + " days"}::interval),
          now() + ${policy.idleDays + " days"}::interval
        ),
        coalesce(${cur.max_expires_at}, now() + ${policy.maxDays + " days"}::interval)
      )`;
  });

  await setSessionCookies(raw, policy.idleDays, meta.host, meta.proto);
  return newHash;
}

export async function revokeSessionById(sessionId: string, reason = "revoked") {
  await sql`
    update sessions
    set revoked_at = now(), revoke_reason = ${reason}
    where id = ${sessionId} and revoked_at is null`;
}

export async function revokeUserSessions(userId: string, reason: string, exceptSessionId?: string) {
  if (exceptSessionId) {
    await sql`
      update sessions
      set revoked_at = now(), revoke_reason = ${reason}
      where user_id = ${userId} and id <> ${exceptSessionId} and revoked_at is null`;
  } else {
    await sql`
      update sessions
      set revoked_at = now(), revoke_reason = ${reason}
      where user_id = ${userId} and revoked_at is null`;
  }
}

export async function destroySession(reason = "logout") {
  const jar = await cookies();
  const meta = await clientMeta();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (raw) {
    await revokeSessionById(sha256(raw), reason).catch(() => {});
  }
  clearCookieVariants(jar, SESSION_COOKIE, meta.host, meta.proto);
  clearCookieVariants(jar, DOMAIN_MARKER_COOKIE, meta.host, meta.proto);
  jar.set(
    LOGGED_OUT_COOKIE,
    "1",
    sessionCookieOptions({ host: meta.host, proto: meta.proto, maxAgeSeconds: 3600 }),
  );
}

/** Renews DB `expires_at` + browser `pg_session` cookie Max-Age when approaching staleness (called from Route Handlers / Actions). */
export async function refreshSessionCookie(): Promise<SessionInspection> {
  const res = await inspectSession();
  if (res.state !== "authenticated") return res;

  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) return res;

  const policy = sessionPolicyForRoles(res.session.user.roles);
  const meta = await clientMeta();
  const nowMs = Date.now();
  const remainingSec = Math.max(0, Math.floor((res.expiresAt.getTime() - nowMs) / 1000));
  const maxRemainingSec = res.maxExpiresAt
    ? Math.max(60, Math.floor((res.maxExpiresAt.getTime() - nowMs) / 1000))
    : policy.idleDays * 86400;
  const targetCookieSec = Math.min(policy.idleDays * 86400, maxRemainingSec);

  if (remainingSec < policy.renewThresholdSeconds) {
    const updated = await sql<{ expires_at: Date }[]>`
      update sessions
      set last_seen_at = now(),
          expires_at = least(
            coalesce(max_expires_at, now() + ${policy.maxDays + " days"}::interval),
            now() + ${policy.idleDays + " days"}::interval
          )
      where id = ${res.session.id} and revoked_at is null
      returning expires_at`;
    if (updated[0]) {
      res.expiresAt = new Date(updated[0].expires_at);
    }
  }

  jar.set(SESSION_COOKIE, raw, sessionCookieOptions({ host: meta.host, proto: meta.proto, maxAgeSeconds: targetCookieSec }));
  const domain = resolveCookieDomain(meta.host);
  if (domain) {
    jar.set(DOMAIN_MARKER_COOKIE, "1", sessionCookieOptions({ host: meta.host, proto: meta.proto, maxAgeSeconds: targetCookieSec }));
  }

  return res;
}

type UserRow = Omit<SessionUser, "roles" | "permissions" | "rank" | "requires2fa"> & {
  roles: string[] | null;
  permissions: string[] | null;
  rank: number | null;
  requires2fa: boolean | null;
  mfa_passed?: boolean;
  last_seen_at?: Date;
  session_expires_at?: Date;
  session_max_expires_at?: Date | null;
  session_revoked_at?: Date | null;
  session_revoke_reason?: string | null;
  session_kind?: string | null;
};

function userSelect(where: ReturnType<typeof sql>, sessionId?: string) {
  return sql<UserRow[]>`
    select u.id, u.email, u.username, u.ff_uid, u.display_name, u.avatar_url, u.status, u.must_change_password,
           u.email_verified_at, u.totp_enabled, u.discord_id, u.discord_username, u.discord_linked_at,
           u.google_id, u.google_linked_at, u.onboarding_progress, u.xp, u.login_streak,
           u.fan_active, u.notification_prefs,
           array_remove(array_agg(distinct ur.role_key), null) as roles,
           array_remove(array_agg(distinct p.perm), null) as permissions,
           max(r.rank) as rank,
           bool_or(r.requires_2fa) as requires2fa
           ${
             sessionId
               ? sql`, bool_or(s.mfa_passed) as mfa_passed,
                      max(s.last_seen_at) as last_seen_at,
                      max(s.expires_at) as session_expires_at,
                      max(s.max_expires_at) as session_max_expires_at,
                      max(s.revoked_at) as session_revoked_at,
                      max(s.revoke_reason) as session_revoke_reason,
                      max(s.session_kind) as session_kind`
               : sql``
           }
    from users u
    ${sessionId ? sql`join sessions s on s.user_id = u.id and s.id = ${sessionId}` : sql``}
    left join user_roles ur on ur.user_id = u.id
    left join roles r on r.key = ur.role_key
    left join lateral unnest(r.permissions) as p(perm) on true
    where ${where}
    group by u.id`;
}

function toUser(u: UserRow): SessionUser {
  const {
    mfa_passed: _m,
    last_seen_at: _l,
    session_expires_at: _e,
    session_max_expires_at: _me,
    session_revoked_at: _ra,
    session_revoke_reason: _rr,
    session_kind: _sk,
    ...rest
  } = u;
  return {
    ...rest,
    onboarding_progress: u.onboarding_progress ?? {},
    roles: u.roles ?? [],
    permissions: u.permissions ?? [],
    rank: u.rank ?? 0,
    requires2fa: !!u.requires2fa,
  };
}

export async function loadUser(userId: string): Promise<SessionUser | null> {
  const rows = await userSelect(sql`u.id = ${userId}`);
  return rows[0] ? toUser(rows[0]) : null;
}

export const inspectSession = cache(async (): Promise<SessionInspection> => {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) return { state: "unauthenticated" };
  const id = sha256(raw);

  let rows: UserRow[];
  try {
    rows = await userSelect(sql`true`, id);
  } catch (err) {
    if (isTransientDbError(err)) {
      console.warn("[session] transient DB error:", (err as Error).message);
      return { state: "network_error", message: (err as Error).message };
    }
    throw err;
  }

  const row = rows[0];
  if (!row) return { state: "unauthenticated" };
  if (row.session_revoked_at) {
    return { state: "revoked", reason: row.session_revoke_reason ?? null };
  }
  const nowMs = Date.now();
  const expiresAt = row.session_expires_at ? new Date(row.session_expires_at) : new Date(0);
  const maxExpiresAt = row.session_max_expires_at ? new Date(row.session_max_expires_at) : null;
  if (expiresAt.getTime() <= nowMs || (maxExpiresAt && maxExpiresAt.getTime() <= nowMs)) {
    return { state: "expired" };
  }
  if (row.status !== "active") {
    return { state: "suspended", status: row.status };
  }

  const user = toUser(row);
  const policy = sessionPolicyForRoles(user.roles);
  const session: Session = { id, mfaPassed: !!row.mfa_passed, user };

  if (row.last_seen_at && nowMs - new Date(row.last_seen_at).getTime() > 5 * 60_000) {
    void sql`
      update sessions
      set last_seen_at = now(),
          expires_at = least(
            coalesce(max_expires_at, now() + ${policy.maxDays + " days"}::interval),
            now() + ${policy.idleDays + " days"}::interval
          )
      where id = ${id} and revoked_at is null`.catch(() => {});
    void sql`update users set last_active_at = now() where id = ${row.id}`.catch(() => {});
  }

  if (user.totp_enabled && !session.mfaPassed) return { state: "mfa_required", session };
  if (user.must_change_password) return { state: "password_change_required", session };
  if (user.requires2fa && !user.totp_enabled) return { state: "setup_2fa_required", session };

  return {
    state: "authenticated",
    session,
    sessionKind: policy.kind,
    expiresAt,
    maxExpiresAt,
  };
});

/** Raw session — may still be waiting on 2FA, password change, or 2FA setup. */
export const getRawSession = cache(async (): Promise<Session | null> => {
  const res = await inspectSession();
  if (
    res.state === "authenticated" ||
    res.state === "mfa_required" ||
    res.state === "password_change_required" ||
    res.state === "setup_2fa_required"
  ) {
    return res.session;
  }
  return null;
});

/** A fully signed-in session (2FA passed if the account uses it, no forced password reset pending). Awards daily-login XP to eligible fans once per IST day. */
export const getSession = cache(async (): Promise<Session | null> => {
  const res = await inspectSession();
  if (res.state !== "authenticated") return null;
  const s = res.session;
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

/** Use in dashboard layouts/pages. Never redirects to /login on transient network/DB errors. */
export async function requireUser(nextPath = "/dashboard") {
  const res = await inspectSession();
  if (res.state === "network_error") {
    throw new SessionNetworkError(res.message);
  }
  if (res.state === "mfa_required") redirect(`/login/2fa?next=${encodeURIComponent(nextPath)}`);
  if (res.state === "password_change_required") redirect("/account/change-password");
  if (res.state === "setup_2fa_required") redirect("/account/2fa?required=1");
  if (res.state === "suspended") redirect("/login?error=suspended");
  if (res.state === "revoked") redirect(`/login?next=${encodeURIComponent(nextPath)}&reason=revoked`);
  if (res.state === "expired") redirect(`/login?next=${encodeURIComponent(nextPath)}&reason=expired`);
  if (res.state === "unauthenticated") redirect(`/login?next=${encodeURIComponent(nextPath)}`);

  const s = await getSession();
  if (!s) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  return s;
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
