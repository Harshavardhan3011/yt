import { sql } from "./db";
import { getKv, setHealth, setKv } from "./settings";
import { createBroadcast, dispatchDue } from "./notify";
import {
  getLiveState,
  refreshVideoIds,
  scrapeLiveCandidate,
  syncChannel,
  syncPlaylists,
  syncUploads,
  type LiveState,
} from "./youtube";
import { siteUrl } from "./utils";

async function once(videoId: string, event: string) {
  const r = await sql`insert into yt_events (video_id, event) values (${videoId}, ${event}) on conflict do nothing returning video_id`;
  return r.length > 0;
}

/**
 * Live monitor — runs every ~15 s. Catches scheduled AND unscheduled streams.
 * Scraping /live costs no API quota; videos.list (1 unit) is only called when something changes
 * or once a minute while live (for viewer counts).
 */
export async function checkLive() {
  const prev = await getLiveState();
  const candidate = await scrapeLiveCandidate();
  const sinceCheck = Date.now() - new Date(prev.checkedAt).getTime();

  const ids = new Set<string>();
  if (candidate && (candidate !== prev.videoId || sinceCheck > 60_000 || prev.status !== "live")) ids.add(candidate);
  if (prev.videoId && prev.status === "live" && (!candidate || candidate !== prev.videoId)) ids.add(prev.videoId);
  if (prev.status === "live" && sinceCheck > 60_000 && prev.videoId) ids.add(prev.videoId);
  if (!ids.size) {
    if (sinceCheck > 60_000) await setKv("yt:live", { ...prev, checkedAt: new Date().toISOString() });
    return prev;
  }

  const vids = await refreshVideoIds([...ids]);
  const rows = await sql<{ id: string; kind: string; privacy: string | null; title: string; thumbnail: string | null; actual_start: Date | null; scheduled_start: Date | null; concurrent_viewers: number | null; likes: number | null }[]>`
    select id, kind, privacy, title, thumbnail, actual_start, scheduled_start, concurrent_viewers, likes::int as likes from yt_videos where id = any(${[...ids]})`;
  const live = rows.find((r) => r.kind === "live" && (r.privacy === "public" || r.privacy === null));
  const upcoming = rows.find((r) => r.kind === "upcoming" && (r.privacy === "public" || r.privacy === null));
  void vids;

  let next: LiveState;
  if (live) {
    next = {
      status: "live",
      videoId: live.id,
      title: live.title,
      thumbnail: live.thumbnail,
      startedAt: live.actual_start ? new Date(live.actual_start).toISOString() : new Date().toISOString(),
      scheduledStart: live.scheduled_start ? new Date(live.scheduled_start).toISOString() : null,
      viewers: live.concurrent_viewers,
      likes: live.likes,
      lastEndedId: prev.lastEndedId,
      checkedAt: new Date().toISOString(),
    };
    if (await once(live.id, "live_started")) {
      await createBroadcast({
        category: "live",
        title: "🔴 PAVANI GAMING is LIVE!",
        body: live.title,
        url: siteUrl("/live"),
        image: live.thumbnail,
        dedupeKey: `live:${live.id}`,
      });
    }
  } else {
    // stream that was live has now ended
    if (prev.status === "live" && prev.videoId) {
      const ended = rows.find((r) => r.id === prev.videoId);
      if (ended && ended.kind !== "live" && (await once(prev.videoId, "ended"))) {
        await createBroadcast({
          category: "stream_ended",
          title: "Stream ended — replay available",
          body: prev.title ?? "",
          url: siteUrl(`/videos/${prev.videoId}`),
          image: prev.thumbnail,
          dedupeKey: `ended:${prev.videoId}`,
          channels: ["site", "discord"],
        });
      }
    }
    next = {
      status: upcoming ? "upcoming" : "offline",
      videoId: upcoming?.id ?? null,
      title: upcoming?.title ?? null,
      thumbnail: upcoming?.thumbnail ?? null,
      startedAt: null,
      scheduledStart: upcoming?.scheduled_start ? new Date(upcoming.scheduled_start).toISOString() : null,
      viewers: null,
      likes: null,
      lastEndedId: prev.status === "live" ? prev.videoId : prev.lastEndedId,
      checkedAt: new Date().toISOString(),
    };
  }
  await setKv("yt:live", next);
  return next;
}

