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

function create() {
  const { url, prepare } = resolveUrl();
  // In transaction mode an open client connection holds no Postgres backend, so a page's parallel
  // queries can each get their own connection instead of queueing three at a time.
  const transaction = !prepare;
  return postgres(url, {
    prepare,
    max: Number(process.env.DB_POOL_MAX) || (transaction ? 10 : serverless ? 3 : 6),
    idle_timeout: transaction ? 30 : serverless ? 5 : 20,
    connect_timeout: 10,
    connection: { search_path: "pavani,public" },
    onnotice: () => {},
    transform: { undefined: null },
  });
}

export const sql = (globalThis.__pavaniSql ??= create());

export type Sql = typeof sql;
