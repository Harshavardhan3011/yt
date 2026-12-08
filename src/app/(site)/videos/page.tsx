import Link from "next/link";
import { Search } from "lucide-react";
import { listVideos } from "@/lib/youtube";
import { Empty, PageHero, ShortCard, VideoCard } from "@/components/site/ui";
import { cn } from "@/lib/utils";
import { ScrollRow } from "@/components/scroll-row";

export const metadata = { title: "Videos" };
export const dynamic = "force-dynamic";

const TABS = [
  { key: "latest", label: "Latest" },
  { key: "popular", label: "Popular" },
  { key: "featured", label: "Featured" },
  { key: "replay", label: "Live streams" },
  { key: "short", label: "Shorts" },
  { key: "gameplay", label: "Gameplay" },
  { key: "reactions", label: "Reactions" },
  { key: "highlights", label: "Highlights" },
];
const PER = 24;

export default async function VideosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const type = sp.type ?? "latest";
  const q = sp.q?.slice(0, 80) ?? "";
  const sort = (sp.sort as "latest" | "popular" | "oldest" | "liked") ?? (type === "popular" ? "popular" : "latest");
  const page = Math.max(1, Number(sp.page) || 1);
  const opts: Parameters<typeof listVideos>[0] = { q: q || undefined, sort, limit: PER * page };
  if (type === "short") opts.kind = "short";
  else if (type === "replay") opts.kind = ["replay", "live"];
  else if (type === "featured") opts.featured = true;
  else if (["gameplay", "reactions", "highlights"].includes(type)) {
    opts.category = type;
    opts.kind = ["video", "replay"];
  } else opts.kind = ["video", "replay", "live"];
  const videos = await listVideos(opts);
  const qs = (o: Record<string, string>) => "?" + new URLSearchParams({ type, ...(q ? { q } : {}), sort, ...o }).toString();

  return (
    <>
      <PageHero eyebrow="Watch" title="Videos" sub="Every upload from the channel — search, filter and save your favourites." />
      <section className="mx-auto max-w-7xl px-5 pb-24">
        <div className="sticky top-20 z-30 -mx-5 mb-8 border-y border-line/60 bg-void/85 px-5 py-3 backdrop-blur-xl">
          <ScrollRow outerClassName="-mx-1" className="flex gap-2 px-1">
            {TABS.map((t) => (
              <Link
                key={t.key}
                aria-current={type === t.key ? "page" : undefined}
                href={`/videos?${new URLSearchParams({ type: t.key, ...(q ? { q } : {}) })}`}
                className={cn("chip shrink-0 px-4 py-2 text-[11px]", type === t.key ? "chip-fire" : "hover:text-text")}
                scroll={false}
              >
                {t.label}
              </Link>
            ))}
          </ScrollRow>
          <form className="mt-3 flex flex-wrap gap-2" action="/videos">
            <input type="hidden" name="type" value={type} />
            <label className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-dim" />
              <input name="q" defaultValue={q} placeholder="Search videos…" className="input pl-9" />
            </label>
            <select name="sort" defaultValue={sort} className="select w-auto">
              <option value="latest">Newest</option>
              <option value="popular">Most viewed</option>
              <option value="liked">Most liked</option>
              <option value="oldest">Oldest</option>
            </select>
            <button className="btn btn-fire">Search</button>
          </form>
        </div>

        {videos.length ? (
          type === "short" ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5" data-stagger="">
              {videos.map((v) => (
                <ShortCard key={v.id} v={v} />
              ))}
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" data-stagger="">
              {videos.map((v) => (
                <VideoCard key={v.id} v={v} />
              ))}
            </div>
          )
        ) : (
          <Empty title={q ? "No matches" : "Nothing here yet"}>{q ? `No videos match “${q}”.` : "Videos appear after the YouTube sync runs."}</Empty>
        )}
        {videos.length >= PER * page ? (
          <div className="mt-10 text-center">
            <Link href={`/videos${qs({ page: String(page + 1) })}`} scroll={false} className="btn btn-ghost">
              Load more
            </Link>
          </div>
        ) : null}
      </section>
    </>
  );
}
