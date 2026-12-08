"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { sql } from "@/lib/db";
import {
  clientMeta,
  createSession,
  destroySession,
  getRawSession,
  markMfaPassed,
  revokeUserSessions,
  rotateSession,
} from "@/lib/auth/session";
import { syncDiscordMemberRoles } from "@/lib/discord-sync";
import { shouldUseSecureCookie } from "@/lib/auth/cookie";
import { decrypt, encrypt, hashPassword, passwordProblem, token, verifyPassword, hmac, safeEqual } from "@/lib/auth/crypto";
import { issueOtp, verifyOtp } from "@/lib/auth/otp";
import { newTotpSecret, otpauthUri, verifyTotp } from "@/lib/auth/totp";
import { audit, rateLimit } from "@/lib/audit";
import { str } from "@/lib/utils";
import { resolvePostLoginRedirect } from "@/lib/auth/roles";

type R = { ok?: boolean; error?: string; message?: string; cooldown?: number; data?: any } | null;

let dummy: Promise<string> | null = null;
function dummyHash() {
  return (dummy ??= hashPassword(token(12)));
}

function safeNext(n: string | null | undefined) {
  return n && n.startsWith("/") && !n.startsWith("//") ? n : "/dashboard";
}

async function afterLogin(userId: string, next: string): Promise<never> {
  const [u] = await sql<{ totp_enabled: boolean; must_change_password: boolean }[]>`
    select totp_enabled, must_change_password from users where id = ${userId}`;
  const roles = (
    await sql<{ role_key: string }[]>`select role_key from user_roles where user_id = ${userId}`
  ).map((r) => r.role_key);
  const dest = resolvePostLoginRedirect(next, roles);
  if (u.totp_enabled) redirect(`/login/2fa?next=${encodeURIComponent(dest)}`);
  if (u.must_change_password) redirect("/account/change-password");
  redirect(dest);
}

// ───────────────────────── login ─────────────────────────

export async function loginAction(_: R, form: FormData): Promise<R> {
  const id = str(form.get("identifier")).toLowerCase();
  // One field for everyone: email, username or Free Fire UID — the account itself decides what happens next.
  const uid = /^\d[\d\s]{4,19}$/.test(id) ? id.replace(/\s/g, "") : null;
  const password = String(form.get("password") ?? "");
  const next = safeNext(str(form.get("next")));
  const { ip } = await clientMeta();
  if (!id || !password) return { error: "Enter your login details." };
  if (!rateLimit(`login:${ip}`, 20, 15 * 60_000) || !rateLimit(`login:${id}`, 8, 15 * 60_000))
    return { error: "Too many attempts. Wait 15 minutes and try again." };

  const rows = await sql<{ id: string; password_hash: string | null; status: string; email: string | null; email_verified_at: Date | null; via: "email" | "uid" | "username" }[]>`
    select id, password_hash, status, email, email_verified_at,
           case when email = ${id} then 'email' when ff_uid = ${uid} then 'uid' else 'username' end as via
    from users
    where email = ${id} or username = ${id} or ff_uid = ${uid}
    order by case when email = ${id} then 0 when ff_uid = ${uid} then 1 else 2 end
    limit 1`;
  const u = rows[0];
  const mode = u?.via ?? (uid ? "uid" : "account");
  // compare against a dummy hash when the user doesn't exist so response time doesn't reveal valid accounts
  const ok = u ? await verifyPassword(password, u.password_hash) : (await verifyPassword(password, await dummyHash()), false);
  if (!u || !ok) {
    await audit(u?.id ?? null, "auth.login_failed", id, { mode });
    return { error: "Those login details don't match. Check them and try again." };
  }
  if (u.status === "suspended") return { error: "This account is suspended. Contact the guild leadership." };
  if (u.status === "deactivated") return { error: "This account is deactivated." };
  // Guildmates signing in by UID (temporary password) aren't held at email verification.
  if (mode !== "uid" && u.email && !u.email_verified_at) {
    // A cooldown means a code was sent moments ago, so the verify page is still the right place.
    const sent = await issueOtp({ email: u.email, purpose: "verify_email", userId: u.id }).catch((e: Error) => ({ ok: false as const, cooldown: 0, error: e.message }));
    if (!sent.ok && !sent.cooldown) return { error: `Your email isn't verified yet. ${"error" in sent ? sent.error : ""}` };
    redirect(`/verify?email=${encodeURIComponent(u.email)}&next=${encodeURIComponent(next)}`);
  }
  const totp = (await sql<{ totp_enabled: boolean }[]>`select totp_enabled from users where id = ${u.id}`)[0].totp_enabled;
  await createSession(u.id, !totp, { authMethod: mode });
  await audit(u.id, "auth.login", null, { mode });
  return afterLogin(u.id, next);
}