/** New uploads, Shorts and newly scheduled streams. */
export async function checkUploads() {
  const { added } = await syncUploads();
  for (const v of added) {
    if (v.kind === "upcoming") continue; // handled by checkUpcoming
    if (v.kind === "live") continue; // handled by checkLive
    const ageH = v.published_at ? (Date.now() - v.published_at.getTime()) / 3_600_000 : 99;
    if (ageH > 48) continue;
    const isShort = v.kind === "short";
    if (await once(v.id, isShort ? "new_short" : "new_video")) {
      await createBroadcast({
        category: isShort ? "new_short" : "new_video",
        title: isShort ? "New Short just dropped ⚡" : "New video is out! 🎬",
        body: v.title,
        url: siteUrl(`/videos/${v.id}`),
        image: v.thumbnail,
        dedupeKey: `${isShort ? "short" : "video"}:${v.id}`,
      });
    }
  }
  await checkUpcoming();
}

export async function checkUpcoming() {
  const ups = await sql<{ id: string; title: string; thumbnail: string | null; scheduled_start: Date | null }[]>`
    select id, title, thumbnail, scheduled_start from yt_videos
    where kind = 'upcoming' and not hidden and (privacy is null or privacy = 'public') and scheduled_start > now()`;
  for (const u of ups) {
    if (await once(u.id, "upcoming")) {
      await createBroadcast({
        category: "upcoming",
        title: "📅 New stream scheduled",
        body: `${u.title} — ${u.scheduled_start ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(u.scheduled_start) + " IST" : ""}`,
        url: siteUrl("/schedule"),
        image: u.thumbnail,
        dedupeKey: `upcoming:${u.id}`,
      });
    }
    const minutes = u.scheduled_start ? (u.scheduled_start.getTime() - Date.now()) / 60000 : 999;
    if (minutes <= 15 && minutes > 0 && (await once(u.id, "reminder"))) {
      await createBroadcast({
        category: "reminder",
        title: "⏰ Stream starts in 15 minutes",
        body: u.title,
        url: siteUrl("/live"),
        image: u.thumbnail,
        dedupeKey: `reminder:${u.id}`,
      });
    }
  }
  // schedule changes: a previously-upcoming stream that was rescheduled or cancelled
  const tracked = (await getKv<Record<string, string | null>>("yt:upcoming_times")) ?? {};
  const now: Record<string, string | null> = {};
  for (const u of ups) now[u.id] = u.scheduled_start ? u.scheduled_start.toISOString() : null;
  for (const [id, before] of Object.entries(tracked)) {
    if (!(id in now)) {
      const row = (await sql<{ kind: string; title: string; hidden: boolean }[]>`select kind, title, hidden from yt_videos where id = ${id}`)[0];
      if (!row || row.hidden) {
        if (await once(id, "cancelled"))
          await createBroadcast({ category: "upcoming", title: "Stream cancelled", body: row?.title ?? "A scheduled stream was cancelled.", url: siteUrl("/schedule"), dedupeKey: `cancel:${id}`, channels: ["site", "discord"] });
      }
    } else if (before && now[id] && before !== now[id]) {
      await createBroadcast({
        category: "upcoming",
        title: "Stream time changed",
        body: `${ups.find((u) => u.id === id)?.title ?? ""} — now ${new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(now[id]!))} IST`,
        url: siteUrl("/schedule"),
        dedupeKey: `resched:${id}:${now[id]}`,
      });
    }
  }
  await setKv("yt:upcoming_times", now);
}

