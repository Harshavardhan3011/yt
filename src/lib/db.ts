import postgres from "postgres";

declare global {
  var __pavaniSql: ReturnType<typeof postgres> | undefined;
}

// Serverless (Vercel): many short-lived instances share Supabase's pooler, so keep each small.
const serverless = !!process.env.VERCEL;

/**
 * Supabase pooler, same host, two ports:
 * - 6543 transaction mode: a Postgres backend is lent per transaction, so idle or frozen
 *   serverless instances hold none. Prepared statements aren't allowed there (prepare:false).
 * - 5432 session mode: one backend per client connection, capped at the project's pool_size (15).
 *   Suspended Vercel instances keep those slots, which exhausts the pool (EMAXCONNSESSION).
 *
 * Vercel therefore uses transaction mode; a long-running server (local dev, the bot host) uses
 * session mode with prepared statements. DB_POOL_MODE=session|transaction overrides either way.
 *
 * Use the pooler URL (…pooler.supabase.com) on Vercel: the direct db.<ref>.supabase.co host is
 * IPv6-only and Vercel functions can't reach it.
 */
function resolveUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const url = new URL(raw);
  if (!url.hostname.endsWith(".pooler.supabase.com")) return { url: raw, prepare: url.port !== "6543" };
  const mode = process.env.DB_POOL_MODE || (serverless ? "transaction" : "session");
  url.port = mode === "transaction" ? "6543" : "5432";
  return { url: url.toString(), prepare: mode !== "transaction" };
}

const IDLE_S = serverless ? 5 : 20;

function create() {
  const { url, prepare } = resolveUrl();
  return postgres(url, {
    prepare,
    max: Number(process.env.DB_POOL_MAX) || (serverless ? 3 : 6),
    idle_timeout: IDLE_S,
    connect_timeout: 10,
    connection: { search_path: "pavani,public" },
    onnotice: () => {},
    transform: { undefined: null },
  });
}

export type Sql = ReturnType<typeof postgres>;

/**
 * Vercel freezes an instance between requests. Timers don't run while frozen, so pooled sockets
 * aren't closed by idle_timeout; the network drops them silently, and the next query written to
 * one waits forever (the page never responds). So when an instance has been quiet for longer than
 * idle_timeout, its connections should already be gone: treat any that are left as dead, start a
 * fresh pool, and let the old one close in the background.
 */
function rotatingPool(): Sql {
  let pool = create();
  let lastUse = Date.now();
  const current = () => {
    const now = Date.now();
    if (now - lastUse > IDLE_S * 1000) {
      const old = pool;
      pool = create();
      void old.end({ timeout: 5 }).catch(() => {});
    }
    lastUse = now;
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

export const sql: Sql = (globalThis.__pavaniSql ??= serverless ? rotatingPool() : create());