export async function logoutAction() {
  const s = await getRawSession();
  if (s) await audit(s.user.id, "auth.logout");
  await destroySession();
  redirect("/");
}

// ───────────────────────── fan registration & email verification ─────────────────────────

export async function registerAction(_: R, form: FormData): Promise<R> {
  const name = str(form.get("name")).slice(0, 40);
  const email = str(form.get("email")).toLowerCase().slice(0, 160);
  const password = String(form.get("password") ?? "");
  const { ip } = await clientMeta();
  if (!rateLimit(`register:${ip}`, 5, 3600_000)) return { error: "Too many sign-ups from this connection. Try later." };
  if (name.length < 2) return { error: "Choose a name with at least 2 characters." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email." };
  const pw = passwordProblem(password);
  if (pw) return { error: pw };
  if (form.get("terms") !== "on") return { error: "Please accept the terms." };
  const existing = (
    await sql<{ id: string; email_verified_at: Date | null; password_hash: string | null; ff_uid: string | null }[]>`
      select id, email_verified_at, password_hash, ff_uid from users where email = ${email}`
  )[0];
  if (existing?.email_verified_at) return { error: "An account with this email already exists. Try logging in." };
  if (existing && (existing.password_hash || existing.ff_uid)) {
    return { error: "An account with this email is already pending verification or linked to a guild profile. Log in or reset your password." };
  }
  const hash = await hashPassword(password);
  let userId = existing?.id;
  if (existing) {
    await sql`update users set display_name = ${name}, password_hash = ${hash} where id = ${existing.id}`;
  } else {
    const [row] = await sql<{ id: string }[]>`
      insert into users (email, display_name, password_hash, notification_prefs) values (${email}, ${name}, ${hash}, '{}'::jsonb) returning id`;
    userId = row.id;
    await sql`insert into user_roles (user_id, role_key) values (${userId}, 'fan') on conflict do nothing`;
  }
  try {
    await issueOtp({ email, purpose: "verify_email", userId });
  } catch (e: any) {
    return { error: e.message };
  }
  await audit(userId!, "auth.register");
  redirect(`/verify?email=${encodeURIComponent(email)}`);
}

export async function verifyEmailAction(_: R, form: FormData): Promise<R> {
  const email = str(form.get("email")).toLowerCase();
  const code = str(form.get("code"));
  const next = safeNext(str(form.get("next")));
  const r = await verifyOtp(email, "verify_email", code);
  if (!r.ok) return { error: r.error };
  const u = (await sql<{ id: string; status: string; totp_enabled: boolean }[]>`
    update users set email_verified_at = now() where email = ${email} returning id, status, totp_enabled`)[0];
  if (!u) return { error: "Account not found." };
  if (u.status !== "active") return { error: "This account is suspended." };
  await audit(u.id, "auth.email_verified");
  await createSession(u.id, !u.totp_enabled, { authMethod: "email" });
  return afterLogin(u.id, next);
}

export async function resendOtpAction(email: string, purpose: "verify_email" | "reset_password" | "login" | "change_email"): Promise<R> {
  const e = email.toLowerCase().trim();
  const { ip } = await clientMeta();
  if (!rateLimit(`resend:${ip}`, 10, 3600_000)) return { error: "Too many requests." };
  if (purpose === "login") {
    const s = await getRawSession();
    if (!s || s.user.email !== e) return { error: "Not allowed." };
  }
  if (purpose === "change_email") {
    const s = await getRawSession();
    if (!s) return { error: "Not allowed." };
    const pending = (await sql<{ email: string }[]>`select email from otp_codes where user_id = ${s.user.id} and purpose = 'change_email' and consumed_at is null order by created_at desc limit 1`)[0];
    if (!pending || pending.email !== e) return { error: "Start the email change again." };
    const payload = { newEmail: e };
    const r = await issueOtp({ email: e, purpose, userId: s.user.id, payload }).catch((x) => ({ ok: false as const, cooldown: 0, error: String(x.message) }));
    return r.ok ? { ok: true, cooldown: r.cooldown, message: "New code sent." } : { error: ("error" in r && r.error) || `Wait ${r.cooldown}s before requesting another code.`, cooldown: r.cooldown };
  }
  const u = (await sql<{ id: string }[]>`select id from users where email = ${e}`)[0];
  if (!u) return { ok: true, message: "If that email has an account, a code is on its way.", cooldown: 60 };
  const r = await issueOtp({ email: e, purpose, userId: u.id }).catch((x) => ({ ok: false as const, cooldown: 0, error: String(x.message) }));
  return r.ok ? { ok: true, cooldown: r.cooldown, message: "New code sent." } : { error: ("error" in r && r.error) || `Wait ${r.cooldown}s before requesting another code.`, cooldown: r.cooldown };
}

// ───────────────────────── forgot / reset password ─────────────────────────

export async function forgotAction(_: R, form: FormData): Promise<R> {
  const id = str(form.get("identifier")).toLowerCase();
  const { ip } = await clientMeta();
  if (!rateLimit(`forgot:${ip}`, 6, 3600_000)) return { error: "Too many requests. Try later." };
  const u = (await sql<{ id: string; email: string | null }[]>`
    select id, email from users where email = ${id} or username = ${id} or ff_uid = ${id.replace(/\s/g, "")} limit 1`)[0];
  if (u && !u.email) return { error: "This guild account has no email linked. Ask your guild leader or an admin to reset your password." };
  if (u?.email) {
    const r = await issueOtp({ email: u.email, purpose: "reset_password", userId: u.id }).catch((e: Error) => ({ ok: false as const, cooldown: 0, error: e.message }));
    if (!r.ok && !r.cooldown) return { error: "error" in r && r.error ? r.error : "We couldn't send the email. Try again shortly." };
    if (!r.ok) return { error: "error" in r && r.error ? r.error : `Please wait ${r.cooldown}s before requesting another code.` };
    redirect(`/forgot/reset?email=${encodeURIComponent(u.email)}`);
  }
  // don't reveal whether an account exists
  redirect(`/forgot/reset?email=${encodeURIComponent(id.includes("@") ? id : "")}`);
}

export async function resetPasswordAction(_: R, form: FormData): Promise<R> {
  const email = str(form.get("email")).toLowerCase();
  const code = str(form.get("code"));
  const password = String(form.get("password") ?? "");
  const pw = passwordProblem(password);
  if (pw) return { error: pw };
  const r = await verifyOtp(email, "reset_password", code);
  if (!r.ok) return { error: r.error };
  const u = (await sql<{ id: string }[]>`
    update users set password_hash = ${await hashPassword(password)}, must_change_password = false, updated_at = now()
    where email = ${email} returning id`)[0];
  if (!u) return { error: "Account not found." };
  await revokeUserSessions(u.id, "password_reset");
  await audit(u.id, "auth.password_reset");
  redirect("/login?reset=1");
}

// ───────────────────────── change password (incl. forced first-login change) ─────────────────────────

export async function changePasswordAction(_: R, form: FormData): Promise<R> {
  const s = await getRawSession();
  if (!s) redirect("/login");
  if (s.user.totp_enabled && !s.mfaPassed) redirect("/login/2fa");
  const current = String(form.get("current") ?? "");
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const row = (await sql<{ password_hash: string | null }[]>`select password_hash from users where id = ${s.user.id}`)[0];
  if (row.password_hash && !(await verifyPassword(current, row.password_hash))) return { error: "Current password is wrong." };
  const pw = passwordProblem(password);
  if (pw) return { error: pw };
  if (password !== confirm) return { error: "Passwords don't match." };
  if (row.password_hash && (await verifyPassword(password, row.password_hash))) return { error: "Choose a different password from the current one." };
  await sql`update users set password_hash = ${await hashPassword(password)}, must_change_password = false, updated_at = now() where id = ${s.user.id}`;
  await revokeUserSessions(s.user.id, "password_changed", s.id);
  await rotateSession(s.id);
  await audit(s.user.id, "auth.password_changed");
  if (s.user.requires2fa && !s.user.totp_enabled) redirect("/account/2fa?required=1");
  return { ok: true, message: "Password updated. Other devices were signed out." };
}

// ───────────────────────── 2FA at login ─────────────────────────

export async function twoFactorAction(_: R, form: FormData): Promise<R> {
  const s = await getRawSession();
  if (!s) redirect("/login");
  const next = safeNext(str(form.get("next")));
  const method = str(form.get("method"));
  const code = str(form.get("code")).replace(/\s/g, "");
  if (!rateLimit(`2fa:${s.user.id}`, 8, 15 * 60_000)) return { error: "Too many attempts. Wait 15 minutes." };
  const u = (await sql<{ totp_secret: string | null }[]>`select totp_secret from users where id = ${s.user.id}`)[0];
  let ok = false;
  if (method === "recovery") {
    const codes = await sql<{ id: string; code_hash: string }[]>`select id, code_hash from recovery_codes where user_id = ${s.user.id} and used_at is null`;
    const h = hmac(code.toUpperCase().replace(/-/g, ""));
    const hit = codes.find((c) => safeEqual(c.code_hash, h));
    if (hit) {
      await sql`update recovery_codes set used_at = now() where id = ${hit.id}`;
      ok = true;
      await audit(s.user.id, "auth.recovery_code_used");
    }
  } else if (method === "email") {
    if (!s.user.email) return { error: "No email on this account." };
    const r = await verifyOtp(s.user.email, "login", code);
    if (!r.ok) return { error: r.error };
    ok = true;
  } else if (u.totp_secret) {
    ok = verifyTotp(decrypt(u.totp_secret), code);
  }
  if (!ok) {
    await audit(s.user.id, "auth.2fa_failed", null, { method });
    return { error: "That code didn't work." };
  }
  await markMfaPassed(s.id);
  await audit(s.user.id, "auth.2fa_passed", null, { method });
  const fresh = (await sql<{ must_change_password: boolean }[]>`select must_change_password from users where id = ${s.user.id}`)[0];
  if (fresh.must_change_password) redirect("/account/change-password");
  redirect(resolvePostLoginRedirect(next, s.user.roles));
}

export async function sendLoginEmailCode(): Promise<R> {
  const s = await getRawSession();
  if (!s?.user.email) return { error: "No email on this account." };
  const r = await issueOtp({ email: s.user.email, purpose: "login", userId: s.user.id }).catch((e) => ({ ok: false as const, cooldown: 0, error: String(e.message) }));
  if (!r.ok) return { error: ("error" in r && r.error) || `Wait ${r.cooldown}s.`, cooldown: r.cooldown };
  return { ok: true, cooldown: r.cooldown, message: `Code sent to ${s.user.email.replace(/(.{2}).+(@.+)/, "$1•••$2")}` };
}

// ───────────────────────── 2FA setup / disable ─────────────────────────

const SETUP_COOKIE = "pg_totp_setup";

export async function beginTotpSetup(): Promise<R> {
  const s = await getRawSession();
  if (!s || (s.user.totp_enabled && !s.mfaPassed)) return { error: "Login and complete verification first." };
  const secret = newTotpSecret();
  const jar = await cookies();
  const meta = await clientMeta();
  jar.set(SETUP_COOKIE, encrypt(`${s.user.id}:${secret}`), { httpOnly: true, sameSite: "lax", secure: shouldUseSecureCookie(meta.host, meta.proto), maxAge: 900, path: "/" });
  const uri = otpauthUri(secret, s.user.email || s.user.username || s.user.ff_uid || s.user.display_name);
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 240, color: { dark: "#07060b", light: "#ffffff" } });
  return { ok: true, data: { qr, secret: secret.match(/.{1,4}/g)!.join(" ") } };
}

