import postgres from "postgres";
import { waitUntil } from "@vercel/functions";

declare global {
  var __pavaniSql: ReturnType<typeof postgres> | undefined;
}

const serverless = !!process.env.VERCEL;

/**
 * Supabase pooler, same host, two ports:
 * - 5432 session mode (used): one Postgres backend per client connection, prepared statements work,
 *   capped at the project's pool_size (15 client connections in total).
 * - 6543 transaction mode: postgres.js sends each parametrised query as Parse/Describe/Flush and then
 *   Bind/Execute in a second round trip. Supavisor wedges on that split from Vercel (same region,
 *   very low latency): those queries never answer and the page hangs. Only via DB_POOL_MODE=transaction.
 *
 * Use the pooler URL (…pooler.supabase.com) on Vercel: the direct db.<ref>.supabase.co host is
 * IPv6-only and Vercel functions can't reach it.
 */
function resolveUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const url = new URL(raw);
  if (!url.hostname.endsWith(".pooler.supabase.com")) return { url: raw, prepare: url.port !== "6543" };
  const transaction = process.env.DB_POOL_MODE === "transaction";
  url.port = transaction ? "6543" : "5432";
  return { url: url.toString(), prepare: !transaction };
}

// Seconds an unused connection stays open. Short on Vercel so instances release session slots quickly.
const IDLE_S = serverless ? 2 : 20;

function create() {
  const { url, prepare } = resolveUrl();
  return postgres(url, {
    prepare,
    // All instances (and a local dev server) share 15 session slots: keep each small.
    max: Number(process.env.DB_POOL_MAX) || (serverless ? 2 : 3),
    idle_timeout: IDLE_S,
    connect_timeout: 10,
    connection: { search_path: "pavani,public" },
    onnotice: () => {},
    transform: { undefined: null },
  });
}

export type Sql = ReturnType<typeof postgres>;

/**
 * Vercel freezes an instance once a request (and its waitUntil work) is done, and timers don't run
 * while frozen. Two consequences, two guards:
 * 1. Drain before freeze: after each use, keep the request alive until idle_timeout has closed the
 *    pool's connections (what @vercel/functions' attachDatabasePool does for `pg`). Otherwise a
 *    frozen instance keeps its session slots and the pool runs out (EMAXCONNSESSION).
 * 2. Fresh pool after a freeze: if the instance was quiet longer than idle_timeout yet connections
 *    are left, they may be dead (the network drops them silently and a query on one never answers),
 *    so start a new pool and let the old one close in the background.
 */
function vercelPool(): Sql {
  let pool = create();
  let lastUse = Date.now();
  let hold: { timer: ReturnType<typeof setTimeout>; done: () => void } | null = null;

  const keepAwake = () => {
    if (hold) {
      clearTimeout(hold.timer);
      hold.done();
    }
    let done!: () => void;
    const p = new Promise<void>((r) => (done = r));
    // idle_timeout counts from when a query finishes, so leave room for the query itself.
    const timer = setTimeout(() => {
      hold = null;
      done();
    }, IDLE_S * 1000 + 1500);
    hold = { timer, done };
    try {
      waitUntil(p);
    } catch {
      /* outside a request (build, scripts): nothing to keep alive */
    }
  };

  const current = () => {
    const now = Date.now();
    if (now - lastUse > IDLE_S * 1000 + 1500) {
      const old = pool;
      pool = create();
      void old.end({ timeout: 5 }).catch(() => {});
    }
    lastUse = now;
    keepAwake();
    return pool;
  };

  return new Proxy(pool, {
    apply: (_target, _this, args) => (current() as unknown as (...a: unknown[]) => unknown)(...args),
    get: (_target, prop) => {
      const p = current();
      const v = Reflect.get(p, prop);
      return typeof v === "function" ? v.bind(p) : v;
    },
  });
}

export const sql: Sql = (globalThis.__pavaniSql ??= serverless ? vercelPool() : create());
