"use client";
import { useActionState, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Award,
  Crown,
  Eye,
  Flame,
  Gem,
  Heart,
  Plus,
  Save,
  Shield,
  Sparkles,
  Star,
  Swords,
  Trash2,
  Trophy,
  Zap,
} from "lucide-react";
import { saveBatchFanLevels } from "@/app/actions/fan-levels";
import { cn, compact } from "@/lib/utils";

export type EditableLevel = {
  id: string;
  name: string;
  min_xp: number;
  color: string;
  icon: string;
  icon_url: string | null;
  rank_badge: string;
  description: string;
  sort_order: number;
  enabled: boolean;
};

const ICON_MAP: Record<string, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
  sparkles: Sparkles,
  flame: Flame,
  zap: Zap,
  gem: Gem,
  crown: Crown,
  trophy: Trophy,
  star: Star,
  shield: Shield,
  heart: Heart,
  award: Award,
  swords: Swords,
};

const ICON_OPTIONS = Object.keys(ICON_MAP);

export function LevelGlyph({
  icon,
  iconUrl,
  color,
  className = "size-5",
}: {
  icon: string;
  iconUrl?: string | null;
  color: string;
  className?: string;
}) {
  if (iconUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={iconUrl} alt="" className={cn("rounded object-contain", className)} />;
  }
  const Icon = ICON_MAP[icon] ?? Star;
  return <Icon className={className} style={{ color }} />;
}