export async function confirmTotpSetup(_: R, form: FormData): Promise<R> {
  const s = await getRawSession();
  if (!s) redirect("/login");
  if (s.user.totp_enabled && !s.mfaPassed) redirect("/login/2fa");
  const jar = await cookies();
  const raw = jar.get(SETUP_COOKIE)?.value;
  if (!raw) return { error: "Setup expired. Start again." };
  const [uid, secret] = decrypt(raw).split(":");
  if (uid !== s.user.id) return { error: "Setup mismatch. Start again." };
  if (!verifyTotp(secret, str(form.get("code")))) return { error: "Code didn't match. Check your phone's time and try again." };
  const codes = Array.from({ length: 10 }, () => token(6).toUpperCase().replace(/[^A-Z0-9]/g, "").padEnd(8, "X").slice(0, 8));
  await sql.begin(async (tx) => {
    await tx`update users set totp_secret = ${encrypt(secret)}, totp_enabled = true where id = ${s.user.id}`;
    await tx`delete from recovery_codes where user_id = ${s.user.id}`;
    for (const c of codes) await tx`insert into recovery_codes (user_id, code_hash) values (${s.user.id}, ${hmac(c)})`;
  });
  await markMfaPassed(s.id);
  jar.delete(SETUP_COOKIE);
  await audit(s.user.id, "auth.2fa_enabled");
  return { ok: true, data: { codes: codes.map((c) => `${c.slice(0, 4)}-${c.slice(4)}`) } };
}

