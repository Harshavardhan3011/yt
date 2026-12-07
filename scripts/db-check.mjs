import postgres from "postgres";
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 4, connection: { search_path: "pavani,public" } });
let t = Date.now();
await sql`select 1`;
console.log("first query ms", Date.now() - t);
for (let i = 0; i < 3; i++) {
  t = Date.now();
  await sql`select 1`;
  console.log("query ms", Date.now() - t);
}
const r = await sql`select (select count(*) from yt_videos) as videos, (select count(*) from yt_events) as events, (select count(*) from broadcasts) as bc, (select string_agg(key, ',') from settings where key like 'health:%' or key like 'yt:%') as keys`;
console.log(r[0]);
const h = await sql`select key, value from settings where key like 'health:job:%'`;
for (const x of h) console.log(x.key, JSON.stringify(x.value));
await sql.end();
