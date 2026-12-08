import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, EmptyNote } from "@/components/dash/ui";
import { FavButton } from "@/components/fav-button";
import { compact, duration, fmtDate, ytThumb } from "@/lib/utils";

export default async function SavedPage() {
  const { user: u } = await requireUser("/dashboard/saved");
  const rows = await sql<{ id: string; title: string; thumbnail: string | null; kind: string; views: number | null; duration_s: number | null; published_at: Date | null }[]>`
    select v.id, v.title, v.thumbnail, v.kind, v.views, v.duration_s, v.published_at
    from favourites f join yt_videos v on v.id = f.video_id
    where f.user_id = ${u.id} and not v.hidden order by f.created_at desc`;
  return (
    <div>
      <DashHeader eyebrow="Watch later" title="Saved videos" desc="Videos, Shorts and replays you bookmarked." />
      {rows.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((v) => (
            <div key={v.id} className="card overflow-hidden">
              <Link href={`/videos/${v.id}`} className="relative block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ytThumb(v.thumbnail ?? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`)} alt="" loading="lazy" decoding="async" className="aspect-video w-full object-cover" />
                {v.duration_s ? <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 text-xs font-semibold text-white">{duration(v.duration_s)}</span> : null}
              </Link>
              <div className="flex items-start gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <Link href={`/videos/${v.id}`} className="line-clamp-2 font-semibold">{v.title}</Link>
                  <div className="mt-1 text-xs text-muted">
                    <span className="">{v.kind}</span> · {compact(v.views)} views · {fmtDate(v.published_at)}
                  </div>
                </div>
                <FavButton videoId={v.id} initial signedIn />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyNote>
          Nothing saved yet. Tap the bookmark on any <Link href="/videos" className="text-ember-2">video</Link> to keep it here.
        </EmptyNote>
      )}
    </div>
  );
}
