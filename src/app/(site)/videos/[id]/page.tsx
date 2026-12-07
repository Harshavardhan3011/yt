import { notFound } from "next/navigation";
import Link from "next/link";
import { Calendar, Clock, Eye, MessageSquare, ThumbsUp } from "lucide-react";
import { getVideo, listVideos } from "@/lib/youtube";
import { VideoCard } from "@/components/site/ui";
import { ShareButton } from "@/components/share-button";
import { FavButton } from "@/components/fav-button";
import { getSession } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { compact, duration, fmtDateTime } from "@/lib/utils";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await getVideo(id);
  return v ? { title: v.title, openGraph: { images: v.thumbnail ? [v.thumbnail] : [] } } : { title: "Video" };
}

function linkify(text: string) {
  return text.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="text-ember-2 underline">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

export default async function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w-]{11}$/.test(id)) notFound();
  const v = await getVideo(id);
  if (!v) notFound();
  const session = await getSession();
  const [related, fav] = await Promise.all([
    listVideos({ kind: v.kind === "short" ? "short" : ["video", "replay"], category: v.categories[0], limit: 7 }),
    session ? sql`select 1 from favourites where user_id = ${session.user.id} and video_id = ${id}` : Promise.resolve([]),
  ]);

  return (
    <section className="mx-auto max-w-7xl px-5 pb-24 pt-28">
      <div className="grid gap-8 xl:grid-cols-[1fr_360px]">
        <div>
          <div className={`overflow-hidden rounded-3xl border border-line bg-black ${v.kind === "short" ? "mx-auto max-w-sm" : ""}`} data-reveal="scale">
            <div className={v.kind === "short" ? "aspect-[9/16]" : "aspect-video"}>
              <iframe
                src={`https://www.youtube.com/embed/${v.id}?playsinline=1&rel=0`}
                title={v.title}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                className="size-full"
              />
            </div>
          </div>
          <div className="mt-6" data-reveal="up">
            <div className="flex flex-wrap gap-2">
              {v.kind === "live" ? <span className="chip chip-live">● Live</span> : null}
              {v.kind === "replay" ? <span className="chip">Live replay</span> : null}
              {v.kind === "short" ? <span className="chip">Short</span> : null}
              {v.categories.map((c) => (
                <Link key={c} href={`/videos?type=${c}`} className="chip chip-fire capitalize">
                  {c}
                </Link>
              ))}
            </div>
            <h1 className="mt-3 font-display text-2xl font-bold sm:text-3xl">{v.title}</h1>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
              {v.views !== null ? <span className="flex items-center gap-1.5"><Eye className="size-4" /> {compact(v.views)} views</span> : null}
              {v.likes !== null ? <span className="flex items-center gap-1.5"><ThumbsUp className="size-4" /> {compact(v.likes)}</span> : null}
              {v.comments !== null ? <span className="flex items-center gap-1.5"><MessageSquare className="size-4" /> {compact(v.comments)}</span> : null}
              {v.duration_s ? <span className="flex items-center gap-1.5"><Clock className="size-4" /> {duration(v.duration_s)}</span> : null}
              <span className="flex items-center gap-1.5"><Calendar className="size-4" /> {fmtDateTime(v.actual_start ?? v.published_at)}</span>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noopener noreferrer" className="btn btn-fire btn-sm">Open on YouTube</a>
              <FavButton videoId={v.id} initial={fav.length > 0} signedIn={!!session} />
              <ShareButton url={`/videos/${v.id}`} title={v.title} />
            </div>
            {v.description ? (
              <div className="card mt-6 whitespace-pre-line break-words p-5 text-sm leading-relaxed text-muted">{linkify(v.description)}</div>
            ) : null}
          </div>
        </div>
        <aside>
          <div className="mb-4 font-display text-lg font-bold tracking-wide">More like this</div>
          <div className="grid gap-4" data-stagger="">
            {related
              .filter((r) => r.id !== v.id)
              .slice(0, 6)
              .map((r) => (
                <VideoCard key={r.id} v={r} />
              ))}
          </div>
        </aside>
      </div>
    </section>
  );
}
