import "server-only";
import { sql } from "../db";
import { hmac, safeEqual, sixDigit } from "./crypto";
import { sendOtpEmail } from "../email";

export type OtpPurpose = "verify_email" | "reset_password" | "change_email" | "login" | "two_factor";

const VALID_MIN = 10;
const COOLDOWN_S = 60;
const MAX_ATTEMPTS = 5;
export const OTP_SEND_FAILED = "We couldn't send the email right now. Please try again in a minute, or continue with Google.";

/** Issues a 6-digit code. Returns seconds left on cooldown if called too soon. */
export async function issueOtp(opts: { email: string; purpose: OtpPurpose; userId?: string | null; payload?: Record<string, unknown> }) {
  const recent = await sql<{ created_at: Date }[]>`
    select created_at from otp_codes where email = ${opts.email} and purpose = ${opts.purpose}
    order by created_at desc limit 1`;
  if (recent[0]) {
    const wait = COOLDOWN_S - Math.floor((Date.now() - new Date(recent[0].created_at).getTime()) / 1000);
    if (wait > 0) return { ok: false as const, cooldown: wait };
  }
  const hourly = await sql<{ n: number }[]>`
    select count(*)::int as n from otp_codes where email = ${opts.email} and created_at > now() - interval '1 hour'`;
  if (hourly[0].n >= 8) return { ok: false as const, cooldown: 900, error: "Too many codes requested. Try again later." };

  const code = sixDigit();
  // invalidate previous unused codes for the same purpose
  const [row] = await sql<{ id: string }[]>`
    insert into otp_codes (user_id, email, purpose, code_hash, payload, expires_at)
    values (${opts.userId ?? null}, ${opts.email}, ${opts.purpose}, ${hmac(code)}, ${sql.json((opts.payload ?? {}) as never)},
            now() + ${VALID_MIN + " minutes"}::interval)
    returning id`;
  try {
    await sendOtpEmail(opts.email, opts.purpose, code);
  } catch (e) {
    // Not delivered: drop this code so the user isn't stuck behind a cooldown for an email that never arrived.
    await sql`delete from otp_codes where id = ${row.id}`.catch(() => {});
    console.error("[otp] send failed:", (e as Error).message);
    throw new Error(OTP_SEND_FAILED);
  }
  // Only now retire older codes, so a failed send never invalidates a code the user already has.
  await sql`update otp_codes set consumed_at = now()
            where email = ${opts.email} and purpose = ${opts.purpose} and consumed_at is null and id <> ${row.id}`;
  return { ok: true as const, cooldown: COOLDOWN_S };
}

export type OtpCheck =
  | { ok: true; userId: string | null; payload: Record<string, unknown> }
  | { ok: false; error: string };

export async function verifyOtp(email: string, purpose: OtpPurpose, code: string): Promise<OtpCheck> {
  const rows = await sql<{ id: string; user_id: string | null; code_hash: string; attempts: number; expires_at: Date; payload: Record<string, unknown> }[]>`
    select id, user_id, code_hash, attempts, expires_at, payload from otp_codes
    where email = ${email} and purpose = ${purpose} and consumed_at is null
    order by created_at desc limit 1`;
  const row = rows[0];
  if (!row) return { ok: false, error: "No active code. Request a new one." };
  if (new Date(row.expires_at).getTime() < Date.now()) return { ok: false, error: "This code has expired. Request a new one." };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, error: "Too many wrong attempts. Request a new code." };
  const clean = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean) || !safeEqual(hmac(clean), row.code_hash)) {
    await sql`update otp_codes set attempts = attempts + 1 where id = ${row.id}`;
    const left = MAX_ATTEMPTS - row.attempts - 1;
    return { ok: false, error: left > 0 ? `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Too many wrong attempts. Request a new code." };
  }
  await sql`update otp_codes set consumed_at = now() where id = ${row.id}`;
  return { ok: true, userId: row.user_id, payload: row.payload };
}
