import "server-only";
import { sql } from "./db";
import { cached } from "./cache";
import { getKv, setKv } from "./settings";
import { yt } from "./youtube";

/**
 * Creator Studio — "Idea Planner" (stats → when / how long / what to post) and "AI Researcher"
 * (trend research → content ideas). Works fully without an AI key: every number comes from the
 * channel's own public YouTube data (yt_videos) and live-chat activity, and ideas fall back to
 * data-driven templates. If the website has AI_PROVIDER / AI_API_KEY (Gemini or OpenAI-compatible),
 * the AI only rewrites/expands on top of those facts — it never sees private data or secrets.
 */

export const IST = "Asia/Kolkata";
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Row = { id: string; title: string; kind: "video" | "short" | "replay"; views: number; likes: number; comments: number; duration_s: number | null; at: Date };
type Kind = Row["kind"];
type Slot = { label: string; score: number; n: number; medianViews: number };
type Bucket = { label: string; score: number; n: number; medianViews: number };

export type KindStats = {
  kind: Kind;
  label: string;
  count: number;
  last90: number;
  medianViews: number;
  medianDuration: number | null;
  engagement: number; // (likes + comments) / views, median
  lastAt: string | null;
  daysSinceLast: number | null;
  perWeek: number; // uploads / week over the last 12 weeks
};

export type Planner = {
  generatedAt: string;
  total: number;
  kinds: KindStats[];
  liveHours: Slot[]; // by IST start hour
  liveDays: Slot[];
  liveSlots: Slot[]; // top day+time combos
  shortHours: Slot[];
  shortDays: Slot[];
  liveLength: Bucket[];
  shortLength: Bucket[];
  keywordsTop: { word: string; score: number; n: number }[];
  keywordsLow: { word: string; score: number; n: number }[];
  weekly: { week: string; live: number; short: number; video: number; liveViews: number }[];
  chatHours: { hour: number; messages: number }[];
  recommendations: { title: string; detail: string; tone: "fire" | "ok" | "warn" }[];
  weekPlan: { day: string; items: { type: "Live" | "Short" | "Long video"; time: string; note: string }[] }[];
};

