import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarClock,
  Crosshair,
  Crown,
  Eye,
  Film,
  MessagesSquare,
  Radio,
  Search,
  Shield,
  Swords,
  Target,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import { GradientField } from "@/components/site/gradient-field";
import { Split } from "@/components/site/split";
import { Empty, SectionHead, ShortCard, VideoCard } from "@/components/site/ui";
import { Countdown, LiveTimer } from "@/components/countdown";
import { PushButton } from "@/components/push-button";
import { PollCard } from "@/components/poll-card";
import { SocialIcon } from "@/components/site/social-icon";
import { normalizeSocial } from "@/lib/social";
import { getChannel, getLiveState, listVideos, upcomingStreams, type Video } from "@/lib/youtube";
import { getSettings } from "@/lib/settings";
import { featuredPlayers, feed, guildCounts, playerStats, pollsFor, teamStats } from "@/lib/data";
import { getSession } from "@/lib/auth/session";
import { compact, fmtDateTime, timeAgo, ytThumb } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ROLES = [
  { name: "Rusher", icon: Zap },
  { name: "Sniper", icon: Crosshair },
  { name: "Support", icon: Shield },
  { name: "IGL", icon: Crown },
  { name: "Assaulter", icon: Swords },
  { name: "All-rounder", icon: Target },
];

const XP_LABELS: Record<string, string> = {
  daily_login: "Daily check-in",
  yt_stream: "Chat in a live stream",
  streak_3: "3-day streak",
  streak_7: "7-day streak",
  poll_vote: "Vote in a poll",
  approved_post: "Approved post",
  approved_fanart: "Approved fan art",
  event_participation: "Join an event",
};