export async function disableTotp(_: R, form: FormData): Promise<R> {
  const s = await getRawSession();
  if (!s || (s.user.totp_enabled && !s.mfaPassed)) return { error: "Login first." };
  if (s.user.requires2fa) return { error: "Two-factor authentication is mandatory for your role." };
  const u = (await sql<{ totp_secret: string | null; password_hash: string | null }[]>`select totp_secret, password_hash from users where id = ${s.user.id}`)[0];
  if (!u.totp_secret || !verifyTotp(decrypt(u.totp_secret), str(form.get("code")))) return { error: "Invalid authenticator code." };
  await sql`update users set totp_secret = null, totp_enabled = false where id = ${s.user.id}`;
  await sql`delete from recovery_codes where user_id = ${s.user.id}`;
  await audit(s.user.id, "auth.2fa_disabled");
  revalidatePath("/dashboard", "layout");
  return { ok: true, message: "Two-factor authentication turned off." };
}

export async function regenerateRecoveryCodes(_: R, form: FormData): Promise<R> {
  const s = await getRawSession();
  if (!s || !s.mfaPassed) return { error: "Login first." };
  const u = (await sql<{ totp_secret: string | null }[]>`select totp_secret from users where id = ${s.user.id}`)[0];
  if (!u.totp_secret || !verifyTotp(decrypt(u.totp_secret), str(form.get("code")))) return { error: "Invalid authenticator code." };
  const codes = Array.from({ length: 10 }, () => token(6).toUpperCase().replace(/[^A-Z0-9]/g, "").padEnd(8, "X").slice(0, 8));
  await sql`delete from recovery_codes where user_id = ${s.user.id}`;
  for (const c of codes) await sql`insert into recovery_codes (user_id, code_hash) values (${s.user.id}, ${hmac(c)})`;
  await audit(s.user.id, "auth.recovery_regenerated");
  return { ok: true, data: { codes: codes.map((c) => `${c.slice(0, 4)}-${c.slice(4)}`) } };
}

