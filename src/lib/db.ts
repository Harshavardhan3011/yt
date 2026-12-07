import postgres from "postgres";

declare global {
  var __pavaniSql: ReturnType<typeof postgres> | undefined;
}

/**
 * Supabase's *transaction* pooler (port 6543) breaks postgres.js's describe → bind round trip
 * for parametrised queries under concurrency: connections wedge in `ClientRead` and pages hang
 * for minutes. The *session* pooler (same host, port 5432) handles it correctly and supports
 * prepared statements, so a 6543 URL is switched to session mode unless DB_POOL_MODE=transaction.
 */
function resolveUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const url = new URL(raw);
  const transaction = url.port === "6543";
  if (transaction && process.env.DB_POOL_MODE !== "transaction") {
    url.port = "5432";
    return { url: url.toString(), prepare: true };
  }
  return { url: raw, prepare: !transaction };
}

function create() {
  const { url, prepare } = resolveUrl();
  return postgres(url, {
    prepare,
    max: Number(process.env.DB_POOL_MAX) || 6,
    idle_timeout: 20,
    connect_timeout: 15,
    connection: { search_path: "pavani,public" },
    onnotice: () => {},
    transform: { undefined: null },
  });
}

export const sql = globalThis.__pavaniSql ?? create();
if (process.env.NODE_ENV !== "production") globalThis.__pavaniSql = sql;

export type Sql = typeof sql;