export function FanLevelBuilder({
  initialLevels,
  fanDistributionXps,
}: {
  initialLevels: EditableLevel[];
  fanDistributionXps: number[];
}) {
  const [levels, setLevels] = useState<EditableLevel[]>(() =>
    [...initialLevels].sort((a, b) => a.sort_order - b.sort_order || a.min_xp - b.min_xp),
  );
  const [previewMode, setPreviewMode] = useState(false);
  const [sampleXp, setSampleXp] = useState(750);
  const [state, action, pending] = useActionState(saveBatchFanLevels, null);

  const validationErrors = useMemo(() => {
    const errs: string[] = [];
    const enabled = levels.filter((l) => l.enabled);
    if (!enabled.length) errs.push("At least one fan level must remain enabled.");
    if (enabled.length && !enabled.some((l) => l.min_xp === 0)) {
      errs.push("One enabled level must start at 0 XP.");
    }
    const seenXp = new Map<number, string>();
    const seenNames = new Set<string>();
    for (const l of levels) {
      if (l.name.trim().length < 2) errs.push(`Level name “${l.name || "Untitled"}” must be at least 2 characters.`);
      const nm = l.name.trim().toLowerCase();
      if (nm && seenNames.has(nm)) errs.push(`Duplicate level name “${l.name}”.`);
      seenNames.add(nm);
      if (l.min_xp < 0) errs.push(`“${l.name}” cannot have a negative XP threshold.`);
      if (l.enabled) {
        const dup = seenXp.get(l.min_xp);
        if (dup) errs.push(`Overlapping XP range: “${dup}” and “${l.name}” both start at ${l.min_xp} XP.`);
        else seenXp.set(l.min_xp, l.name);
      }
    }
    return errs;
  }, [levels]);

  const sortedActive = useMemo(
    () => levels.filter((l) => l.enabled).sort((a, b) => a.min_xp - b.min_xp),
    [levels],
  );

  const simulated = useMemo(() => {
    let cur = sortedActive[0] ?? null;
    let next: EditableLevel | null = null;
    for (let i = 0; i < sortedActive.length; i++) {
      if (sampleXp >= sortedActive[i].min_xp) {
        cur = sortedActive[i];
        next = sortedActive[i + 1] ?? null;
      }
    }
    const progress =
      cur && next ? Math.max(0, Math.min(1, (sampleXp - cur.min_xp) / Math.max(1, next.min_xp - cur.min_xp))) : 1;
    return { cur, next, progress };
  }, [sortedActive, sampleXp]);

  const tierPreviewCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const x of fanDistributionXps) {
      let matched = sortedActive[0];
      for (const l of sortedActive) if (x >= l.min_xp) matched = l;
      if (matched) counts.set(matched.id, (counts.get(matched.id) ?? 0) + 1);
    }
    return counts;
  }, [sortedActive, fanDistributionXps]);

  function update(id: string, patch: Partial<EditableLevel>) {
    setLevels((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function move(idx: number, dir: -1 | 1) {
    const swap = idx + dir;
    if (swap < 0 || swap >= levels.length) return;
    setLevels((prev) => {
      const copy = [...prev];
      const [picked] = copy.splice(idx, 1);
      copy.splice(swap, 0, picked);
      return copy.map((l, i) => ({ ...l, sort_order: i }));
    });
  }

  function addLevel() {
    const maxXp = levels.reduce((m, l) => Math.max(m, l.min_xp), 0);
    setLevels((prev) => [
      ...prev,
      {
        id: `temp-${Date.now()}`,
        name: `Tier ${prev.length + 1}`,
        min_xp: maxXp + 1000,
        color: "#a855f7",
        icon: "star",
        icon_url: null,
        rank_badge: "Community Tier",
        description: "Custom fan progression tier",
        sort_order: prev.length,
        enabled: true,
      },
    ]);
  }

  function remove(id: string) {
    setLevels((prev) => prev.filter((l) => l.id !== id));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={addLevel} className="btn btn-ghost btn-sm">
            <Plus className="size-4" /> Add level tier
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode((p) => !p)}
            className={cn("btn btn-sm", previewMode ? "btn-fire" : "btn-ghost")}
          >
            <Eye className="size-4" /> {previewMode ? "Back to editor" : "Preview before publish"}
          </button>
        </div>

        <form action={action} className="flex items-center gap-3">
          <input type="hidden" name="payload" value={JSON.stringify(levels)} />
          <button type="submit" disabled={pending || validationErrors.length > 0} className="btn btn-fire btn-sm">
            <Save className="size-4" /> {pending ? "Publishing…" : "Publish Level Changes"}
          </button>
        </form>
      </div>

      {validationErrors.length > 0 ? (
        <div className="rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">
          <div className="font-semibold">Fix configuration before publishing:</div>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {validationErrors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {state?.error ? (
        <div className="rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{state.error}</div>
      ) : null}
      {state?.ok && state.message ? (
        <div className="rounded-xl border border-ok/40 bg-ok/10 px-4 py-3 text-sm text-ok">{state.message}</div>
      ) : null}

      {previewMode ? (
        <div className="space-y-5 rounded-2xl border border-ember/30 bg-panel-2/40 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="eyebrow">Live preview</div>
              <h3 className="font-display text-xl font-bold">Fan progression & level impact simulator</h3>
              <p className="text-xs text-muted">
                Earned XP across {fanDistributionXps.length} eligible fans stays intact; only their tier mapping updates.
              </p>
            </div>
            <label className="flex items-center gap-3 text-xs">
              <span className="text-muted">Test XP:</span>
              <input
                type="number"
                min={0}
                value={sampleXp}
                onChange={(e) => setSampleXp(Math.max(0, Number(e.target.value) || 0))}
                className="input min-h-9 w-28 py-1 font-mono text-sm"
              />
            </label>
          </div>

          {simulated.cur ? (
            <div className="rounded-xl border border-line-2 bg-void/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="grid size-12 place-items-center rounded-xl border border-line"
                    style={{ background: `${simulated.cur.color}20`, borderColor: `${simulated.cur.color}55` }}
                  >
                    <LevelGlyph icon={simulated.cur.icon} iconUrl={simulated.cur.icon_url} color={simulated.cur.color} className="size-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-lg font-bold" style={{ color: simulated.cur.color }}>
                        {simulated.cur.name}
                      </span>
                      {simulated.cur.rank_badge ? (
                        <span className="chip text-[0.65rem]" style={{ borderColor: `${simulated.cur.color}55`, color: simulated.cur.color }}>
                          {simulated.cur.rank_badge}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-xs text-muted">{simulated.cur.description || "Custom level tier"}</div>
                  </div>
                </div>
                <div className="text-right font-mono text-xs text-muted">
                  {compact(sampleXp)} XP
                  {simulated.next ? ` · ${compact(Math.max(0, simulated.next.min_xp - sampleXp))} to ${simulated.next.name}` : " · Max tier"}
                </div>
              </div>
              <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-line">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${Math.round(simulated.progress * 100)}%`, background: simulated.cur.color }}
                />
              </div>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sortedActive.map((l, idx) => {
              const next = sortedActive[idx + 1];
              const count = tierPreviewCounts.get(l.id) ?? 0;
              return (
                <div key={l.id} className="rounded-xl border border-line bg-panel/70 p-4">
                  <div className="flex items-center gap-3">
                    <div
                      className="grid size-10 place-items-center rounded-xl"
                      style={{ background: `${l.color}22` }}
                    >
                      <LevelGlyph icon={l.icon} iconUrl={l.icon_url} color={l.color} className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold" style={{ color: l.color }}>{l.name}</div>
                      <div className="text-xs text-muted">
                        {compact(l.min_xp)} {next ? `– ${compact(next.min_xp - 1)}` : "+"} XP
                      </div>
                    </div>
                    <span className="chip font-mono">{count} fans</span>
                  </div>
                  {l.rank_badge ? <div className="mt-2 text-xs font-medium text-ember-2">{l.rank_badge}</div> : null}
                  {l.description ? <p className="mt-1 text-xs text-muted">{l.description}</p> : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {levels.map((l, idx) => {
            const fansInTier = tierPreviewCounts.get(l.id) ?? 0;
            return (
              <div
                key={l.id}
                className={cn(
                  "rounded-2xl border p-4 transition",
                  l.enabled ? "border-line bg-void/40" : "border-line/50 bg-void/20 opacity-65",
                )}
              >
                <div className="grid gap-3 lg:grid-cols-[44px_1.1fr_120px_1fr_1fr_92px_130px] lg:items-center">
                  <div
                    className="grid size-11 place-items-center rounded-xl border border-line"
                    style={{ background: `${l.color}22`, borderColor: `${l.color}55` }}
                  >
                    <LevelGlyph icon={l.icon} iconUrl={l.icon_url} color={l.color} className="size-5" />
                  </div>

                  <div>
                    <label className="text-[11px] text-dim">Level name</label>
                    <input
                      value={l.name}
                      onChange={(e) => update(l.id, { name: e.target.value })}
                      className="input min-h-9 py-1 text-sm"
                      maxLength={40}
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-dim">Min XP</label>
                    <input
                      type="number"
                      min={0}
                      value={l.min_xp}
                      onChange={(e) => update(l.id, { min_xp: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                      className="input min-h-9 py-1 font-mono text-sm"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-dim">Rank badge title</label>
                    <input
                      value={l.rank_badge}
                      onChange={(e) => update(l.id, { rank_badge: e.target.value })}
                      placeholder="e.g. Gold Regular"
                      className="input min-h-9 py-1 text-sm"
                      maxLength={40}
                    />
                  </div>

                  <div className="grid grid-cols-[1fr_48px] gap-2">
                    <div>
                      <label className="text-[11px] text-dim">Icon</label>
                      <select
                        value={l.icon}
                        onChange={(e) => update(l.id, { icon: e.target.value })}
                        className="select min-h-9 py-1 text-sm"
                      >
                        {ICON_OPTIONS.map((i) => (
                          <option key={i} value={i}>{i}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] text-dim">Color</label>
                      <input
                        type="color"
                        value={l.color}
                        onChange={(e) => update(l.id, { color: e.target.value })}
                        className="input h-9 min-h-9 p-1"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-4">
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={l.enabled}
                        onChange={(e) => update(l.id, { enabled: e.target.checked })}
                        className="check"
                      />
                      Active
                    </label>
                  </div>

                  <div className="flex items-center justify-end gap-1 pt-4">
                    <span className="mr-1 font-mono text-xs text-muted">{fansInTier}</span>
                    <button
                      type="button"
                      onClick={() => move(idx, -1)}
                      disabled={idx === 0}
                      className="grid size-8 place-items-center rounded-lg border border-line text-muted hover:text-text disabled:opacity-30"
                      title="Move up"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(idx, 1)}
                      disabled={idx === levels.length - 1}
                      className="grid size-8 place-items-center rounded-lg border border-line text-muted hover:text-text disabled:opacity-30"
                      title="Move down"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(l.id)}
                      className="grid size-8 place-items-center rounded-lg border border-line text-bad hover:bg-bad/10"
                      title="Delete level"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 grid gap-3 sm:grid-cols-[1fr_240px]">
                  <input
                    value={l.description}
                    onChange={(e) => update(l.id, { description: e.target.value })}
                    placeholder="Level description shown to fans"
                    className="input min-h-9 py-1 text-xs"
                    maxLength={200}
                  />
                  <input
                    value={l.icon_url ?? ""}
                    onChange={(e) => update(l.id, { icon_url: e.target.value.trim() || null })}
                    placeholder="Optional custom icon image URL"
                    className="input min-h-9 py-1 text-xs"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
