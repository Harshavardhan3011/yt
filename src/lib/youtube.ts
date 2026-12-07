import { sql } from "./db";
import { getKv, setHealth, setKv } from "./settings";
import { cached, invalidate } from "./cache";
import { istDay } from "./utils";

const API = "https://www.googleapis.com/youtube/v3";

export type Channel = {
  id: string;
  title: string;
  description: string;
  customUrl: string | null;
  avatar: string | null;
  banner: string | null;
  subscribers: number | null;
  hiddenSubscribers: boolean;
  views: number | null;
  videos: number | null;
  uploadsPlaylist: string | null;
  publishedAt: string | null;
  country: string | null;
  syncedAt: string;
};

export type LiveState = {
  status: "live" | "upcoming" | "offline";
  videoId: string | null;
  title: string | null;
  thumbnail: string | null;
  startedAt: string | null;
  scheduledStart: string | null;
  viewers: number | null;
  likes: number | null;
  lastEndedId: string | null;
  checkedAt: string;
};

export type Video = {
  id: string;
  title: string;
  description: string;
  thumbnail: string | null;
  published_at: Date | null;
  duration_s: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  kind: "video" | "short" | "live" | "upcoming" | "replay";
  scheduled_start: Date | null;
  actual_start: Date | null;
  actual_end: Date | null;
  concurrent_viewers: number | null;
  categories: string[];
  featured: boolean;
};

// ───────────────────────── low-level API access ─────────────────────────

// Quota is buffered in memory and flushed at most once a minute (one atomic upsert).
let quotaBuf = 0;
let quotaFlushAt = 0;
async function trackQuota(units: number) {
  quotaBuf += units;
  if (Date.now() - quotaFlushAt < 60_000) return;
  quotaFlushAt = Date.now();
  const add = quotaBuf;
  quotaBuf = 0;
  const day = istDay();
  await sql`
    insert into settings (key, value, updated_at) values ('health:yt_quota', ${sql.json({ day, units: add })}, now())
    on conflict (key) do update set updated_at = now(), value =
      case when settings.value->>'day' = ${day}
        then jsonb_build_object('day', ${day}::text, 'units', coalesce((settings.value->>'units')::int, 0) + ${add}::int)
        else jsonb_build_object('day', ${day}::text, 'units', ${add}::int) end`;
}

let tokenCache: { token: string; exp: number } | null = null;

export async function getAccessToken(): Promise<string | null> {
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !YOUTUBE_REFRESH_TOKEN) return null;
  const res = await fetch(process.env.GOOGLE_TOKEN_URI || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: YOUTUBE_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  await setHealth("yt_oauth", { ok: res.ok, error: data.error_description || data.error || null });
  if (!res.ok || !data.access_token) return null;
  tokenCache = { token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return tokenCache.token;
}

type YtOpts = { oauth?: boolean; cost?: number };

export async function yt<T = any>(path: string, params: Record<string, string | number | undefined>, opts: YtOpts = {}): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  const headers: Record<string, string> = {};
  if (opts.oauth) {
    const t = await getAccessToken();
    if (!t) throw new Error("YouTube OAuth token unavailable");
    headers.authorization = `Bearer ${t}`;
  }
  const keys = [process.env.YOUTUBE_API_KEY, process.env.YOUTUBE_API_KEY_FALLBACK].filter(Boolean) as string[];
  let lastErr = "";
  for (let i = 0; i < (opts.oauth ? 1 : Math.max(1, keys.length)); i++) {
    const q = new URLSearchParams(qs);
    if (!opts.oauth && keys[i]) q.set("key", keys[i]);
    const res = await fetch(`${API}/${path}?${q}`, { headers, cache: "no-store" });
    if (res.ok) {
      await trackQuota(opts.cost ?? 1).catch(() => {});
      return (await res.json()) as T;
    }
    const body = await res.text();
    lastErr = `${res.status} ${body.slice(0, 300)}`;
    if (!(res.status === 403 && /quota|rateLimit/i.test(body))) break; // only rotate keys on quota errors
  }
  await setHealth("yt_api", { ok: false, error: lastErr }).catch(() => {});
  throw new Error(`YouTube API ${path}: ${lastErr}`);
}

export function channelId() {
  return process.env.YOUTUBE_CHANNEL_ID || "";
}

function parseDuration(iso?: string) {
  if (!iso) return null;
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return null;
  return (+(m[1] || 0)) * 86400 + (+(m[2] || 0)) * 3600 + (+(m[3] || 0)) * 60 + (+(m[4] || 0));
}

function bestThumb(t: any) {
  return t?.maxres?.url || t?.standard?.url || t?.high?.url || t?.medium?.url || t?.default?.url || null;
}