export default async function HomePage() {
  const session = await getSession().catch(() => null);
  const [ch, live, latest, shorts, replays, upcoming, settings, counts, players, top, teams, posts, polls] = await Promise.all([
    getChannel().catch(() => null),
    getLiveState().catch(() => null),
    listVideos({ kind: ["video", "replay"], limit: 10 }).catch(() => [] as Video[]),
    listVideos({ kind: "short", limit: 8 }).catch(() => [] as Video[]),
    listVideos({ kind: "replay", limit: 1 }).catch(() => [] as Video[]),
    upcomingStreams().catch(() => [] as Video[]),
    getSettings(["creator", "guild", "social", "features", "xp", "levels"]).catch(() => ({}) as any),
    guildCounts().catch(() => null),
    featuredPlayers(6).catch(() => []),
    playerStats({ limit: 3 }).catch(() => []),
    teamStats({ publicOnly: true }).catch(() => []),
    feed({ visibility: ["public"], kind: "announcement", limit: 2 }).catch(() => []),
    pollsFor({ visibility: ["public"], viewerId: session?.user.id, limit: 1 }).catch(() => []),
  ]);

  const subUrl = ch?.id ? `https://www.youtube.com/channel/${ch.id}?sub_confirmation=1` : "https://www.youtube.com/@PAVANI_GAMING?sub_confirmation=1";
  const isLive = live?.status === "live" && !!live.videoId;
  const nextStream = upcoming[0] ?? null;
  const guild = settings.guild ?? {};
  const creator = settings.creator ?? {};
  const social = normalizeSocial(settings.social);
  const features = settings.features ?? {};
  const xp: Record<string, number> = settings.xp ?? {};
  const levels: { name: string; xp: number }[] = [...(settings.levels ?? [])].sort((a, b) => a.xp - b.xp);
  const recruiting = features.recruitment !== false && guild.recruitment_open !== false;
  const openSlots = guild.max_members ? Math.max(0, guild.max_members - (counts?.members ?? 0)) : null;
  const headline = creator.tagline && creator.tagline.length <= 42 ? creator.tagline : "Booyah, together.";
  const showcase = latest.length ? latest : replays;
  const poll = polls[0] ?? null;

  return (
    <>
      {/* ───────────── HERO + LIVE WINDOW ───────────── */}
      <section className="relative overflow-hidden pt-32 sm:pt-40">
        <GradientField />
        <div className="relative mx-auto max-w-6xl px-5 text-center sm:px-6">
          <div className="flex justify-center" data-reveal="up">
            {isLive ? (
              <Link href="/live" className="chip chip-live px-3 py-1 text-[13px]">
                <span className="live-dot" /> Live now{live?.viewers ? ` · ${compact(live.viewers)} watching` : ""}
              </Link>
            ) : nextStream?.scheduled_start ? (
              <Link href="/schedule" className="chip glass px-3 py-1 text-[13px] text-text">
                <CalendarClock className="size-3.5 text-ember" /> Next stream · {fmtDateTime(nextStream.scheduled_start)}
              </Link>
            ) : (
              <span className="chip glass px-3 py-1 text-[13px] text-text">
                <span className="size-1.5 rounded-full bg-ember" /> {ch?.title ?? "PAVANI GAMING"} · Free Fire, Telugu
              </span>
            )}
          </div>
          <Split as="h1" text={headline} className="h-display mx-auto mt-6 max-w-6xl text-[clamp(2.9rem,8.6vw,7.25rem)] font-bold leading-[0.95]" />
          <p className="mx-auto mt-6 max-w-xl text-[17px] leading-relaxed text-muted sm:text-lg" data-reveal="up" data-delay="0.25">
            Telugu Free Fire streams, a real guild with verified stats, and a fan community that plays along.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3" data-reveal="up" data-delay="0.35">
            <Link href="/live" className="btn btn-solid">
              <Radio className="size-4" /> {isLive ? "Watch live" : "Live hub"}
            </Link>
            <a href={subUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">
              <SocialIcon name="youtube" className="size-4 text-blaze" /> Subscribe{ch?.subscribers ? ` · ${compact(ch.subscribers)}` : ""}
            </a>
          </div>
        </div>

        {/* The "window": a live snapshot of the whole platform, built from real data */}
        <div className="relative mx-auto mt-16 max-w-[84rem] px-3 sm:mt-20 sm:px-6">
          <div className="window overflow-hidden" data-rise="">
            <form action="/videos" className="flex items-center gap-3 border-b border-line px-5 py-4 sm:px-6">
              <Search className="size-5 shrink-0 text-dim" />
              <input name="q" placeholder="Search videos, streams and Shorts" className="min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-dim sm:text-xl" aria-label="Search videos" />
              {isLive ? (
                <span className="chip chip-live hidden sm:inline-flex">
                  <span className="live-dot" /> Live
                </span>
              ) : (
                <span className="hidden text-xs text-dim sm:block">{ch?.syncedAt ? `Synced ${timeAgo(ch.syncedAt)}` : "Synced from YouTube"}</span>
              )}
            </form>
            <div className="scrollbar-none flex snap-x snap-mandatory overflow-x-auto lg:grid lg:grid-cols-6 lg:overflow-visible">
              {/* Live / next */}
              <Col icon={<Radio className="size-4" />} title={isLive ? "Live now" : nextStream ? "Up next" : "Last stream"} href="/live">
                {isLive ? (
                  <MiniVideo id={live!.videoId!} thumb={live!.thumbnail} title={live!.title ?? "Live stream"} meta={live!.startedAt ? <LiveTimer since={live!.startedAt} /> : "Live"} live />
                ) : nextStream ? (
                  <MiniVideo id={nextStream.id} thumb={nextStream.thumbnail} title={nextStream.title} meta={fmtDateTime(nextStream.scheduled_start)} />
                ) : replays[0] ? (
                  <MiniVideo id={replays[0].id} thumb={replays[0].thumbnail} title={replays[0].title} meta={`${compact(replays[0].views)} views · ${timeAgo(replays[0].published_at)}`} />
                ) : (
                  <p className="text-sm text-muted">Streams appear here the moment they start.</p>
                )}
              </Col>
              {/* Latest */}
              <Col icon={<Film className="size-4" />} title="Latest" href="/videos">
                {showcase.length ? (
                  <ul className="space-y-3">
                    {showcase.slice(0, 3).map((v) => (
                      <li key={v.id}>
                        <Link href={`/videos/${v.id}`} className="group flex gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={ytThumb(v.thumbnail, "sm")} alt="" className="aspect-video w-20 shrink-0 rounded-lg object-cover ring-1 ring-line" />
                          <span className="min-w-0">
                            <span className="line-clamp-2 text-[13px] font-medium leading-snug group-hover:text-ember">{v.title}</span>
                            <span className="mt-0.5 block text-[11px] text-dim">{compact(v.views)} views</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">Uploads sync automatically.</p>
                )}
              </Col>
              {/* Shorts */}
              <Col icon={<Zap className="size-4" />} title="Shorts" href="/shorts">
                {shorts.length ? (
                  <div className="grid grid-cols-3 gap-2">
                    {shorts.slice(0, 6).map((v) => (
                      <Link key={v.id} href={`/videos/${v.id}`} className="group block">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={ytThumb(v.thumbnail || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`)} alt="" className="aspect-[9/14] w-full rounded-lg object-cover ring-1 ring-line transition group-hover:ring-ember" />
                        <span className="mt-1 block truncate text-[10px] text-dim">{compact(v.views)}</span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted">Shorts sync automatically.</p>
                )}
              </Col>
              {/* Guild */}
              <Col icon={<Shield className="size-4" />} title="Guild" href="/guild">
                <div className="grid grid-cols-2 gap-2">
                  <Mini label="Members" value={counts ? String(counts.members) : "—"} />
                  <Mini label="Open slots" value={openSlots !== null ? String(openSlots) : "—"} />
                </div>
                {players.length ? (
                  <div className="mt-3 flex -space-x-2">
                    {players.slice(0, 5).map((p) =>
                      p.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={p.user_id} src={p.avatar_url} alt={p.ign} title={p.ign} className="size-8 rounded-full object-cover ring-2 ring-panel" />
                      ) : (
                        <span key={p.user_id} title={p.ign} className="grid size-8 place-items-center rounded-full bg-panel-2 text-xs font-bold text-ember ring-2 ring-panel">
                          {p.ign.slice(0, 1)}
                        </span>
                      ),
                    )}
                  </div>
                ) : null}
                <Link href={recruiting ? "/guild/apply" : "/guild"} className="btn btn-ghost btn-sm mt-3 w-full">
                  {recruiting ? "Apply to join" : "Recruitment closed"}
                </Link>
              </Col>
              {/* Schedule */}
              <Col icon={<CalendarClock className="size-4" />} title="Schedule" href="/schedule">
                {upcoming.length ? (
                  <ul className="space-y-3">
                    {upcoming.slice(0, 3).map((v) => (
                      <li key={v.id} className="text-[13px]">
                        <div className="line-clamp-1 font-medium">{v.title}</div>
                        <div className="text-[11px] text-dim">{fmtDateTime(v.scheduled_start)}</div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <>
                    <p className="text-sm text-muted">No stream scheduled yet. Surprise streams are detected automatically.</p>
                    <PushButton className="btn-sm mt-3 w-full" label="Alert me" />
                  </>
                )}
              </Col>
              {/* Community */}
              <Col icon={<MessagesSquare className="size-4" />} title="Community" href="/community" last>
                {poll ? (
                  <Link href="/polls" className="block rounded-xl border border-line bg-panel-2/60 p-3 transition hover:border-line-2">
                    <div className="text-[11px] font-medium text-ember">Open poll</div>
                    <div className="mt-1 line-clamp-3 text-[13px] font-medium">{poll.question}</div>
                    <div className="mt-1 text-[11px] text-dim">{poll.voters} votes</div>
                  </Link>
                ) : posts[0] ? (
                  <Link href="/community" className="block rounded-xl border border-line bg-panel-2/60 p-3 transition hover:border-line-2">
                    <div className="text-[11px] font-medium text-ember">Announcement</div>
                    <div className="mt-1 line-clamp-4 text-[13px]">{posts[0].body}</div>
                  </Link>
                ) : (
                  <p className="text-sm text-muted">Polls, announcements and fan posts land here.</p>
                )}
              </Col>
            </div>
          </div>
        </div>
      </section>

      {/* ───────────── NUMBERS ───────────── */}
      <section className="mx-auto max-w-6xl px-5 py-24 sm:px-6 sm:py-32">
        <div className="grid grid-cols-2 gap-y-10 lg:grid-cols-4 lg:divide-x lg:divide-line" data-stagger="">
          <Num label="Subscribers" value={ch?.subscribers} hint={ch?.hiddenSubscribers ? "Hidden by channel" : "YouTube public count"} />
          <Num label="Channel views" value={ch?.views} />
          <Num label="Videos & streams" value={ch?.videos} plain />
          <Num label="Guild members" value={counts?.members} plain hint={openSlots !== null ? `${openSlots} slots open` : undefined} />
        </div>
      </section>

      {/* ───────────── FEATURES (sticky scrollytelling) ───────────── */}
      <section className="mx-auto max-w-6xl px-5 pb-12 sm:px-6">
        <SectionHead title="Everything PAVANI, in one place." sub="Streams, uploads, the guild and the community — connected, and synced automatically." />
        <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16" data-features="">
          <div>
            {[
              { k: "0", t: "Live, the second it starts", d: "Live detection runs around the clock. Alerts reach you on the website, your phone and Discord — once, never twice.", m: <LiveMedia /> },
              { k: "1", t: "Every video and Short", d: "Uploads, replays and Shorts sync straight from YouTube, with real views and likes. Save favourites and pick up where you left off.", m: <VideosMedia videos={[...showcase, ...shorts]} /> },
              { k: "2", t: "A real guild, verified stats", d: "Squads, rosters and leaderboards built only from match results that leadership has verified. No made-up numbers.", m: <GuildMedia top={top} teams={teams.length} members={counts?.members ?? null} /> },
              { k: "3", t: "Play along, level up", d: "Earn XP once per day, keep your streak, vote in polls and unlock badges and rewards as a fan.", m: <XpMedia xp={xp} levels={levels} /> },
            ].map((f) => (
              <div key={f.k} data-feature-item={f.k} className="py-8 lg:flex lg:min-h-[68vh] lg:flex-col lg:justify-center lg:py-0">
                <div className="font-mono text-xs text-dim">0{Number(f.k) + 1}</div>
                <h3 className="mt-2 font-display text-[1.7rem] font-semibold leading-tight tracking-tight sm:text-4xl">{f.t}</h3>
                <p className="mt-3 max-w-md text-base leading-relaxed text-muted sm:text-[17px]">{f.d}</p>
                <div className="mt-6 lg:hidden">{f.m}</div>
              </div>
            ))}
          </div>
          <div className="relative hidden lg:block">
            <div className="sticky top-[16vh] h-[68vh]">
              {[<LiveMedia key="0" />, <VideosMedia key="1" videos={[...showcase, ...shorts]} />, <GuildMedia key="2" top={top} teams={teams.length} members={counts?.members ?? null} />, <XpMedia key="3" xp={xp} levels={levels} />].map(
                (m, i) => (
                  <div key={i} data-feature-media={String(i)} className="absolute inset-0">
                    {m}
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ───────────── LATEST VIDEOS (pinned horizontal) ───────────── */}
      {/* GSAP wraps the pinned section in a pin-spacer; this React-owned wrapper keeps that spacer
          inside a node React removes as a whole, so leaving the page can't hit "removeChild". */}
      <div>
      <section className="relative overflow-hidden py-16 md:flex md:h-screen md:flex-col md:justify-center md:py-0" data-hscroll="">
        <div className="mx-auto w-full max-w-6xl px-5 sm:px-6">
          <SectionHead title="Latest uploads" className="sm:mb-10" action={<Link href="/videos" className="btn btn-ghost">All videos <ArrowRight className="size-4" /></Link>} />
        </div>
        {showcase.length ? (
          <div className="scrollbar-none overflow-x-auto md:overflow-visible">
            <div className="flex w-max gap-4 px-5 pb-4 sm:gap-5 md:pl-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))]" data-hscroll-track="">
              {showcase.map((v) => (
                <div key={v.id} className="w-[80vw] shrink-0 sm:w-[400px]">
                  <VideoCard v={v} size="lg" hcard />
                </div>
              ))}
              <Link href="/videos" className="art art-dusk grid w-[60vw] shrink-0 place-items-center rounded-[20px] p-6 text-center text-white sm:w-[300px]">
                <span className="font-display text-2xl font-semibold tracking-tight">
                  See all {ch?.videos ? compact(ch.videos) : ""} videos <ArrowUpRight className="inline size-6" />
                </span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-6xl px-5 sm:px-6">
            <Empty title="Videos syncing">Videos appear here automatically after the first YouTube sync.</Empty>
          </div>
        )}
      </section>
      </div>

      {/* ───────────── SHORTS ───────────── */}
      {shorts.length ? (
        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-6">
          <SectionHead title="Shorts" sub="Clutches, funny moments and quick tips." action={<Link href="/shorts" className="btn btn-ghost">All Shorts <ArrowRight className="size-4" /></Link>} />
          <div className="scrollbar-none -mx-5 flex snap-x gap-3 overflow-x-auto px-5 pb-2 sm:mx-0 sm:grid sm:grid-cols-4 sm:gap-4 sm:overflow-visible sm:px-0" data-stagger="">
            {shorts.slice(0, 4).map((v) => (
              <div key={v.id} className="w-[44vw] shrink-0 snap-start sm:w-auto">
                <ShortCard v={v} />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* ───────────── WORTH A LOOK ───────────── */}
      <section className="mx-auto max-w-6xl px-5 py-20 sm:px-6">
        <SectionHead title="Worth a look" />
        <div className="grid gap-5 md:grid-cols-3" data-stagger="">
          <LookCard href="/leaderboard" art="art-gold" title="Leaderboard" text="Top guild players by verified kills, booyahs and points.">
            {top.length ? (
              <ol className="space-y-1.5 text-[13px]">
                {top.map((p, i) => (
                  <li key={p.user_id} className="flex items-center justify-between gap-3">
                    <span className="truncate">
                      <span className="mr-2 text-white/50">{i + 1}</span>
                      {p.ign}
                    </span>
                    <span className="font-mono text-white/70">{p.points}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="flex items-center gap-2 text-[13px] text-white/80">
                <Trophy className="size-4" /> Rankings appear after the first verified match.
              </div>
            )}
          </LookCard>
          <LookCard href="/polls" art="art-magenta" title="Polls" text="Pick the next stream time, map or challenge.">
            {poll ? (
              <div className="text-[13px]">
                <div className="line-clamp-2 font-medium">{poll.question}</div>
                <div className="mt-2 space-y-1">
                  {poll.options.slice(0, 3).map((o: { id: string; label: string }) => (
                    <div key={o.id} className="truncate rounded-md bg-white/10 px-2 py-1 text-white/85">
                      {o.label}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-[13px] text-white/80">New polls open before big streams.</div>
            )}
          </LookCard>
          <LookCard href="/guild/apply" art="art-ice" title="Find your role" text="Every squad is built on roles. Apply with yours.">
            <div className="flex flex-wrap gap-1.5">
              {ROLES.map((r) => (
                <span key={r.name} className="inline-flex items-center gap-1 rounded-full bg-white/12 px-2.5 py-1 text-[12px] text-white/90">
                  <r.icon className="size-3.5" /> {r.name}
                </span>
              ))}
            </div>
          </LookCard>
        </div>
      </section>

      {/* ───────────── COMMUNITY ───────────── */}
      {posts.length || poll ? (
        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-6">
          <SectionHead title="From the community" action={<Link href="/community" className="btn btn-ghost">Community feed <ArrowRight className="size-4" /></Link>} />
          <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
            <div className="grid content-start gap-4" data-stagger="">
              {posts.length ? (
                posts.map((p) => (
                  <article key={p.id} className="card p-6">
                    <div className="flex items-center gap-2 text-xs text-muted">
                      {p.pinned ? <span className="chip chip-fire">Pinned</span> : null}
                      <span>Announcement · {timeAgo(p.created_at)}</span>
                    </div>
                    <p className="mt-3 line-clamp-4 whitespace-pre-line leading-relaxed">{p.body}</p>
                  </article>
                ))
              ) : (
                <Empty title="No announcements yet">Official updates from PAVANI will show here.</Empty>
              )}
            </div>
            <div data-reveal="up">{poll ? <PollCard poll={poll} signedIn={!!session} /> : <Empty title="No active polls">Vote on stream timings and more when polls open.</Empty>}</div>
          </div>
        </section>
      ) : null}

      {/* ───────────── COMING SOON ───────────── */}
      <section className="mx-auto max-w-6xl px-5 py-20 sm:px-6">
        <SectionHead title="Coming next" sub="Tournaments, scrims and giveaways are being set up. Turn on alerts to hear first." />
        <div className="grid gap-px overflow-hidden rounded-[24px] border border-line bg-line md:grid-cols-3" data-stagger="">
          {[
            { k: "tournaments", t: "Tournaments", d: "Registrations, brackets, points tables and prizes.", icon: Trophy, on: features.tournaments },
            { k: "scrims", t: "Scrims", d: "Practice rooms, result submissions and rankings.", icon: Swords, on: features.scrims },
            { k: "giveaways", t: "Giveaways", d: "Announcements, eligibility, entries and winners.", icon: Zap, on: features.giveaways },
          ].map((c) => (
            <Link key={c.k} href={`/${c.k}`} className="group flex flex-col bg-panel p-7 transition hover:bg-panel-2">
              <div className="flex items-center justify-between">
                <c.icon className="size-6 text-ember" />
                <span className={`chip ${c.on ? "chip-ok" : ""}`}>{c.on ? "Open now" : "Coming soon"}</span>
              </div>
              <div className="mt-10 font-display text-2xl font-semibold tracking-tight">{c.t}</div>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{c.d}</p>
              <span className="mt-6 inline-flex items-center gap-1 text-sm font-medium text-text/80 transition group-hover:text-ember">
                {c.on ? "Open" : "Notify me"} <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* ───────────── CTA ───────────── */}
      <section className="px-3 pb-24 pt-8 sm:px-6">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[32px] border border-line px-6 py-20 text-center sm:py-28" data-wipe="up">
          <GradientField />
          <div className="relative">
            <Split as="h2" text="Squad up with PAVANI." className="h-display text-[clamp(2.4rem,7vw,5.5rem)]" />
            <p className="mx-auto mt-5 max-w-lg text-lg leading-relaxed text-muted" data-reveal="up">
              A free fan account gets you daily XP, badges, polls and live alerts the second a stream starts.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3" data-reveal="up" data-delay="0.1">
              {session ? (
                <Link href="/dashboard" className="btn btn-solid">Open my dashboard</Link>
              ) : (
                <Link href="/register" className="btn btn-solid">Create free account</Link>
              )}
              <Link href="/guild/apply" className="btn btn-ghost">
                <Swords className="size-4" /> Join the guild
              </Link>
              {social.discord ? (
                <a href={social.discord} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">
                  <SocialIcon name="discord" className="size-4" /> Join Discord
                </a>
              ) : null}
              {social.instagram ? (
                <a href={social.instagram} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">
                  <SocialIcon name="instagram" className="size-4" /> Instagram
                </a>
              ) : null}
            </div>
            <div className="mt-6 flex items-center justify-center gap-2 text-xs text-dim">
              <Bell className="size-3.5" /> Alerts on web, phone and Discord
            </div>
          </div>
        </div>
      </section>
    </>
  );

  /* ── feature media (closures over page data) ── */
  function LiveMedia() {
    const v = isLive
      ? { id: live!.videoId!, thumb: live!.thumbnail, title: live!.title ?? "Live stream" }
      : nextStream
        ? { id: nextStream.id, thumb: nextStream.thumbnail, title: nextStream.title }
        : replays[0]
          ? { id: replays[0].id, thumb: replays[0].thumbnail, title: replays[0].title }
          : null;
    return (
      <MediaFrame art="art-ember">
        <div className="w-[min(88%,420px)] space-y-3">
          <div className="flex items-center gap-3 rounded-2xl bg-black/55 p-3 text-white shadow-2xl backdrop-blur-md">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-blaze">
              <Radio className="size-4" />
            </span>
            <div className="min-w-0 text-[13px]">
              <div className="font-semibold">{isLive ? `${ch?.title ?? "PAVANI GAMING"} is live` : nextStream ? "Stream scheduled" : "Live alerts"}</div>
              <div className="truncate text-white/70">{v?.title ?? "You'll be pinged the moment a stream starts"}</div>
            </div>
          </div>
          {v ? (
            <div className="overflow-hidden rounded-2xl bg-black/50 shadow-2xl ring-1 ring-white/10 backdrop-blur-md">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ytThumb(v.thumb ?? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`)} alt="" loading="lazy" decoding="async" className="aspect-video w-full object-cover" />
              <div className="flex items-center justify-between gap-3 p-3 text-white">
                <span className="truncate text-[13px] font-medium">{v.title}</span>
                {isLive ? <span className="chip chip-live shrink-0">Live</span> : nextStream?.scheduled_start ? <Countdown to={nextStream.scheduled_start} /> : null}
              </div>
            </div>
          ) : null}
          <div className="flex gap-2">
            {["Website", "Phone", "Discord"].map((c) => (
              <span key={c} className="rounded-full bg-black/45 px-3 py-1 text-[12px] text-white/85 backdrop-blur">
                {c}
              </span>
            ))}
          </div>
        </div>
      </MediaFrame>
    );
  }
}

/* ───────────── small building blocks ───────────── */
function Col({ icon, title, href, children, last }: { icon: React.ReactNode; title: string; href: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={`w-[78vw] shrink-0 snap-start border-line p-5 sm:w-[300px] lg:w-auto ${last ? "" : "border-r"}`}>
      <Link href={href} className="mb-4 flex items-center justify-between text-sm font-medium text-muted transition hover:text-text">
        <span className="flex items-center gap-2">
          {icon} {title}
        </span>
        <ArrowUpRight className="size-3.5" />
      </Link>
      {children}
    </div>
  );
}

function MiniVideo({ id, thumb, title, meta, live }: { id: string; thumb: string | null; title: string; meta: React.ReactNode; live?: boolean }) {
  return (
    <Link href={live ? "/live" : `/videos/${id}`} className="group block">
      <div className="relative overflow-hidden rounded-xl ring-1 ring-line">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={ytThumb(thumb ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`)} alt="" loading="lazy" decoding="async" className="aspect-video w-full object-cover transition duration-500 group-hover:scale-105" />
        {live ? (
          <span className="chip chip-live absolute left-2 top-2">
            <span className="live-dot" /> Live
          </span>
        ) : null}
      </div>
      <div className="mt-2 line-clamp-2 text-[13px] font-medium leading-snug">{title}</div>
      <div className="mt-0.5 text-[11px] text-dim">{meta}</div>
    </Link>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2/50 p-2.5">
      <div className="font-display text-xl font-semibold tracking-tight">{value}</div>
      <div className="text-[11px] text-dim">{label}</div>
    </div>
  );
}

function Num({ label, value, hint, plain }: { label: string; value: number | null | undefined; hint?: string; plain?: boolean }) {
  const has = value !== null && value !== undefined && Number.isFinite(Number(value));
  return (
    <div className="px-2 text-center lg:px-6">
      <div className="font-display text-[clamp(2.6rem,6vw,4.5rem)] font-bold leading-none tracking-[-0.04em] tabular-nums">
        {has ? (
          <span data-count={Number(value)} data-format={plain ? undefined : "compact"}>
            0
          </span>
        ) : (
          <span className="text-dim">—</span>
        )}
      </div>
      <div className="mt-3 text-sm font-medium text-muted">{label}</div>
      {hint ? <div className="mt-0.5 text-xs text-dim">{hint}</div> : null}
    </div>
  );
}

function MediaFrame({ art, children }: { art: string; children: React.ReactNode }) {
  return <div className={`art ${art} grid h-full min-h-[340px] grid-cols-1 place-items-center rounded-[28px] p-6 ring-1 ring-line sm:min-h-[420px]`}>{children}</div>;
}

function VideosMedia({ videos }: { videos: Video[] }) {
  const list = videos.filter((v, i, a) => a.findIndex((x) => x.id === v.id) === i).slice(0, 4);
  return (
    <MediaFrame art="art-dusk">
      {list.length ? (
        <div className="grid w-[min(92%,460px)] grid-cols-2 gap-3">
          {list.map((v, i) => (
            <div key={v.id} className={`overflow-hidden rounded-2xl bg-black/50 text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md ${i % 2 ? "translate-y-6" : ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ytThumb(v.thumbnail ?? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`)} alt="" loading="lazy" decoding="async" className="aspect-video w-full object-cover" />
              <div className="p-2.5">
                <div className="line-clamp-1 text-[12px] font-medium">{v.title}</div>
                <div className="mt-0.5 flex items-center gap-1 text-[11px] text-white/60">
                  <Eye className="size-3" /> {compact(v.views)}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl bg-black/50 px-5 py-4 text-sm text-white/85 backdrop-blur">Videos appear after the first YouTube sync.</div>
      )}
    </MediaFrame>
  );
}

function GuildMedia({ top, teams, members }: { top: { user_id: string; ign: string; kills: number; wins: number; points: number }[]; teams: number; members: number | null }) {
  return (
    <MediaFrame art="art-ice">
      <div className="w-[min(90%,420px)] overflow-hidden rounded-2xl bg-black/55 text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-[13px]">
          <span className="flex items-center gap-2 font-semibold">
            <Trophy className="size-4 text-[#ffc53d]" /> Verified leaderboard
          </span>
          <span className="text-white/60">{members ?? 0} members · {teams} squads</span>
        </div>
        {top.length ? (
          <ol>
            {top.map((p, i) => (
              <li key={p.user_id} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                <span className="w-4 text-white/50">{i + 1}</span>
                <span className="flex-1 truncate font-medium">{p.ign}</span>
                <span className="text-white/60">{p.kills} kills</span>
                <span className="w-12 text-right font-mono">{p.points}</span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="flex items-center gap-3 px-4 py-6 text-[13px] text-white/75">
            <Users className="size-4" /> Squads are forming — stats appear once matches are verified.
          </div>
        )}
      </div>
    </MediaFrame>
  );
}

function XpMedia({ xp, levels }: { xp: Record<string, number>; levels: { name: string; xp: number }[] }) {
  const actions = Object.entries(xp)
    .filter(([k, v]) => XP_LABELS[k] && v > 0)
    .slice(0, 5);
  return (
    <MediaFrame art="art-magenta">
      <div className="grid w-[min(90%,420px)] gap-3">
        {levels.length ? (
          <div className="rounded-2xl bg-black/55 p-4 text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md">
            <div className="text-[12px] text-white/60">Fan levels</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {levels.slice(0, 6).map((l) => (
                <span key={l.name} className="rounded-full bg-white/10 px-2.5 py-1 text-[12px]">
                  {l.name} <span className="text-white/50">· {compact(l.xp)}</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <div className="rounded-2xl bg-black/55 p-4 text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md">
          <div className="text-[12px] text-white/60">Ways to earn XP</div>
          {actions.length ? (
            <ul className="mt-2 space-y-1.5 text-[13px]">
              {actions.map(([k, v]) => (
                <li key={k} className="flex justify-between">
                  <span>{XP_LABELS[k]}</span>
                  <span className="font-mono text-[#ffc53d]">+{v}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-2 text-[13px] text-white/75">Daily check-ins, streaks, polls and events.</div>
          )}
        </div>
      </div>
    </MediaFrame>
  );
}

function LookCard({ href, art, title, text, children }: { href: string; art: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="group block overflow-hidden rounded-[24px] border border-line bg-panel transition duration-300 hover:-translate-y-1 hover:shadow-[var(--pg-shadow)]">
      <div className={`art ${art} m-1.5 grid h-52 grid-cols-1 place-items-center rounded-[19px] p-5`}>
        <div className="w-full max-w-[260px] rounded-2xl bg-black/55 p-4 text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md transition duration-500 group-hover:-translate-y-1">{children}</div>
      </div>
      <div className="p-6 pt-4">
        <div className="flex items-center justify-between font-display text-xl font-semibold tracking-tight">
          {title} <ArrowUpRight className="size-5 text-dim transition group-hover:text-ember" />
        </div>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{text}</p>
      </div>
    </Link>
  );
}
