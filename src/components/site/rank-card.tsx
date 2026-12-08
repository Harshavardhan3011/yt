import { Award, Flame, Heart, Swords } from "lucide-react";
import type { PlayerShowStats } from "@/lib/player";

/** Rank tiles for a guildmate's show-off card (public player page + dashboard profile). */
export function RankTiles({ stats, level }: { stats: PlayerShowStats; level?: number | null }) {
  const tiles = [
    level ? { k: "Level", v: `Lv. ${level}`, icon: Flame } : null,
    stats.mode
      ? { k: stats.mode === "BR" ? "Battle Royale" : "Clash Squad", v: [stats.points ? `${stats.points.toLocaleString("en-IN")} pts` : null, stats.season].filter(Boolean).join(" · ") || "Ranked", icon: Swords }
      : null,
    stats.heroic ? { k: "Heroic emblem", v: `×${stats.heroic}`, icon: Award } : null,
    stats.role ? { k: "Role badge", v: `${stats.role}${stats.role_level ? ` ${stats.role_level}` : ""}`, icon: Swords } : null,
    stats.likes ? { k: "Profile likes", v: stats.likes.toLocaleString("en-IN"), icon: Heart } : null,
  ].filter((t): t is { k: string; v: string; icon: typeof Flame } => !!t);
  if (!tiles.length && !stats.titles?.length) return null;
  return (
    <div className="grid gap-3">
      {tiles.length ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {tiles.map((t) => (
            <div key={t.k} className="rounded-2xl border border-line bg-void/40 p-4">
              <div className="flex items-center gap-1.5 text-xs text-muted">
                <t.icon className="size-3.5 text-ember" /> {t.k}
              </div>
              <div className="mt-1.5 font-display text-xl font-bold">{t.v}</div>
            </div>
          ))}
        </div>
      ) : null}
      {stats.titles?.length ? (
        <div className="flex flex-wrap gap-2">
          {stats.titles.map((t) => (
            <span key={t} className="chip chip-fire">{t}</span>
          ))}
        </div>
      ) : null}
      {stats.as_of ? <div className="text-[11px] text-dim">From their in-game profile · {stats.as_of}</div> : null}
    </div>
  );
}
