import "server-only";
import { sql } from "./db";
import { clientMeta } from "./auth/session";

export async function audit(actorId: string | null, action: string, target?: string | null, meta: Record<string, unknown> = {}) {
  let ip: string | null = null;
  try {
    ip = (await clientMeta()).ip;
  } catch {
    /* outside a request (background job) */
  }
  await sql`insert into audit_log (actor_id, action, target, meta, ip)
            values (${actorId}, ${action}, ${target ?? null}, ${sql.json(meta as never)}, ${ip})`.catch(() => {});
}

// Simple in-memory limiter (per server instance) for login/OTP endpoints.
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    return true;
  }
  b.n++;
  if (buckets.size > 5000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  return b.n <= max;
}
