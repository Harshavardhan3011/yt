"use client";
import { useEffect, useMemo, useRef, useState } from "react";

const fmt = (n: number) => (Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(1) + "M" : Math.abs(n) >= 1e4 ? (n / 1e3).toFixed(1) + "K" : Math.round(n).toLocaleString("en-IN"));
const fmtDay = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** Single-series area chart over days, with a crosshair tooltip. */
export function AreaChart({ data, label, unit = "", height = 220 }: { data: { day: string; value: number }[]; label: string; unit?: string; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 44, r: 12, t: 12, b: 26 };
  const iw = w - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const x = (i: number) => pad.l + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join("");
  const area = data.length ? `${line}L${x(data.length - 1)},${pad.t + ih}L${x(0)},${pad.t + ih}Z` : "";
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 70))));
  const total = data.reduce((a, b) => a + b.value, 0);

  return (
    <div ref={ref} className="relative">
      <div className="mb-2 flex items-baseline justify-between">
        <div className="text-sm font-semibold">{label}</div>
        <div className="font-mono text-xs text-muted">Total {fmt(total)}{unit}</div>
      </div>
      <svg
        width={w}
        height={height}
        role="img"
        aria-label={`${label} per day`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          if (!data.length) return;
          if (data.length === 1) {
            setHover(0);
            return;
          }
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = e.clientX - r.left;
          const i = Math.round(((px - pad.l) / Math.max(1, iw)) * (data.length - 1));
          setHover(i >= 0 && i < data.length ? i : null);
        }}
      >
        <defs>
          <linearGradient id={`g-${label.replace(/\W/g, "")}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" style={{ stopColor: "var(--color-ember)" }} stopOpacity="0.28" />
            <stop offset="100%" style={{ stopColor: "var(--color-ember)" }} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="stroke-line" strokeDasharray={t ? "2 4" : undefined} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="10" className="fill-dim">{fmt(t)}</text>
          </g>
        ))}
        {data.map((d, i) => (i % labelEvery === 0 ? <text key={d.day} x={x(i)} y={height - 6} textAnchor="middle" fontSize="10" className="fill-dim">{fmtDay(d.day)}</text> : null))}
        <path d={area} fill={`url(#g-${label.replace(/\W/g, "")})`} />
        <path d={line} fill="none" className="stroke-ember" strokeWidth="2" strokeLinejoin="round" />
        {hover !== null && data[hover] ? (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="stroke-muted" strokeOpacity="0.5" />
            <circle cx={x(hover)} cy={y(data[hover].value)} r="5" className="fill-ember stroke-panel" strokeWidth="2" />
          </g>
        ) : null}
      </svg>
      {hover !== null && data[hover] ? (
        <div className="pointer-events-none absolute top-8 rounded-lg border border-line-2 bg-panel px-3 py-2 text-xs shadow-xl" style={{ left: Math.min(Math.max(0, x(hover) - 60), w - 130) }}>
          <div className="text-muted">{fmtDay(data[hover].day)}</div>
          <div className="font-mono text-sm font-bold">{data[hover].value.toLocaleString("en-IN")}{unit}</div>
        </div>
      ) : null}
    </div>
  );
}

/** Daily net change as columns above / below a zero baseline (gains vs losses). */
export function NetBars({ data, label, height = 180 }: { data: { day: string; gained: number; lost: number }[]; label: string; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 40, r: 8, t: 10, b: 22 };
  const iw = w - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const nets = data.map((d) => d.gained - d.lost);
  const top = niceMax(Math.max(1, ...nets));
  const bot = Math.min(0, ...nets) < 0 ? niceMax(-Math.min(...nets)) : 0;
  const span = top + bot;
  const zero = pad.t + (top / span) * ih;
  const bw = Math.max(2, iw / Math.max(1, data.length) - 2);
  const totalNet = nets.reduce((a, b) => a + b, 0);
  return (
    <div ref={ref} className="relative">
      <div className="mb-2 flex items-baseline justify-between">
        <div className="text-sm font-semibold">{label}</div>
        <div className="font-mono text-xs text-muted">Net {totalNet >= 0 ? "+" : ""}{fmt(totalNet)}</div>
      </div>
      <svg width={w} height={height} role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        <line x1={pad.l} x2={w - pad.r} y1={zero} y2={zero} className="stroke-line-2" />
        <text x={pad.l - 6} y={pad.t + 8} textAnchor="end" fontSize="10" className="fill-dim">+{fmt(top)}</text>
        {bot ? <text x={pad.l - 6} y={pad.t + ih} textAnchor="end" fontSize="10" className="fill-dim">-{fmt(bot)}</text> : null}
        {nets.map((n, i) => {
          const h = (Math.abs(n) / span) * ih;
          const bx = pad.l + i * (iw / data.length) + 1;
          return (
            <g key={data[i].day} onMouseEnter={() => setHover(i)}>
              <rect x={bx - 1} y={pad.t} width={iw / data.length} height={ih} fill="transparent" />
              <rect x={bx} y={n >= 0 ? zero - h : zero} width={bw} height={Math.max(1, h)} rx={Math.min(3, bw / 2)} className={n >= 0 ? "fill-ember" : "fill-muted"} opacity={hover === null || hover === i ? 1 : 0.45} />
            </g>
          );
        })}
      </svg>
      {hover !== null && data[hover] ? (
        <div className="pointer-events-none absolute top-8 rounded-lg border border-line-2 bg-panel px-3 py-2 text-xs shadow-xl" style={{ left: Math.min(Math.max(0, pad.l + hover * (iw / data.length) - 60), w - 140) }}>
          <div className="text-muted">{fmtDay(data[hover].day)}</div>
          <div>Gained <b className="font-mono">{data[hover].gained}</b> · Lost <b className="font-mono">{data[hover].lost}</b></div>
        </div>
      ) : null}
    </div>
  );
}

/** Ranked horizontal bars (one hue — magnitude only). */
export function BarList({ items, unit = "", max: forcedMax }: { items: { label: string; value: number; sub?: string }[]; unit?: string; max?: number }) {
  const max = useMemo(() => forcedMax ?? Math.max(1, ...items.map((i) => i.value)), [items, forcedMax]);
  return (
    <ul className="space-y-2.5">
      {items.map((i, idx) => (
        <li key={`${i.label}-${idx}`} className="group" title={`${i.label}: ${i.value.toLocaleString("en-IN")}${unit}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{i.label}</span>
            <span className="shrink-0 font-mono text-xs text-muted">{fmt(i.value)}{unit}{i.sub ? ` · ${i.sub}` : ""}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-line/70">
            <div className="h-full rounded-full bg-ember transition-[width] duration-700 group-hover:bg-ember-2" style={{ width: `${Math.max(1.5, (i.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
