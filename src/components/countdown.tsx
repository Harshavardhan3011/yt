"use client";
import { useEffect, useState } from "react";

export function Countdown({ to, className, big }: { to: string | Date; className?: string; big?: boolean }) {
  const target = new Date(to).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const diff = Math.max(0, target - (now ?? target));
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  const parts = [
    ["Days", d],
    ["Hrs", h],
    ["Min", m],
    ["Sec", s],
  ] as const;
  if (now !== null && diff === 0) return <div className={className}><span className="chip chip-live">Starting now</span></div>;
  return (
    <div className={className} aria-live="polite">
      <div className="flex gap-2 sm:gap-3">
        {parts.map(([l, v]) => (
          <div key={l} className={`hud-sm grid min-w-[64px] place-items-center border border-line-2 bg-void/60 ${big ? "px-4 py-3 sm:min-w-[84px]" : "px-2.5 py-2"}`}>
            <span className={`font-display font-bold tabular-nums ${big ? "text-3xl sm:text-5xl" : "text-2xl"}`}>{now === null ? "--" : String(v).padStart(2, "0")}</span>
            <span className="font-mono text-[10px] text-muted">{l}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LiveTimer({ since }: { since: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (now === null) return <span>--:--</span>;
  const diff = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  return <span className="tabular-nums">{`${h ? h + ":" : ""}${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`}</span>;
}