function categorize(title: string, description: string) {
  const s = `${title} ${description}`.toLowerCase();
  const cats = new Set<string>();
  if (/react|reaction/.test(s)) cats.add("reactions");
  if (/highlight|montage|clutch|best moment|insane|1v4|1 vs 4|booyah/.test(s)) cats.add("highlights");
  if (/free ?fire|\bff\b|ranked|gameplay|custom|\bcs\b|\bbr\b|guild|squad|headshot/.test(s)) cats.add("gameplay");
  return [...cats];
}

const shortsCache = new Map<string, boolean>();
async function isShort(id: string, dur: number | null) {
  if (dur === null || dur > 180) return false;
  if (shortsCache.has(id)) return shortsCache.get(id)!;
  try {
    const res = await fetch(`https://www.youtube.com/shorts/${id}`, { method: "HEAD", redirect: "manual", cache: "no-store" });
    const short = res.status === 200;
    shortsCache.set(id, short);
    return short;
  } catch {
    return dur <= 60;
  }
}

// ───────────────────────── channel ─────────────────────────

export async function syncChannel(): Promise<Channel | null> {
  const id = channelId();
  const params: Record<string, string> = { part: "snippet,statistics,brandingSettings,contentDetails" };
  if (id) params.id = id;
  else params.forHandle = process.env.YOUTUBE_CHANNEL_HANDLE || "@PAVANI_GAMING";
  const data = await yt("channels", params);
  const c = data.items?.[0];
  if (!c) return null;
  const banner = c.brandingSettings?.image?.bannerExternalUrl ? `${c.brandingSettings.image.bannerExternalUrl}=w2560-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj` : null;
  const ch: Channel = {
    id: c.id,
    title: c.snippet?.title ?? "PAVANI GAMING",
    description: c.snippet?.description ?? "",
    customUrl: c.snippet?.customUrl ?? null,
    avatar: bestThumb(c.snippet?.thumbnails)?.replace(/=s\d+-/, "=s800-") ?? null,
    banner,
    subscribers: c.statistics?.hiddenSubscriberCount ? null : Number(c.statistics?.subscriberCount ?? NaN) || null,
    hiddenSubscribers: !!c.statistics?.hiddenSubscriberCount,
    views: Number(c.statistics?.viewCount ?? NaN) || null,
    videos: Number(c.statistics?.videoCount ?? NaN) || null,
    uploadsPlaylist: c.contentDetails?.relatedPlaylists?.uploads ?? null,
    publishedAt: c.snippet?.publishedAt ?? null,
    country: c.snippet?.country ?? null,
    syncedAt: new Date().toISOString(),
  };
  await setKv("yt:channel", ch);
  await setHealth("yt_api", { ok: true, error: null });
  // keep a daily snapshot for growth charts on the owner dashboard
  await setKv(`yt:snap:${istDay()}`, { subscribers: ch.subscribers, views: ch.views, videos: ch.videos });
  return ch;
}

let channelAttempt = 0;
export async function getChannel(): Promise<Channel | null> {
  const ch = await getKv<Channel>("yt:channel");
  if (ch && Date.now() - new Date(ch.syncedAt).getTime() < 45 * 60_000) return ch;
  if (Date.now() - channelAttempt < 5 * 60_000) return ch; // the background job keeps it fresh; don't hammer the API from page views
  channelAttempt = Date.now();
  try {
    return (await syncChannel()) ?? ch;
  } catch {
    return ch;
  }
}

// ───────────────────────── videos ─────────────────────────

