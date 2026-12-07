import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";

function key() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET missing — run npm run vapid");
  return createHash("sha256").update(s).digest();
}

export function sha256(v: string) {
  return createHash("sha256").update(v).digest("hex");
}

export function hmac(v: string) {
  return createHmac("sha256", key()).update(v).digest("hex");
}

/** Unguessable token that lets a guest applicant check their guild application status. */
export function applicationToken(id: string) {
  return hmac(`app:${id}`).slice(0, 24);
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export function decrypt(payload: string) {
  const [iv, tag, data] = payload.split(".");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

export function token(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function sixDigit() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
export function tempPassword(len = 12) {
  let out = "";
  for (let i = 0; i < len; i++) out += ALPHA[randomInt(0, ALPHA.length)];
  // guarantee a digit and a symbol so it passes the policy
  return out.slice(0, len - 2) + String(randomInt(2, 10)) + "!@#$%&"[randomInt(0, 6)];
}

export function hashPassword(pw: string) {
  return bcrypt.hash(pw, 12);
}
export function verifyPassword(pw: string, hash: string | null) {
  if (!hash) return Promise.resolve(false);
  return bcrypt.compare(pw, hash);
}

export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return "Password must be at least 8 characters.";
  if (pw.length > 128) return "Password is too long.";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "Use letters and at least one number.";
  return null;
}
