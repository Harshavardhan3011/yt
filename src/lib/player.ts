/** In-game rank card a guildmate shows off on their profile (player_profiles.stats). Self-reported, not verified match stats. */
export type PlayerShowStats = {
  mode?: "BR" | "CS" | null;
  points?: number | null;
  season?: string | null;
  heroic?: number | null;
  role?: string | null;
  role_level?: number | null;
  likes?: number | null;
  titles?: string[];
  as_of?: string | null;
};

export const FF_ROLE_BADGES = ["Rusher", "Rifler", "Bomber", "Sniper", "Support"];

const num = (v: unknown, max: number) => {
  const n = typeof v === "number" ? v : Number.parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.floor(n) : null;
};

/** Normalise whatever is stored / submitted into a safe stats object. */
export function cleanStats(raw: unknown): PlayerShowStats {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const mode = r.mode === "CS" ? "CS" : r.mode === "BR" ? "BR" : null;
  const season = typeof r.season === "string" && /^S?\d{1,3}$/i.test(r.season.trim()) ? `S${r.season.trim().replace(/^s/i, "")}` : null;
  const role = typeof r.role === "string" && FF_ROLE_BADGES.includes(r.role) ? r.role : null;
  const titles = (Array.isArray(r.titles) ? r.titles : typeof r.titles === "string" ? r.titles.split(",") : [])
    .map((t) => String(t).trim().replace(/[<>]/g, "").slice(0, 28))
    .filter(Boolean)
    .slice(0, 6);
  return {
    mode,
    points: num(r.points, 20000),
    season,
    heroic: num(r.heroic, 999),
    role,
    role_level: role ? num(r.role_level, 99) : null,
    likes: num(r.likes, 10_000_000),
    titles,
    as_of: typeof r.as_of === "string" ? r.as_of.slice(0, 10) : null,
  };
}

export function hasStats(s: PlayerShowStats) {
  return !!(s.mode || s.points || s.heroic || s.role || s.likes || s.titles?.length);
}