async function upsertVideos(ids: string[]) {
  const out: Video[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const data = await yt("videos", { part: "snippet,contentDetails,statistics,liveStreamingDetails,status", id: chunk.join(","), maxResults: 50 });
    const items: any[] = data.items ?? [];
    // Shorts checks run in parallel (they are plain HEAD requests, no quota)
    const shortFlags = await Promise.all(
      items.map((v) => {
        const lbc = v.snippet?.liveBroadcastContent;
        if (lbc === "live" || lbc === "upcoming" || v.liveStreamingDetails?.actualStartTime) return Promise.resolve(false);
        return isShort(v.id, parseDuration(v.contentDetails?.duration));
      }),
    );
    const rows: any[] = [];
    items.forEach((v, idx) => {
      const dur = parseDuration(v.contentDetails?.duration);
      const lbc = v.snippet?.liveBroadcastContent;
      const lsd = v.liveStreamingDetails ?? {};
      let kind: Video["kind"] = "video";
      if (lbc === "live") kind = "live";
      else if (lbc === "upcoming") kind = "upcoming";
      else if (lsd.actualStartTime) kind = "replay";
      else if (shortFlags[idx]) kind = "short";
      const cats = categorize(v.snippet?.title ?? "", v.snippet?.description ?? "");
      const row = {
        id: v.id as string,
        title: v.snippet?.title ?? "",
        description: v.snippet?.description ?? "",
        thumbnail: bestThumb(v.snippet?.thumbnails),
        published_at: v.snippet?.publishedAt ?? null,
        duration_s: dur,
        views: v.statistics?.viewCount ?? null,
        likes: v.statistics?.likeCount ?? null,
        comments: v.statistics?.commentCount ?? null,
        kind,
        privacy: v.status?.privacyStatus ?? null,
        scheduled_start: lsd.scheduledStartTime ?? null,
        actual_start: lsd.actualStartTime ?? null,
        actual_end: lsd.actualEndTime ?? null,
        concurrent_viewers: lsd.concurrentViewers ? Number(lsd.concurrentViewers) : null,
        categories: cats,
      };
      rows.push(row);
      out.push({ ...row, published_at: row.published_at ? new Date(row.published_at) : null, views: row.views ? Number(row.views) : null, likes: row.likes ? Number(row.likes) : null, comments: row.comments ? Number(row.comments) : null, scheduled_start: row.scheduled_start ? new Date(row.scheduled_start) : null, actual_start: row.actual_start ? new Date(row.actual_start) : null, actual_end: row.actual_end ? new Date(row.actual_end) : null, categories: cats, featured: false } as Video);
    });
    if (rows.length) {
      // one round trip for the whole chunk
      await sql`
        insert into yt_videos ${sql(rows)}
        on conflict (id) do update set
          title = excluded.title, description = excluded.description, thumbnail = excluded.thumbnail,
          published_at = excluded.published_at, duration_s = excluded.duration_s, views = excluded.views,
          likes = excluded.likes, comments = excluded.comments, kind = excluded.kind, privacy = excluded.privacy,
          scheduled_start = excluded.scheduled_start, actual_start = excluded.actual_start, actual_end = excluded.actual_end,
          concurrent_viewers = excluded.concurrent_viewers, hidden = false,
          categories = case when yt_videos.categories_locked then yt_videos.categories else excluded.categories end,
          updated_at = now()`;
    }
    // videos the API no longer returns are private/deleted → hide them
    const returned = new Set((data.items ?? []).map((v: any) => v.id));
    const gone = chunk.filter((id) => !returned.has(id));
    if (gone.length) await sql`update yt_videos set hidden = true where id = any(${gone})`;
  }
  return out;
}

