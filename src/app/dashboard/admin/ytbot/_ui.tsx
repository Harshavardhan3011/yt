import type { ReactNode } from "react";
import { Tabs } from "@/components/dash/ui";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "overview", label: "Overview", href: "/dashboard/admin/ytbot" },
  { key: "ai", label: "AI & knowledge", href: "/dashboard/admin/ytbot/ai" },
  { key: "commands", label: "Commands", href: "/dashboard/admin/ytbot/commands" },
  { key: "timers", label: "Timers & events", href: "/dashboard/admin/ytbot/timers" },
  { key: "games", label: "Games", href: "/dashboard/admin/ytbot/games" },
  { key: "coins", label: "Currency", href: "/dashboard/admin/ytbot/coins" },
  { key: "moderation", label: "Moderation", href: "/dashboard/admin/ytbot/moderation" },
  { key: "sender", label: "Message sender", href: "/dashboard/admin/ytbot/sender" },
  { key: "analytics", label: "Analytics", href: "/dashboard/admin/ytbot/analytics" },
  { key: "usage", label: "AI usage", href: "/dashboard/admin/ytbot/usage" },
  { key: "settings", label: "Settings & security", href: "/dashboard/admin/ytbot/settings" },
];

export const ANY_YTBOT = ["ytbot.view", "ytbot.manage", "ytbot.send", "ytbot.moderate", "ytbot.coins", "ytbot.security"];

export function YtTabs({ active, counts = {} }: { active: string; counts?: Record<string, number> }) {
  return <Tabs active={active} items={TABS.map((t) => ({ ...t, count: counts[t.key] }))} />;
}

/** Read-only notice for users who can see a page but not change it. */
export function ReadOnly({ show, children = "You can view this page but not change it." }: { show: boolean; children?: ReactNode }) {
  if (!show) return null;
  return <p className="rounded-xl border border-line-2 bg-void/40 px-4 py-2.5 text-sm text-muted">{children}</p>;
}

/** A plain checkbox row (server-rendered, posts "on" when ticked). */
export function Check({ name, label, defaultChecked, hint, disabled }: { name: string; label: string; defaultChecked?: boolean; hint?: string; disabled?: boolean }) {
  return (
    <label className={cn("flex items-start gap-2.5 text-sm", disabled && "opacity-60")}>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} disabled={disabled} className="check mt-0.5" />
      <span>
        {label}
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

export function NumberField({ name, label, value, min, max, step, hint }: { name: string; label: string; value: number; min: number; max: number; step?: number; hint?: string }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input name={name} type="number" defaultValue={value} min={min} max={max} step={step ?? 1} className="input" required />
      {hint ? <span className="text-xs text-dim">{hint}</span> : null}
    </label>
  );
}

export const fmtIst = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
