import { ytThumb } from "@/lib/utils";
import Link from "next/link";
import { ListVideo } from "lucide-react";
import { sql } from "@/lib/db";
import { cached } from "@/lib/cache";
import { listVideos } from "@/lib/youtube";
import { Empty, PageHero, VideoCard } from "@/components/site/ui";

export const metadata = { title: "Playlists" };
export const dynamic = "force-dynamic";

type Pl = { id: string; title: string; description: string; thumbnail: string | null; item_count: number | null; video_ids: string[] };

export default async function PlaylistsPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p } = await searchParams;
  const playlists = await cached("yt:playlists", 120_000, () => sql<Pl[]>`select id, title, description, thumbnail, item_count, video_ids from yt_playlists order by title`.then((r) => [...r]));
  const active = playlists.find((x) => x.id === p) ?? null;
  const videos = active ? await listVideos({ ids: active.video_ids, limit: 50 }) : [];

  return (
    <>
      <PageHero eyebrow="Curated" title="Playlists" sub="Official playlists from the YouTube channel." />
      <section className="mx-auto max-w-7xl px-5 pb-24">
        {playlists.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-stagger="">
            {playlists.map((pl) => (
              <Link
                key={pl.id}
                href={`/playlists?p=${pl.id}`}
                scroll={false}
                className={`group relative overflow-hidden rounded-2xl border bg-panel transition ${pl.id === p ? "border-ember" : "border-line hover:border-ember/50"}`}
               
              >
                <div className="relative aspect-video">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {pl.thumbnail ? <img src={ytThumb(pl.thumbnail)} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <div className="size-full bg-panel-2" />}
                  <div className="absolute inset-y-0 right-0 grid w-1/3 place-items-center bg-void/80 backdrop-blur">
                    <div className="text-center">
                      <ListVideo className="mx-auto size-6 text-ember" />
                      <div className="mt-1 font-display text-xl font-bold">{pl.item_count ?? pl.video_ids.length}</div>
                    </div>
                  </div>
                </div>
                <div className="p-4 font-semibold">{pl.title}</div>
              </Link>
            ))}
          </div>
        ) : (
          <Empty title="No playlists yet">Public playlists sync from YouTube every few hours.</Empty>
        )}
        {active ? (
          <div className="mt-14">
            <h2 className="h-display mb-2 text-3xl">{active.title}</h2>
            {active.description ? <p className="mb-6 max-w-3xl text-muted">{active.description}</p> : null}
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {active.video_ids
                .map((id) => videos.find((v) => v.id === id))
                .filter(Boolean)
                .map((v) => (
                  <VideoCard key={v!.id} v={v!} />
                ))}
            </div>
          </div>
        ) : null}
      </section>
    </>
  );
}