/** Pulls the uploads playlist. First run pages deep; later runs only look at the newest 50. */
export async function syncUploads(opts: { deep?: boolean } = {}) {
  const ch = (await getKv<Channel>("yt:channel")) ?? (await syncChannel());
  if (!ch?.uploadsPlaylist) return { added: [] as Video[] };
  // First full sync never sends "new video" notifications for the back catalogue.
  const firstRun = !(await getKv("yt:last_sync"));
  const maxPages = opts.deep || firstRun ? 20 : 1;
  const ids: string[] = [];
  let pageToken: string | undefined;
  for (let p = 0; p < maxPages; p++) {
    const data = await yt("playlistItems", { part: "contentDetails", playlistId: ch.uploadsPlaylist, maxResults: 50, pageToken });
    ids.push(...(data.items ?? []).map((i: any) => i.contentDetails?.videoId).filter(Boolean));
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  const existing = new Set((await sql<{ id: string }[]>`select id from yt_videos where id = any(${ids})`).map((r) => r.id));
  const videos = await upsertVideos(ids);
  await setKv("yt:last_sync", { at: new Date().toISOString(), count: ids.length });
  invalidate("yt:");
  const added = firstRun ? [] : videos.filter((v) => !existing.has(v.id));
  return { added, all: videos };
}

export async function syncPlaylists() {
  const id = channelId();
  if (!id) return;
  let pageToken: string | undefined;
  for (let p = 0; p < 5; p++) {
    const data = await yt("playlists", { part: "snippet,contentDetails,status", channelId: id, maxResults: 50, pageToken });
    for (const pl of data.items ?? []) {
      if (pl.status?.privacyStatus && pl.status.privacyStatus !== "public") continue;
      const items = await yt("playlistItems", { part: "contentDetails", playlistId: pl.id, maxResults: 50 });
      const vids = (items.items ?? []).map((i: any) => i.contentDetails?.videoId).filter(Boolean);
      await sql`insert into yt_playlists (id, title, description, thumbnail, item_count, video_ids, updated_at)
                values (${pl.id}, ${pl.snippet?.title ?? ""}, ${pl.snippet?.description ?? ""}, ${bestThumb(pl.snippet?.thumbnails)},
                        ${pl.contentDetails?.itemCount ?? null}, ${vids}, now())
                on conflict (id) do update set title = excluded.title, description = excluded.description, thumbnail = excluded.thumbnail,
                  item_count = excluded.item_count, video_ids = excluded.video_ids, updated_at = now()`;
    }
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
}

/** Refresh stats for live/upcoming rows and the most recent uploads. */
export async function refreshVideoIds(ids: string[]) {
  if (!ids.length) return [];
  const r = await upsertVideos(ids);
  invalidate("yt:");
  return r;
}

// ───────────────────────── live detection ─────────────────────────

/** Free (no quota) check: the channel /live URL resolves to the current or next stream's watch page. */
export async function scrapeLiveCandidate(): Promise<string | null> {
  const id = channelId();
  if (!id) return null;
  try {
    const res = await fetch(`https://www.youtube.com/channel/${id}/live`, {
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        "accept-language": "en-US,en;q=0.9",
        cookie: "CONSENT=YES+1; SOCS=CAI",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const html = await res.text();
    const canon = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/);
    return canon?.[1] ?? null;
  } catch {
    return null;
  }
}

export async function getLiveState(): Promise<LiveState> {
  return (
    (await getKv<LiveState>("yt:live")) ?? {
      status: "offline",
      videoId: null,
      title: null,
      thumbnail: null,
      startedAt: null,
      scheduledStart: null,
      viewers: null,
      likes: null,
      lastEndedId: null,
      checkedAt: new Date(0).toISOString(),
    }
  );
}

// ───────────────────────── reads for pages ─────────────────────────

type ListOpts = {
  kind?: Video["kind"] | Video["kind"][];
  category?: string;
  q?: string;
  sort?: "latest" | "popular" | "oldest" | "liked";
  limit?: number;
  offset?: number;
  featured?: boolean;
  ids?: string[];
};

export function listVideos(opts: ListOpts) {
  return cached(`yt:list:${JSON.stringify(opts)}`, 60_000, () => listVideosRaw(opts));
}

async function listVideosRaw(opts: ListOpts) {
  const kinds = opts.kind ? (Array.isArray(opts.kind) ? opts.kind : [opts.kind]) : null;
  const order =
    opts.sort === "popular" ? sql`views desc nulls last` : opts.sort === "oldest" ? sql`published_at asc` : opts.sort === "liked" ? sql`likes desc nulls last` : sql`published_at desc nulls last`;
  const q = opts.q ? `%${opts.q}%` : null;
  return sql<Video[]>`
    select id, title, description, thumbnail, published_at, duration_s, views::float8 as views, likes::float8 as likes, comments::float8 as comments,
           kind, scheduled_start, actual_start, actual_end, concurrent_viewers, categories, featured
    from yt_videos
    where not hidden and (privacy is null or privacy = 'public')
      ${kinds ? sql`and kind = any(${kinds})` : sql``}
      ${opts.category ? sql`and ${opts.category} = any(categories)` : sql``}
      ${q ? sql`and (title ilike ${q} or description ilike ${q})` : sql``}
      ${opts.featured ? sql`and featured` : sql``}
      ${opts.ids ? sql`and id = any(${opts.ids})` : sql``}
    order by ${order}
    limit ${opts.limit ?? 24} offset ${opts.offset ?? 0}`;
}

export function getVideo(id: string) {
  return cached(`yt:video:${id}`, 60_000, () => getVideoRaw(id));
}

async function getVideoRaw(id: string) {
  const rows = await sql<Video[]>`
    select id, title, description, thumbnail, published_at, duration_s, views::float8 as views, likes::float8 as likes, comments::float8 as comments,
           kind, scheduled_start, actual_start, actual_end, concurrent_viewers, categories, featured
    from yt_videos where id = ${id}`;
  return rows[0] ?? null;
}

export function upcomingStreams() {
  return cached("yt:upcoming", 30_000, () => sql<Video[]>`
    select id, title, description, thumbnail, published_at, duration_s, views::float8 as views, likes::float8 as likes, comments::float8 as comments,
           kind, scheduled_start, actual_start, actual_end, concurrent_viewers, categories, featured
    from yt_videos where kind = 'upcoming' and not hidden and (privacy is null or privacy = 'public')
      and scheduled_start > now() - interval '2 hours'
    order by scheduled_start asc limit 20`.then((r) => [...r]));
}

export function thumb(id: string, q: "hq" | "max" | "mq" = "hq") {
  return `https://i.ytimg.com/vi/${id}/${q === "max" ? "maxresdefault" : q === "mq" ? "mqdefault" : "hqdefault"}.jpg`;
}