// ───────────────────────── email change ─────────────────────────

export async function startEmailChange(_: R, form: FormData): Promise<R> {
  const s = await getRawSession();
  if (!s || (s.user.totp_enabled && !s.mfaPassed)) return { error: "Login first." };
  const email = str(form.get("email")).toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email." };
  const row = (await sql<{ password_hash: string | null }[]>`select password_hash from users where id = ${s.user.id}`)[0];
  if (row.password_hash && !(await verifyPassword(password, row.password_hash))) return { error: "Password is wrong." };
  const taken = await sql`select 1 from users where email = ${email} and id <> ${s.user.id}`;
  if (taken.length) return { error: "That email is already used by another account." };
  const r = await issueOtp({ email, purpose: "change_email", userId: s.user.id, payload: { newEmail: email } }).catch((e) => ({ ok: false as const, cooldown: 0, error: String(e.message) }));
  if (!r.ok) return { error: ("error" in r && r.error) || `Wait ${r.cooldown}s.` };
  return { ok: true, data: { email }, message: "We sent a 6-digit code to the new address." };
}

export async function confirmEmailChange(_: R, form: FormData): Promise<R> {
  const s = await getRawSession();
  if (!s || (s.user.totp_enabled && !s.mfaPassed)) return { error: "Login first." };
  const email = str(form.get("email")).toLowerCase();
  const r = await verifyOtp(email, "change_email", str(form.get("code")));
  if (!r.ok) return { error: r.error };
  if (r.userId !== s.user.id) return { error: "This code belongs to another account." };
  await sql`
    update users
    set email = ${email},
        email_verified_at = now(),
        onboarding_progress = onboarding_progress || jsonb_build_object('email_verified_at', now(), 'last_step', 'email'),
        updated_at = now()
    where id = ${s.user.id}`;
  await audit(s.user.id, "auth.email_changed", null, { email });
  revalidatePath("/dashboard", "layout");
  revalidatePath("/account/connect");
  return { ok: true, message: "Email updated and verified." };
}