const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function istParts(d: Date) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: IST, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const wd = p.find((x) => x.type === "weekday")?.value ?? "Mon";
  return { day: DAYS.indexOf(wd.slice(0, 3)), hour: Number(p.find((x) => x.type === "hour")?.value ?? 0) % 24 };
}
export const hourLabel = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 ? "AM" : "PM"}`;
const rangeLabel = (h: number, span = 2) => `${hourLabel(h)}–${hourLabel((h + span) % 24)}`;

const STOP = new Set(
  ("the a an and or of to in on for with is are was be at by it this that my your our from as live stream streaming streams video videos ff free fire freefire garena garenafreefire " +
    "shorts short viral trending foryou foryoupage fyp pavani gaming pavanigaming pavanigamingff pg telugu tamil hindi india indian today day new part ep episode vs x " +
    "lo ki ni ga ra na nu ki tho kosam game games gameplay").split(" "),
);
function tokens(title: string) {
  return [...new Set(title.toLowerCase().replace(/#/g, " ").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)))];
}

async function loadRows(): Promise<Row[]> {
  const rows = await sql<{ id: string; title: string; kind: Kind; views: string | null; likes: string | null; comments: string | null; duration_s: number | null; published_at: Date | null; actual_start: Date | null }[]>`
    select id, title, kind, views, likes, comments, duration_s, published_at, actual_start from yt_videos
    where not hidden and (privacy is null or privacy = 'public') and kind in ('video', 'short', 'replay') and published_at is not null`;
  return rows.map((r) => ({
    id: r.id, title: r.title, kind: r.kind, views: Number(r.views ?? 0), likes: Number(r.likes ?? 0), comments: Number(r.comments ?? 0),
    duration_s: r.duration_s, at: new Date(r.kind === "replay" && r.actual_start ? r.actual_start : r.published_at!),
  }));
}

function slots(rows: (Row & { score: number })[], key: (r: Row) => number, label: (k: number) => string, minN = 3): Slot[] {
  const g = new Map<number, (Row & { score: number })[]>();
  for (const r of rows) {
    const k = key(r);
    g.set(k, [...(g.get(k) ?? []), r]);
  }
  return [...g.entries()]
    .filter(([, v]) => v.length >= minN)
    .map(([k, v]) => ({ label: label(k), score: round(median(v.map((x) => x.score))), n: v.length, medianViews: Math.round(median(v.map((x) => x.views))), k }))
    .sort((a, b) => a.k - b.k)
    .map(({ k: _k, ...s }) => s);
}

function buckets(rows: (Row & { score: number })[], edges: [number, string][]): Bucket[] {
  const out: Bucket[] = [];
  for (let i = 0; i < edges.length; i++) {
    const [lo, label] = edges[i];
    const hi = edges[i + 1]?.[0] ?? Infinity;
    const v = rows.filter((r) => r.duration_s != null && r.duration_s >= lo && r.duration_s < hi);
    if (v.length) out.push({ label, score: round(median(v.map((x) => x.score))), n: v.length, medianViews: Math.round(median(v.map((x) => x.views))) });
  }
  return out;
}

const KIND_LABEL: Record<Kind, string> = { replay: "Live streams", short: "Shorts", video: "Long videos" };

export function plannerStats(): Promise<Planner> {
  return cached("studio:planner", 10 * 60_000, buildPlanner);
}

async function buildPlanner(): Promise<Planner> {
  const now = Date.now();
  const [all, chat] = await Promise.all([
    loadRows(),
    sql<{ hour: number; n: number }[]>`
      select extract(hour from created_at at time zone 'Asia/Kolkata')::int as hour, count(*)::int as n
      from ytbot_messages where created_at > now() - interval '90 days' group by 1 order by 1`.catch(() => []),
  ]);
  const year = all.filter((r) => now - r.at.getTime() < 365 * 86400_000);
  const base = year.length >= 10 ? year : all;
  const kindMedian = new Map<Kind, number>();
  for (const k of ["replay", "short", "video"] as Kind[]) kindMedian.set(k, Math.max(1, median(base.filter((r) => r.kind === k).map((r) => r.views))));
  // performance = views relative to the usual result for that format; skip videos younger than 3 days (still growing)
  const scored = base.filter((r) => now - r.at.getTime() > 3 * 86400_000).map((r) => ({ ...r, score: r.views / kindMedian.get(r.kind)! }));

  const kinds: KindStats[] = (["replay", "short", "video"] as Kind[]).map((k) => {
    const v = all.filter((r) => r.kind === k).sort((a, b) => b.at.getTime() - a.at.getTime());
    const last = v[0]?.at ?? null;
    const recent = v.filter((r) => now - r.at.getTime() < 84 * 86400_000);
    return {
      kind: k, label: KIND_LABEL[k], count: v.length, last90: v.filter((r) => now - r.at.getTime() < 90 * 86400_000).length,
      medianViews: Math.round(median(v.filter((r) => now - r.at.getTime() < 365 * 86400_000).map((r) => r.views)) || median(v.map((r) => r.views))),
      medianDuration: v.length ? Math.round(median(v.map((r) => r.duration_s ?? 0))) : null,
      engagement: round(median(v.filter((r) => r.views > 50).map((r) => (r.likes + r.comments) / r.views)), 4),
      lastAt: last ? last.toISOString() : null, daysSinceLast: last ? Math.floor((now - last.getTime()) / 86400_000) : null,
      perWeek: round(recent.length / 12, 1),
    };
  });

  const live = scored.filter((r) => r.kind === "replay");
  const shorts = scored.filter((r) => r.kind === "short");
  const liveHours = slots(live, (r) => istParts(r.at).hour, (h) => hourLabel(h));
  const liveDays = slots(live, (r) => istParts(r.at).day, (d) => DAYS[d]);
  const liveSlots = slots(live, (r) => { const p = istParts(r.at); return p.day * 100 + Math.floor(p.hour / 2) * 2; }, (k) => `${DAYS[Math.floor(k / 100)]} ${rangeLabel(k % 100)}`)
    .sort((a, b) => b.score - a.score).slice(0, 5);
  const shortHours = slots(shorts, (r) => istParts(r.at).hour, (h) => hourLabel(h), 2);
  const shortDays = slots(shorts, (r) => istParts(r.at).day, (d) => DAYS[d], 2);
  const liveLength = buckets(live, [[0, "< 1 h"], [3600, "1–2 h"], [7200, "2–3 h"], [10800, "3–4 h"], [14400, "4 h +"]]);
  const shortLength = buckets(shorts, [[0, "< 15 s"], [15, "15–30 s"], [30, "30–45 s"], [45, "45–60 s"], [60, "60 s +"]]);

  // title keywords that over/under-perform (seen in ≥3 titles, and not in almost every title)
  const kw = new Map<string, number[]>();
  for (const r of scored) for (const t of tokens(r.title)) kw.set(t, [...(kw.get(t) ?? []), r.score]);
  const kwList = [...kw.entries()].filter(([, s]) => s.length >= 3 && s.length < scored.length * 0.6).map(([word, s]) => ({ word, score: round(median(s)), n: s.length }));
  const keywordsTop = [...kwList].sort((a, b) => b.score - a.score).slice(0, 10);
  const keywordsLow = [...kwList].sort((a, b) => a.score - b.score).slice(0, 6);

  const weekly: Planner["weekly"] = [];
  for (let w = 11; w >= 0; w--) {
    const from = now - (w + 1) * 7 * 86400_000, to = now - w * 7 * 86400_000;
    const inW = all.filter((r) => r.at.getTime() >= from && r.at.getTime() < to);
    const lv = inW.filter((r) => r.kind === "replay");
    weekly.push({ week: new Date(to).toISOString().slice(0, 10), live: lv.length, short: inW.filter((r) => r.kind === "short").length, video: inW.filter((r) => r.kind === "video").length, liveViews: Math.round(median(lv.map((r) => r.views))) });
  }

  const p: Planner = {
    generatedAt: new Date().toISOString(), total: all.length, kinds, liveHours, liveDays, liveSlots, shortHours, shortDays, liveLength, shortLength,
    keywordsTop, keywordsLow, weekly, chatHours: chat.map((c) => ({ hour: c.hour, messages: c.n })), recommendations: [], weekPlan: [],
  };
  p.recommendations = recommend(p);
  p.weekPlan = weekPlan(p);
  return p;
}

const best = <T extends { score: number; n: number }>(a: T[], minN = 3) => [...a].filter((x) => x.n >= minN).sort((x, y) => y.score - x.score)[0];

function recommend(p: Planner): Planner["recommendations"] {
  const out: Planner["recommendations"] = [];
  const k = Object.fromEntries(p.kinds.map((x) => [x.kind, x])) as Record<Kind, KindStats>;
  const slot = p.liveSlots[0];
  const hour = best(p.liveHours, 5);
  const day = best(p.liveDays, 5);
  if (slot) out.push({ tone: "fire", title: `Best live slot: ${slot.label} IST`, detail: `Streams started then get ${slot.score}× your usual live views (median ${slot.medianViews.toLocaleString("en-IN")} views, ${slot.n} streams).` });
  else if (hour) out.push({ tone: "fire", title: `Go live around ${hour.label} IST`, detail: `${hour.score}× usual views from ${hour.n} streams.` });
  if (day && hour) out.push({ tone: "ok", title: `Strongest day: ${day.label} · strongest start hour: ${hour.label}`, detail: `${day.label} streams average ${day.score}× and ${hour.label} starts ${hour.score}× the channel median.` });
  const len = best(p.liveLength, 5);
  if (len) out.push({ tone: "ok", title: `Live length sweet spot: ${len.label}`, detail: `Streams of ${len.label} reach ${len.score}× usual views (${len.n} streams). Your median stream is ${Math.round((k.replay.medianDuration ?? 0) / 360) / 10} h.` });

  if (k.short.count) {
    const ratio = k.replay.medianViews ? round(k.short.medianViews / k.replay.medianViews, 1) : 0;
    const since = k.short.daysSinceLast;
    const sHour = best(p.shortHours, 2);
    out.push({
      tone: since != null && since > 14 ? "warn" : "ok",
      title: since != null && since > 14 ? `Restart Shorts — last one was ${since} days ago` : `Keep Shorts going (${k.short.perWeek}/week now)`,
      detail: `A Short gets a median ${k.short.medianViews.toLocaleString("en-IN")} views${ratio ? ` (${ratio}× a live replay)` : ""}. Aim for 3–5 Shorts a week${sHour ? `, posted around ${sHour.label} IST` : ""}, cut from the best stream moments.`,
    });
    const sl = best(p.shortLength, 3);
    if (sl) out.push({ tone: "ok", title: `Shorts length: ${sl.label}`, detail: `${sl.score}× the usual Short views (${sl.n} Shorts).` });
  } else {
    out.push({ tone: "warn", title: "Start posting Shorts", detail: "No Shorts yet — clip 20–40 s highlights (clutches, 1v4s, funny moments) from each stream." });
  }
  if (!k.video.count) out.push({ tone: "warn", title: "Add 1 long video a week", detail: "The channel has only lives and Shorts. A weekly 8–15 min edited highlight/tips video brings search & suggested traffic that lives don't get." });
  else out.push({ tone: "ok", title: `Long videos: ${k.video.perWeek}/week`, detail: `Median ${k.video.medianViews.toLocaleString("en-IN")} views, ${Math.round((k.video.medianDuration ?? 0) / 60)} min.` });

  const top = p.keywordsTop.slice(0, 4).map((x) => `“${x.word}” (${x.score}×)`).join(", ");
  if (top) out.push({ tone: "fire", title: "Topics that pull views", detail: `Titles with ${top} beat your average. Reuse them in titles & thumbnails.` });
  const peakChat = [...p.chatHours].sort((a, b) => b.messages - a.messages)[0];
  if (peakChat) out.push({ tone: "ok", title: `Chat is busiest at ${hourLabel(peakChat.hour)} IST`, detail: "Run polls, giveaways and chat games around that hour." });
  const recent = p.weekly.slice(-4).reduce((s, w) => s + w.live, 0) / 4;
  out.push({ tone: "ok", title: `Live cadence: ${round(recent, 1)} streams/week (last 4 weeks)`, detail: recent >= 5 ? "Great consistency — keep the same start time every day so viewers can plan." : "Streaming on fixed days at a fixed time builds a habit for viewers." });
  return out;
}

function weekPlan(p: Planner): Planner["weekPlan"] {
  const liveHour = best(p.liveHours, 5)?.label ?? "8 PM";
  const shortHour = best(p.shortHours, 2)?.label ?? "6 PM";
  const dayOrder = [...p.liveDays].sort((a, b) => b.score - a.score).map((d) => d.label);
  const longDay = dayOrder[0] ?? "Sat";
  return DAYS.map((day, i) => {
    const items: Planner["weekPlan"][number]["items"] = [];
    items.push({ type: "Live", time: liveHour, note: dayOrder.slice(0, 2).includes(day) ? "Prime day — big event / custom room / giveaway" : "Regular rank push / customs" });
    if (i % 2 === 0 || i === 5) items.push({ type: "Short", time: shortHour, note: "Best clip from the last stream (20–40 s, hook in the first 2 s)" });
    if (day === longDay) items.push({ type: "Long video", time: "12 PM", note: "8–15 min highlights / tips video from the week's streams" });
    return { day, items };
  });
}

// ───────────────────────── AI (optional) ─────────────────────────

export function aiConfigured() {
  return Boolean(process.env.AI_API_KEY && (process.env.AI_PROVIDER || "gemini"));
}

/** One completion. Returns null if no key is set or the call fails — callers always have a non-AI fallback. */
export async function aiComplete(prompt: string, { maxTokens = 1400 } = {}): Promise<string | null> {
  const key = process.env.AI_API_KEY;
  if (!key) return null;
  const provider = (process.env.AI_PROVIDER || "gemini").toLowerCase();
  const model = process.env.AI_MODEL || (provider === "gemini" ? "gemini-2.0-flash" : "gpt-4o-mini");
  try {
    if (provider === "gemini") {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: maxTokens, temperature: 0.8 } }),
        signal: AbortSignal.timeout(40_000),
      });
      const j = (await r.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || null;
    }
    const base = provider === "groq" ? "https://api.groq.com/openai/v1" : provider === "openrouter" ? "https://openrouter.ai/api/v1" : process.env.AI_BASE_URL || "https://api.openai.com/v1";
    const r = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0.8, messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(40_000),
    });
    const j = (await r.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[] };
    return j.choices?.[0]?.message?.content || null;
  } catch {
    return null;
  }
}

// ───────────────────────── AI Researcher ─────────────────────────

export type Trend = { id: string; title: string; channel: string; views: number; publishedAt: string; durationS: number | null; short: boolean };
export type Idea = { title: string; format: "Live" | "Short" | "Long video"; hook: string; why: string; when: string; tags: string[] };
export type Research = {
  at: string;
  query: string;
  language: string;
  format: string;
  trends: Trend[];
  trendWords: { word: string; n: number }[];
  ideas: Idea[];
  source: "ai" | "data";
  note: string | null;
  by: string | null;
};

const iso = (d: string | undefined) => {
  const m = (d ?? "").match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  return m ? (+(m[1] || 0)) * 86400 + (+(m[2] || 0)) * 3600 + (+(m[3] || 0)) * 60 + (+(m[4] || 0)) : null;
};

/** Trending Free Fire videos for a query (last 7 days, by views). ~101 quota units — callers rate-limit. */
export async function researchTrends(query: string, language: string): Promise<Trend[]> {
  const lang = language === "hindi" ? "hi" : language === "english" ? "en" : "te";
  const after = new Date(Date.now() - 7 * 86400_000).toISOString();
  const s = await yt<{ items?: { id?: { videoId?: string } }[] }>("search", {
    part: "id", q: query, type: "video", order: "viewCount", publishedAfter: after, regionCode: "IN", relevanceLanguage: lang, maxResults: 15,
  }, { cost: 100 });
  const ids = (s.items ?? []).map((i) => i.id?.videoId).filter(Boolean) as string[];
  if (!ids.length) return [];
  const v = await yt<{ items?: { id: string; snippet?: { title?: string; channelTitle?: string; publishedAt?: string }; statistics?: { viewCount?: string }; contentDetails?: { duration?: string } }[] }>("videos", {
    part: "snippet,statistics,contentDetails", id: ids.join(","), maxResults: 50,
  });
  return (v.items ?? [])
    .map((x) => {
      const d = iso(x.contentDetails?.duration);
      return { id: x.id, title: x.snippet?.title ?? "", channel: x.snippet?.channelTitle ?? "", views: Number(x.statistics?.viewCount ?? 0), publishedAt: x.snippet?.publishedAt ?? "", durationS: d, short: d != null && d <= 180 };
    })
    .sort((a, b) => b.views - a.views);
}

function trendWords(trends: Trend[]) {
  const m = new Map<string, number>();
  for (const t of trends) for (const w of tokens(t.title)) m.set(w, (m.get(w) ?? 0) + 1);
  return [...m.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([word, n]) => ({ word, n }));
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Data-driven ideas without AI: trending words × the channel's proven formats × the best slots. */
function templateIdeas(p: Planner, words: { word: string; n: number }[], format: string): Idea[] {
  const liveWhen = p.liveSlots[0]?.label ? `${p.liveSlots[0].label} IST` : `${best(p.liveHours, 5)?.label ?? "8 PM"} IST`;
  const shortWhen = `${best(p.shortHours, 2)?.label ?? "6 PM"} IST`;
  const trend = words.map((w) => w.word);
  const mine = p.keywordsTop.map((w) => w.word);
  const pick = (a: string[], i: number, d: string) => a[i % Math.max(1, a.length)] ?? d;
  const ideas: Idea[] = [
    { format: "Live", title: `${cap(pick(trend, 0, "rank push"))} LIVE — viewers vs PAVANI custom rooms`, hook: "Open with a 1v4 challenge for subscribers in chat", why: `“${pick(trend, 0, "rank push")}” is trending in Free Fire this week and customs keep chat active.`, when: liveWhen, tags: ["live", "custom room"] },
    { format: "Live", title: `${cap(pick(mine, 0, "headshot"))} challenge stream — every kill = chat game`, hook: "Pin the challenge rules + coin rewards", why: `Your titles with “${pick(mine, 0, "headshot")}” beat your average.`, when: liveWhen, tags: ["live", "challenge"] },
    { format: "Short", title: `Impossible ${pick(trend, 1, "clutch")} 🍷🗿`, hook: "Start on the kill, no intro — 2-second hook", why: "Your “Impossible” Shorts are your most-viewed uploads.", when: shortWhen, tags: ["short", "clutch"] },
    { format: "Short", title: `${cap(pick(trend, 2, "new update"))} — 3 tips in 30 seconds`, hook: "Text on screen: “Nobody tells you this…”", why: "Tips Shorts get saved and shared; the topic is trending now.", when: shortWhen, tags: ["short", "tips"] },
    { format: "Short", title: `Funniest chat moment of the week 😂`, hook: "Show the chat message first, then the reaction", why: "Community moments bring viewers back to the next live.", when: shortWhen, tags: ["short", "community"] },
    { format: "Long video", title: `Best of the week: ${pick(trend, 3, "clutch")} highlights (10 min)`, hook: "Best play in the first 10 seconds", why: "Edited long videos get search & suggested traffic that lives don't.", when: "Sat 12 PM IST", tags: ["long", "highlights"] },
    { format: "Long video", title: `${cap(pick(trend, 4, "sensitivity"))} guide for Telugu players`, hook: "Promise one exact setting/trick in the title", why: "Guides keep getting views for months (evergreen search).", when: "Sun 11 AM IST", tags: ["long", "guide"] },
    { format: "Live", title: `Guild tryouts LIVE — join PAVANI GAMING guild`, hook: "Show the guild perks + website apply link", why: "Pushes guild applications on the website and Discord joins.", when: liveWhen, tags: ["live", "guild"] },
  ];
  return format && format !== "all" ? ideas.filter((i) => i.format.toLowerCase().startsWith(format)) : ideas;
}

function parseAiIdeas(text: string | null): Idea[] | null {
  if (!text) return null;
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) return null;
  try {
    const arr = JSON.parse(m[0]) as Partial<Idea>[];
    const out = arr
      .filter((x) => x && typeof x.title === "string")
      .map((x) => ({
        title: String(x.title).slice(0, 120),
        format: (["Live", "Short", "Long video"].includes(String(x.format)) ? x.format : "Live") as Idea["format"],
        hook: String(x.hook ?? "").slice(0, 200),
        why: String(x.why ?? "").slice(0, 300),
        when: String(x.when ?? "").slice(0, 60),
        tags: Array.isArray(x.tags) ? x.tags.map(String).slice(0, 5) : [],
      }));
    return out.length ? out.slice(0, 12) : null;
  } catch {
    return null;
  }
}

export async function runResearch({ focus, language, format, by }: { focus: string; language: string; format: string; by: string | null }): Promise<Research> {
  const query = focus ? `free fire ${focus}` : language === "hindi" ? "free fire hindi" : language === "english" ? "free fire" : "free fire telugu";
  const [p, trends] = await Promise.all([plannerStats(), researchTrends(query, language).catch(() => [] as Trend[])]);
  const words = trendWords(trends);
  let ideas: Idea[] | null = null;
  let source: Research["source"] = "data";
  let note: string | null = trends.length ? null : "YouTube search returned nothing (or the API quota is used up) — ideas are based on your own channel data only.";
  if (aiConfigured()) {
    const facts = {
      channel: "PAVANI GAMING — Telugu Free Fire live streamer", language, wantFormat: format,
      bestLiveSlots: p.liveSlots.slice(0, 3).map((s) => `${s.label} IST (${s.score}x)`),
      bestShortHour: best(p.shortHours, 2)?.label ?? null,
      formats: p.kinds.map((k) => ({ format: k.label, count: k.count, medianViews: k.medianViews, perWeek: k.perWeek, daysSinceLast: k.daysSinceLast })),
      provenKeywords: p.keywordsTop.slice(0, 8).map((k) => k.word),
      trendingTitles: trends.slice(0, 10).map((t) => `${t.title} — ${t.views} views${t.short ? " (Short)" : ""}`),
      trendingWords: words.map((w) => w.word),
    };
    const prompt = `You are a YouTube content strategist for a Telugu Free Fire gaming channel. Using ONLY these facts:\n${JSON.stringify(facts)}\n\n` +
      `Give 10 specific, fresh content ideas${format && format !== "all" ? ` (format: ${format})` : " (mix of Live, Short and Long video)"}. Titles in ${language === "english" ? "English" : language === "hindi" ? "Hinglish" : "Tenglish (Telugu in English letters) + English"}, catchy but not clickbait lies, no 18+ content.\n` +
      `Reply with ONLY a JSON array of objects: {"title","format":"Live"|"Short"|"Long video","hook","why","when","tags":[...]} — "why" must cite the facts, "when" an IST time from the facts.`;
    ideas = parseAiIdeas(await aiComplete(prompt));
    if (ideas) source = "ai";
    else note = (note ? note + " " : "") + "AI did not answer — showing data-based ideas.";
  }
  const r: Research = { at: new Date().toISOString(), query, language, format, trends: trends.slice(0, 12), trendWords: words, ideas: ideas ?? templateIdeas(p, words, format), source, note, by };
  await setKv("studio:research:last", r);
  return r;
}

export async function lastResearch() {
  return getKv<Research>("studio:research:last");
}

// ───────────────────────── idea board ─────────────────────────

export type BoardItem = Idea & { id: string; status: "idea" | "planned" | "done"; plannedFor: string | null; addedAt: string };

export async function getBoard(): Promise<BoardItem[]> {
  return (await getKv<BoardItem[]>("studio:board")) ?? [];
}
export async function saveBoard(items: BoardItem[]) {
  await setKv("studio:board", items.slice(0, 200));
}
