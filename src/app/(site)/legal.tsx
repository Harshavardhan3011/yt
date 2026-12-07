import { sql } from "@/lib/db";
import { Markdown } from "@/components/markdown";

export async function LegalBody({ page, fallback }: { page: string; fallback: string }) {
  const rows = await sql<{ body: string; updated_at: Date }[]>`
    select body, updated_at from content_items where kind = 'legal' and data->>'page' = ${page} and status = 'published' order by updated_at desc limit 1`;
  return (
    <section className="mx-auto max-w-3xl px-5 pb-24">
      <div className="prose-pg">
        <Markdown text={rows[0]?.body || fallback} />
      </div>
      {rows[0] ? <p className="mt-8 text-xs text-dim">Last updated {rows[0].updated_at.toDateString()}</p> : null}
    </section>
  );
}