// ───────────────────────── sessions ─────────────────────────

export async function revokeMySession(sessionId: string): Promise<R> {
  const s = await getRawSession();
  if (!s || (s.user.totp_enabled && !s.mfaPassed)) return { error: "Login first." };
  await sql`
    update sessions
    set revoked_at = now(), revoke_reason = 'user_revoked_device'
    where user_id = ${s.user.id} and id = ${sessionId} and revoked_at is null`;
  revalidatePath("/dashboard/security");
  return { ok: true };
}

export async function revokeOtherSessions(): Promise<R> {
  const s = await getRawSession();
  if (!s || (s.user.totp_enabled && !s.mfaPassed)) return { error: "Login first." };
  await revokeUserSessions(s.user.id, "user_revoked_others", s.id);
  await audit(s.user.id, "auth.sessions_revoked");
  revalidatePath("/dashboard/security");
  return { ok: true, message: "Signed out of all other devices." };
}

export async function revokeAllSessionsAction() {
  const s = await getRawSession();
  if (!s || (s.user.totp_enabled && !s.mfaPassed)) redirect("/login");
  await revokeUserSessions(s.user.id, "user_signed_out_all");
  await audit(s.user.id, "auth.sessions_revoked_all");
  await destroySession("user_signed_out_all");
  redirect("/login?reason=signed_out_all");
}

export async function unlinkProvider(provider: "google" | "discord"): Promise<R> {
  const s = await getRawSession();
  if (!s || (s.user.totp_enabled && !s.mfaPassed)) return { error: "Login first." };
  const u = (await sql<{ password_hash: string | null; google_id: string | null; discord_id: string | null }[]>`select password_hash, google_id, discord_id from users where id = ${s.user.id}`)[0];
  const remaining = [u.password_hash, provider === "google" ? u.discord_id : u.google_id].filter(Boolean).length;
  if (!remaining) return { error: "Set a password first so you don't lose access to your account." };
  if (provider === "google") {
    await sql`
      update users
      set google_id = null,
          google_linked_at = null,
          onboarding_progress = onboarding_progress - 'google',
          updated_at = now()
      where id = ${s.user.id}`;
  } else {
    if (u.discord_id) {
      await syncDiscordMemberRoles(u.discord_id, [], false).catch(() => {});
    }
    await sql`
      update users
      set discord_id = null,
          discord_username = null,
          discord_linked_at = null,
          onboarding_progress = onboarding_progress - 'discord',
          updated_at = now()
      where id = ${s.user.id}`;
  }
  await audit(s.user.id, `auth.unlink_${provider}`);
  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/security");
  revalidatePath("/account/connect");
  return { ok: true };
}
