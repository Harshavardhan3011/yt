import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ScrollRow } from "@/components/scroll-row";

export function DashHeader({ title, eyebrow, children, desc }: { title: string; eyebrow?: string; desc?: string; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1 className="h-display mt-2 text-[clamp(2rem,4.2vw,2.9rem)]">{title}</h1>
        {desc ? <p className="mt-2 max-w-2xl text-[15px] text-muted">{desc}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

export function Panel({ title, children, className, actions, desc }: { title?: string; children: ReactNode; className?: string; actions?: ReactNode; desc?: string }) {
  return (
    <section className={cn("card p-5 sm:p-6", className)}>
      {title || actions ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            {title ? <h2 className="font-display text-lg font-semibold tracking-tight">{title}</h2> : null}
            {desc ? <p className="text-xs text-muted">{desc}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "bad" | "warn" | "fire" }) {
  return (
    <div className="card p-4 sm:p-5">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className={cn("mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl", tone === "ok" && "text-ok", tone === "bad" && "text-bad", tone === "warn" && "text-warn", tone === "fire" && "text-ember-2")}>{value}</div>
      {sub ? <div className="mt-0.5 text-xs text-muted">{sub}</div> : null}
    </div>
  );
}

const TONES: Record<string, string> = {
  published: "chip-ok", approved: "chip-ok", accepted: "chip-ok", active: "chip-ok", sent: "chip-ok", open: "chip-ok", resolved: "chip-ok", winner: "chip-ok", responded: "chip-ok",
  pending: "chip-warn", submitted: "chip-warn", scheduled: "chip-warn", trial: "chip-fire", info_requested: "chip-warn", sending: "chip-warn", new: "chip-fire", in_progress: "chip-warn", claimed: "chip-warn",
  rejected: "chip-bad", removed: "chip-bad", suspended: "chip-bad", failed: "chip-bad", cancelled: "chip-bad", deactivated: "chip-bad",
};
export function StatusChip({ status }: { status: string }) {
  return <span className={cn("chip", TONES[status])}>{status.replace(/_/g, " ")}</span>;
}

export function Tabs({ items, active }: { items: { href: string; label: string; key: string; count?: number }[]; active: string }) {
  return (
    <ScrollRow outerClassName="mb-6 w-fit rounded-full border border-line bg-panel p-1" className="flex gap-1 rounded-full">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cn("whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition", t.key === active ? "bg-text text-void" : "text-muted hover:bg-panel-2 hover:text-text")}
        >
          {t.label}
          {t.count ? <span className={cn("ml-1.5 rounded-full px-1.5 text-xs", t.key === active ? "bg-void/15" : "bg-ember/15 text-ember-2")}>{t.count}</span> : null}
        </Link>
      ))}
    </ScrollRow>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-line-2 px-5 py-10 text-center text-sm text-muted">{children}</div>;
}

export function Avatar({ src, name, size = 36 }: { src?: string | null; name: string; size?: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-full bg-ember font-display font-bold text-[var(--pg-on-ember)]" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function DashBreadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  if (!items.length) return null;
  return (
    <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-muted">
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`} className="inline-flex items-center gap-1.5">
          {i > 0 ? <span className="text-dim">/</span> : null}
          {item.href ? (
            <Link href={item.href} className="hover:text-text transition">
              {item.label}
            </Link>
          ) : (
            <span className="font-medium text-text">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function TableWrap({ children }: { children: ReactNode }) {
  return <div className="-mx-5 overflow-x-auto sm:-mx-6">{<div className="min-w-full px-5 sm:px-6">{children}</div>}</div>;
}
