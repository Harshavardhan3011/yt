export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export const IST = "Asia/Kolkata";

export function fmtDateTime(d: Date | string | null | undefined, opts: Intl.DateTimeFormatOptions = {}) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    ...opts,
  }).format(date) + (opts.hour === undefined && opts.timeStyle === undefined ? " IST" : "");
}

export function fmtDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "2-digit", month: "short", year: "numeric" }).format(date);
}

/** YYYY-MM-DD for "today" in IST — used for once-per-day XP. */
export function istDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function compact(n: number | bigint | string | null | undefined) {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(v);
}

export function num(n: number | bigint | string | null | undefined) {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  return Number.isFinite(v) ? new Intl.NumberFormat("en-IN").format(v) : "—";
}

export function duration(sec: number | null | undefined) {
  if (!sec && sec !== 0) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export function timeAgo(d: Date | string | null | undefined) {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  const diff = (Date.now() - date.getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [3600, "minute"],
    [86400, "hour"],
    [604800, "day"],
    [2629800, "week"],
    [31557600, "month"],
    [Infinity, "year"],
  ];
  const div: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2629800, year: 31557600 };
  for (const [limit, unit] of steps) {
    if (Math.abs(diff) < limit) return rtf.format(-Math.round(diff / div[unit]), unit);
  }
  return "";
}

export function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

/**
 * Right-sized YouTube thumbnail. The DB stores maxres (1280×720, often 100–200 KB); cards only need
 * md = hqdefault 480×360 (~20 KB; the 4:3 bars are cropped by object-cover) or sm = mqdefault 320×180.
 * YouTube renders every size from the custom thumbnail, so nothing changes visually.
 */
export function ytThumb(url: string | null | undefined, size: "sm" | "md" | "lg" = "md"): string {
  if (!url) return "";
  if (size === "lg") return url;
  const m = url.match(/^https:\/\/i\d?\.ytimg\.com\/vi(?:_webp)?\/([\w-]{6,})\/\w+\.(?:jpg|webp)/);
  return m ? `https://i.ytimg.com/vi/${m[1]}/${size === "sm" ? "mqdefault" : "hqdefault"}.jpg` : url;
}

export function siteUrl(path = "") {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
  return base + path;
}

export function str(v: FormDataEntryValue | null | undefined) {
  return typeof v === "string" ? v.trim() : "";
}
export function intOrNull(v: FormDataEntryValue | null | undefined) {
  const s = str(v);
  if (!s) return null;
  const n = Number.parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}
