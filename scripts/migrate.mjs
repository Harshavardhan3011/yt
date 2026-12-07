// Applies db/*.sql in order, once each. Uses DIRECT_URL (port 5432) when present.
import postgres from "postgres";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL / DIRECT_URL missing in .env");
  process.exit(1);
}
const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });

try {
  await sql`create schema if not exists pavani`;
  await sql`create table if not exists pavani._migrations (name text primary key, applied_at timestamptz not null default now())`;
  const dir = path.resolve("db");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const done = new Set((await sql`select name from pavani._migrations`).map((r) => r.name));
  for (const file of files) {
    if (done.has(file)) {
      console.log(`✓ ${file} (already applied)`);
      continue;
    }
    const text = await readFile(path.join(dir, file), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into pavani._migrations (name) values (${file})`;
    });
    console.log(`✓ ${file} applied`);
  }
  console.log("Database is up to date.");
} catch (err) {
  console.error("Migration failed:", err.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
