import Link from "next/link";
import { Play, Eye, ThumbsUp, Clock, Radio } from "lucide-react";
import { Split } from "./split";
import { GradientField } from "./gradient-field";
import { cn, compact, duration, fmtDate, timeAgo, ytThumb } from "@/lib/utils";
import type { Video } from "@/lib/youtube";

export function SectionHead({ eyebrow, title, sub, className, action, center }: { eyebrow?: string; title: string; sub?: string; className?: string; action?: React.ReactNode; center?: boolean }) {
  return (
    <div className={cn("mb-10 flex flex-wrap items-end justify-between gap-6 sm:mb-14", center && "justify-center text-center", className)}>
      <div className={cn("max-w-3xl", center && "mx-auto")}>
        {eyebrow ? (
          <div className="eyebrow mb-3" data-reveal="up">
            {eyebrow}
          </div>
        ) : null}
        <Split as="h2" text={title} className="h-display text-[clamp(2.1rem,5.2vw,4rem)]" />
        {sub ? (
          <p className={cn("mt-4 max-w-2xl text-base leading-relaxed text-muted sm:text-lg", center && "mx-auto")} data-reveal="up" data-delay="0.1">
            {sub}
          </p>
        ) : null}
      </div>
      {action ? <div data-reveal="up">{action}</div> : null}
    </div>
  );
}

/** Inner-page hero: soft gradient field + large sentence-case title. */
export function PageHero({ eyebrow, title, sub, children, accent = "ember" }: { eyebrow: string; title: string; sub?: string; children?: React.ReactNode; accent?: "ember" | "magenta" | "ice" }) {
  return (
    <section className="relative overflow-hidden pb-14 pt-36 sm:pb-20 sm:pt-44">
      <GradientField className={cn("opacity-80", accent === "ice" && "hue-rotate-[160deg]", accent === "magenta" && "hue-rotate-[-25deg]")} />
      <div className="relative mx-auto max-w-6xl px-5 sm:px-6">
        <div className="eyebrow mb-4" data-reveal="up">
          {eyebrow}
        </div>
        <Split as="h1" text={title} className="h-display text-[clamp(2.6rem,7.5vw,6rem)]" />
        {sub ? (
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted" data-reveal="up" data-delay="0.15">
            {sub}
          </p>
        ) : null}
        {children ? (
          <div className="mt-8" data-reveal="up" data-delay="0.25">
            {children}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function VideoCard({ v, className, size = "md", hcard }: { v: Video; className?: string; size?: "md" | "lg"; hcard?: boolean }) {
  const isLive = v.kind === "live";
  const isUp = v.kind === "upcoming";
  return (
    <Link
      href={`/videos/${v.id}`}
      className={cn("group relative block overflow-hidden rounded-[20px] border border-line bg-panel transition duration-300 hover:-translate-y-1 hover:border-line-2 hover:shadow-[var(--pg-shadow)]", className)}
      data-hcard={hcard ? "" : undefined}
    >
      <div className="relative m-1.5 aspect-video overflow-hidden rounded-[15px] bg-panel-2">
        {v.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ytThumb(v.thumbnail)} alt="" loading="lazy" decoding="async" className="size-full object-cover transition duration-700 group-hover:scale-[1.04]" />
        ) : null}
        <div className="absolute left-2.5 top-2.5 flex gap-1.5">
          {isLive ? (
            <span className="chip chip-live">
              <span className="live-dot" /> Live
            </span>
          ) : null}
          {isUp ? <span className="chip border-transparent bg-black/60 text-white backdrop-blur">Upcoming</span> : null}
          {v.kind === "short" ? <span className="chip border-transparent bg-black/60 text-white backdrop-blur">Short</span> : null}
          {v.kind === "replay" ? <span className="chip border-transparent bg-black/60 text-white backdrop-blur">Replay</span> : null}
        </div>
        {v.duration_s && !isLive && !isUp ? <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[11px] text-white">{duration(v.duration_s)}</span> : null}
        <span className="absolute left-1/2 top-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 scale-90 place-items-center rounded-full bg-white/90 text-black opacity-0 backdrop-blur transition duration-300 group-hover:scale-100 group-hover:opacity-100">
          <Play className="ml-0.5 size-5 fill-current" />
        </span>
      </div>
      <div className={cn("px-4 pb-4 pt-2.5", size === "lg" && "px-5 pb-5")}>
        <h3 className={cn("line-clamp-2 font-semibold leading-snug tracking-tight", size === "lg" ? "text-[17px]" : "text-[15px]")}>{v.title}</h3>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {isUp && v.scheduled_start ? (
            <span className="flex items-center gap-1">
              <Clock className="size-3.5" />
              {fmtDate(v.scheduled_start)}
            </span>
          ) : (
            <>
              {v.views !== null ? (
                <span className="flex items-center gap-1">
                  <Eye className="size-3.5" />
                  {compact(v.views)}
                </span>
              ) : null}
              {v.likes !== null ? (
                <span className="flex items-center gap-1">
                  <ThumbsUp className="size-3.5" />
                  {compact(v.likes)}
                </span>
              ) : null}
              {isLive && v.concurrent_viewers !== null ? (
                <span className="flex items-center gap-1 text-blaze">
                  <Radio className="size-3.5" />
                  {compact(v.concurrent_viewers)} watching
                </span>
              ) : null}
              <span>{timeAgo(v.published_at)}</span>
            </>
          )}
        </div>
      </div>
    </Link>
  );
}

export function ShortCard({ v, className }: { v: Video; className?: string }) {
  return (
    <Link href={`/videos/${v.id}`} className={cn("group relative block aspect-[9/16] overflow-hidden rounded-[20px] bg-panel-2 ring-1 ring-line transition duration-300 hover:-translate-y-1", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={ytThumb(v.thumbnail || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`)} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover transition duration-700 group-hover:scale-[1.04]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-4 text-white">
        <div className="line-clamp-3 text-sm font-semibold leading-snug">{v.title}</div>
        <div className="mt-1 flex items-center gap-1 text-xs text-white/70">
          <Eye className="size-3.5" /> {compact(v.views)}
        </div>
      </div>
    </Link>
  );
}

export function Empty({ title, children, className }: { title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("card grid place-items-center px-6 py-14 text-center", className)}>
      <div className="mb-4 size-10 rounded-full bg-[conic-gradient(from_200deg,var(--color-ember),var(--color-magenta),var(--color-ember-2),var(--color-ember))] opacity-80" />
      <div className="font-display text-lg font-semibold tracking-tight">{title}</div>
      {children ? <div className="mt-2 max-w-md text-sm leading-relaxed text-muted">{children}</div> : null}
    </div>
  );
}

export function StatTile({ label, value, format, hint, icon }: { label: string; value: number | null | undefined; format?: "compact" | "decimal"; hint?: string; icon?: React.ReactNode }) {
  const has = value !== null && value !== undefined && Number.isFinite(Number(value));
  return (
    <div className="card relative p-5 sm:p-6">
      <div className="flex items-center gap-2 text-sm font-medium text-muted">
        {icon}
        {label}
      </div>
      <div className="mt-3 font-display text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">
        {has ? (
          <span data-count={Number(value)} data-format={format}>
            0
          </span>
        ) : (
          <span className="text-dim">—</span>
        )}
      </div>
      {hint ? <div className="mt-1.5 text-xs text-dim">{hint}</div> : null}
    </div>
  );
}