/** Publishes scheduled website content once its time arrives. */
export async function publishScheduled() {
  await sql`update content_items set status = 'published', updated_at = now() where status = 'scheduled' and publish_at <= now()`;
  await sql`update rewards set status = 'published' where status = 'scheduled' and publish_at <= now()`;
  await sql`update events set status = 'published', updated_at = now() where status = 'scheduled' and publish_at <= now()`;
  const posts = await sql<{ id: string; body: string; visibility: string; kind: string }[]>`
    update posts set status = 'published', created_at = now() where status = 'scheduled' and publish_at <= now() returning id, body, visibility, kind`;
  for (const p of posts) {
    if (p.kind === "announcement")
      await createBroadcast({
        category: p.visibility === "guild" ? "guild" : "announcement",
        title: p.visibility === "guild" ? "Guild announcement" : "New announcement",
        body: p.body.slice(0, 180),
        url: siteUrl(`/community#${p.id}`),
        audience: p.visibility === "guild" ? { type: "guild" } : { type: "all" },
        dedupeKey: `post:${p.id}`,
      });
  }
  // close polls that reached their end time
  await sql`update polls set status = 'closed' where status = 'open' and ends_at is not null and ends_at <= now()`;
  // announce newly-opened polls (scheduled ones that started)
  const toAnnounce = await sql<{ id: string; question: string; visibility: string; team_id: string | null }[]>`
    update polls set announced = true where status = 'open' and not announced and starts_at <= now() returning id, question, visibility, team_id`;
  for (const p of toAnnounce) {
    await createBroadcast({
      category: "poll",
      title: "🗳️ New poll — vote now",
      body: p.question,
      url: siteUrl(p.visibility === "public" ? "/polls" : "/dashboard/guild"),
      audience: p.visibility === "public" ? { type: "all" } : p.visibility === "guild" ? { type: "guild" } : { type: "teams", teamIds: p.team_id ? [p.team_id] : [] },
      dedupeKey: `poll:${p.id}`,
      channels: p.visibility === "public" ? ["site", "push", "discord"] : ["site", "push"],
    });
  }
  // free stuck discord claims so the bot can retry after a restart
  await sql`update discord_outbox set status = 'pending' where status = 'claimed' and claimed_at < now() - interval '2 minutes'`;
  // prune stale OAuth state records and long-expired/revoked session history
  await sql`delete from oauth_states where expires_at < now() - interval '1 day'`;
  await sql`delete from youtube_pending_selections where expires_at < now() - interval '1 hour'`;
  await sql`delete from sessions where coalesce(revoked_at, expires_at) < now() - interval '14 days'`;
}

// ───────────────────────── scheduler ─────────────────────────

const last: Record<string, number> = {};
async function every(name: string, ms: number, fn: () => Promise<unknown>) {
  if (Date.now() - (last[name] ?? 0) < ms) return;
  last[name] = Date.now();
  try {
    await fn();
  } catch (e: any) {
    console.error(`[jobs] ${name} failed:`, e?.message || e);
    await setHealth(`job:${name}`, { ok: false, error: String(e?.message || e).slice(0, 300) }).catch(() => {});
    return;
  }
  await setHealth(`job:${name}`, { ok: true, error: null }).catch(() => {});
}

let running = false;
let lastLoaded = false;
export async function tick() {
  if (running) return;
  running = true;
  // Serverless instances start with empty memory: restore last-run times so a cold start
  // doesn't re-run every sync (and burn YouTube quota). Saved back after each tick.
  // On Vercel several instances share the work, so re-read the shared timers on every tick.
  if (!lastLoaded || process.env.VERCEL) {
    const saved = await getKv<Record<string, number>>("health:jobs_last").catch(() => null);
    if (saved) for (const [k, v] of Object.entries(saved)) last[k] = Math.max(last[k] ?? 0, Number(v) || 0);
    lastLoaded = true;
  }
  const before = JSON.stringify(last);
  try {
    const interval = Math.max(10_000, Number(process.env.YOUTUBE_POLL_INTERVAL_MS) || 15_000);
    await every("live", interval - 1000, checkLive);
    await every("dispatch", 5_000, () => dispatchDue());
    await every("scheduled", 30_000, publishScheduled);
    await every("uploads", 5 * 60_000, checkUploads);
    await every("channel", 30 * 60_000, syncChannel);
    await every("playlists", 6 * 60 * 60_000, syncPlaylists);
  } finally {
    if (JSON.stringify(last) !== before) await setKv("health:jobs_last", { ...last }).catch(() => {});
    running = false;
  }
}

declare global {
  var __pavaniJobs: NodeJS.Timeout | undefined;
}

export function startJobs() {
  if (globalThis.__pavaniJobs) return;
  console.log("[jobs] background monitor started (live check ~15s)");
  globalThis.__pavaniJobs = setInterval(() => void tick(), 5_000);
  void tick();
}
