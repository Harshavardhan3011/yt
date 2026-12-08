import Link from "next/link";
import { contentByKind } from "@/lib/data";
import { sql } from "@/lib/db";
import { cached } from "@/lib/cache";
import { Empty, PageHero } from "@/components/site/ui";
import { cn } from "@/lib/utils";
import { ScrollRow } from "@/components/scroll-row";

export const metadata = { title: "Gallery" };
export const dynamic = "force-dynamic";

const CATS = [
  { key: "all", label: "All" },
  { key: "screenshots", label: "Gaming screenshots" },
  { key: "fanart", label: "Fan art" },
  { key: "guild", label: "Guild photos" },
  { key: "achievements", label: "Achievements" },
];

export default async function GalleryPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c = "all" } = await searchParams;
  const [items, fanart] = await Promise.all([
    cached("content:gallery", 30_000, () => contentByKind("gallery")),
    cached("gallery:fanart", 30_000, () =>
      sql<{ id: string; media_urls: string[]; body: string; author: string | null }[]>`
        select p.id, p.media_urls, p.body, u.display_name as author from posts p left join users u on u.id = p.author_id
        where p.kind = 'fanart' and p.status = 'published' and p.visibility = 'public' and cardinality(p.media_urls) > 0
        order by p.featured desc, p.created_at desc limit 60`.then((r) => [...r]),
    ),
  ]);
  const all = [
    ...items.filter((i) => i.media_url).map((i) => ({ id: i.id, src: i.media_url!, title: i.title, cat: i.data?.category ?? "screenshots", by: null as string | null })),
    ...fanart.map((p) => ({ id: p.id, src: p.media_urls[0], title: p.body.slice(0, 80), cat: "fanart", by: p.author })),
  ];
  const shown = c === "all" ? all : all.filter((x) => x.cat === c);

  return (
    <>
      <PageHero eyebrow="Moments" title="Gallery" sub="Screenshots, fan art, guild photos and big wins." accent="magenta">
        <Link href="/community?compose=fanart" className="btn btn-fire">Submit fan art</Link>
      </PageHero>
      <section className="mx-auto max-w-7xl px-5 pb-24">
        <ScrollRow outerClassName="mb-8" className="flex gap-2">
          {CATS.map((x) => (
            <Link key={x.key} href={`/gallery?c=${x.key}`} scroll={false} aria-current={c === x.key ? "page" : undefined} className={cn("chip shrink-0 px-4 py-2", c === x.key && "chip-fire")}>
              {x.label}
            </Link>
          ))}
        </ScrollRow>
        {shown.length ? (
          <div className="columns-2 gap-4 sm:columns-3 lg:columns-4 [&>*]:mb-4">
            {shown.map((x, i) => (
              <a key={x.id + i} href={x.src} target="_blank" rel="noopener noreferrer" className="group relative block break-inside-avoid overflow-hidden rounded-2xl border border-line" data-reveal="up">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={x.src} alt={x.title} loading="lazy" className="w-full transition duration-700 group-hover:scale-105" />
                <div className="absolute inset-0 flex items-end bg-gradient-to-t from-void/90 via-transparent p-3 opacity-0 transition group-hover:opacity-100">
                  <div className="text-sm">
                    <div className="font-semibold">{x.title}</div>
                    {x.by ? <div className="text-xs text-muted">by {x.by}</div> : null}
                  </div>
                </div>
              </a>
            ))}
          </div>
        ) : (
          <Empty title="No images yet">Approved fan art and official screenshots will appear here.</Empty>
        )}
      </section>
    </>
  );
}
