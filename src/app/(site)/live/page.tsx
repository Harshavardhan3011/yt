import Link from "next/link";
import { Clock, Eye, Radio, ThumbsUp } from "lucide-react";
import { getLiveState, listVideos, upcomingStreams } from "@/lib/youtube";
import { PageHero, VideoCard, Empty } from "@/components/site/ui";
import { Countdown, LiveTimer } from "@/components/countdown";
import { PushButton } from "@/components/push-button";
import { ShareButton } from "@/components/share-button";
import { LiveRefresher } from "@/components/live-refresher";
import { compact, fmtDateTime, siteUrl, ytThumb } from "@/lib/utils";

export const metadata = { title: "Live" };
export const dynamic = "force-dynamic";

export default async function LivePage() {
  const [live, upcoming, replays] = await Promise.all([getLiveState(), upcomingStreams(), listVideos({ kind: "replay", limit: 9 })]);
  const isLive = live.status === "live" && live.videoId;
  const next = upcoming[0];
  const host = new URL(siteUrl()).hostname;

  return (
    <>
      <LiveRefresher status={live.status} />
      <PageHero eyebrow="YouTube live hub" title={isLive ? "Live now" : next ? "Up next" : "Stream offline"} sub="Scheduled and surprise streams are detected automatically, around the clock." accent="magenta">
        <div className="flex flex-wrap gap-3">
          <PushButton label="Get live alerts" />
          <Link href="/schedule" className="btn btn-ghost">Stream schedule</Link>
        </div>
      </PageHero>

      <section className="mx-auto max-w-7xl px-5 pb-16">
        {isLive ? (
          <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
            <div className="overflow-hidden rounded-3xl border border-blaze/40 bg-black" data-reveal="scale">
              <div className="aspect-video">
                <iframe
                  src={`https://www.youtube.com/embed/${live.videoId}?autoplay=1&playsinline=1`}
                  title={live.title ?? "Live stream"}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  className="size-full"
                />
              </div>
              <div className="flex flex-wrap items-start justify-between gap-4 p-5">
                <div className="min-w-0">
                  <span className="chip chip-live">● Live</span>
                  <h2 className="mt-3 font-display text-2xl font-bold">{live.title}</h2>
                  <div className="mt-2 flex flex-wrap gap-4 text-sm text-muted">
                    {live.startedAt ? (
                      <span className="flex items-center gap-1.5">
                        <Clock className="size-4" /> Started {fmtDateTime(live.startedAt)} · <LiveTimer since={live.startedAt} />
                      </span>
                    ) : null}
                    {live.viewers !== null ? (
                      <span className="flex items-center gap-1.5">
                        <Eye className="size-4" /> {compact(live.viewers)} watching
                      </span>
                    ) : null}
                    {live.likes !== null ? (
                      <span className="flex items-center gap-1.5">
                        <ThumbsUp className="size-4" /> {compact(live.likes)}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a href={`https://www.youtube.com/watch?v=${live.videoId}`} target="_blank" rel="noopener noreferrer" className="btn btn-fire btn-sm">
                    <Radio className="size-4" /> Watch on YouTube
                  </a>
                  <ShareButton url={`https://www.youtube.com/watch?v=${live.videoId}`} title={live.title ?? "PAVANI GAMING is live"} />
                </div>
              </div>
            </div>
            <div className="overflow-hidden rounded-3xl border border-line bg-panel" data-reveal="right">
              <div className="border-b border-line px-4 py-3 text-xs font-semibold text-muted">Live chat</div>
              <iframe
                src={`https://www.youtube.com/live_chat?v=${live.videoId}&embed_domain=${host}`}
                title="Live chat"
                className="h-[520px] w-full xl:h-[calc(100%-44px)]"
              />
              <p className="px-4 pb-3 text-[11px] text-dim">Chat loads where YouTube allows embedding. Sign in to YouTube to chat.</p>
            </div>
          </div>
        ) : next ? (
          <div className="grid items-center gap-8 overflow-hidden rounded-3xl border border-line bg-panel lg:grid-cols-2" data-wipe="up">
            <div className="relative aspect-video">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {next.thumbnail ? <img src={ytThumb(next.thumbnail)} alt="" className="size-full object-cover" /> : null}
            </div>
            <div className="p-6 lg:p-10">
              <span className="chip chip-fire">Upcoming</span>
              <h2 className="mt-3 font-display text-3xl font-bold">{next.title}</h2>
              <p className="mt-2 text-muted">{fmtDateTime(next.scheduled_start)}</p>
              {next.scheduled_start ? <Countdown to={next.scheduled_start} big className="mt-6" /> : null}
              <div className="mt-6 flex flex-wrap gap-3">
                <PushButton topic={`stream:${next.id}`} label="Notify me" />
                <a href={`https://www.youtube.com/watch?v=${next.id}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">Set reminder on YouTube</a>
              </div>
            </div>
          </div>
        ) : (
          <Empty title="No live stream right now">
            {live.lastEndedId ? "The last stream has ended — the replay is below." : "We check for new streams every few seconds. Enable alerts so you never miss one."}
          </Empty>
        )}
      </section>

      {upcoming.length > (next ? 1 : 0) ? (
        <section className="mx-auto max-w-7xl px-5 pb-16">
          <h2 className="h-display mb-6 text-3xl">More upcoming</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-stagger="">
            {upcoming.slice(next ? 1 : 0).map((v) => (
              <VideoCard key={v.id} v={v} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="mx-auto max-w-7xl px-5 pb-24">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="h-display text-3xl">Previous streams</h2>
          <Link href="/videos?type=replay" className="text-sm text-ember">All replays →</Link>
        </div>
        {replays.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-stagger="">
            {replays.map((v) => (
              <VideoCard key={v.id} v={v} />
            ))}
          </div>
        ) : (
          <Empty title="No replays yet" />
        )}
      </section>
    </>
  );
}
