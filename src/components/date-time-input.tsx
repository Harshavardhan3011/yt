"use client";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Branded replacement for <input type="datetime-local"> / <input type="date">.
 * Submits exactly what the native input would ("YYYY-MM-DDTHH:mm" or "YYYY-MM-DD") under `name`,
 * so server actions don't change. "Today" / "Now" are IST, like every date field on the site.
 */
type Mode = "datetime" | "date";
type Parts = { y: number; m: number; d: number; h: number; min: number }; // m is 0-11

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const pad = (n: number) => String(n).padStart(2, "0");
const key = (p: { y: number; m: number; d: number }) => p.y * 10000 + p.m * 100 + p.d;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

function parse(v: string | null | undefined): Parts | null {
  const r = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v ?? "");
  if (!r) return null;
  return { y: +r[1], m: +r[2] - 1, d: +r[3], h: r[4] ? +r[4] : 0, min: r[5] ? +r[5] : 0 };
}
function serialize(p: Parts, mode: Mode) {
  const date = `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`;
  return mode === "date" ? date : `${date}T${pad(p.h)}:${pad(p.min)}`;
}
function istNow(): Parts {
  const t = new Date(Date.now() + 5.5 * 3600_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), h: t.getUTCHours(), min: t.getUTCMinutes() };
}
function shift(p: Parts, days: number): Parts {
  const t = new Date(Date.UTC(p.y, p.m, p.d + days));
  return { ...p, y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
}
function addMonths(p: Parts, n: number): Parts {
  const t = new Date(Date.UTC(p.y, p.m + n, 1));
  return { ...p, y: t.getUTCFullYear(), m: t.getUTCMonth(), d: Math.min(p.d, daysIn(t.getUTCFullYear(), t.getUTCMonth())) };
}
function label(p: Parts, mode: Mode) {
  const date = `${pad(p.d)} ${MONTHS[p.m].slice(0, 3)} ${p.y}`;
  if (mode === "date") return date;
  return `${date} · ${pad(p.h % 12 || 12)}:${pad(p.min)} ${p.h < 12 ? "AM" : "PM"}`;
}

export function DateTimeInput({
  name,
  defaultValue,
  mode = "datetime",
  min,
  max,
  required,
  placeholder,
  className,
  size,
  title,
  minuteStep = 1,
}: {
  name: string;
  defaultValue?: string | null;
  mode?: Mode;
  /** same format as the value; only the date part limits the calendar */
  min?: string;
  max?: string;
  required?: boolean;
  placeholder?: string;
  className?: string;
  size?: "sm";
  title?: string;
  minuteStep?: number;
}) {
  const [value, setValue] = useState<Parts | null>(() => parse(defaultValue));
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<Parts>(() => parse(defaultValue) ?? istNow());
  const [focus, setFocus] = useState<Parts>(() => parse(defaultValue) ?? istNow());
  const [monthPicker, setMonthPicker] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const hiddenRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const keyboardNav = useRef(false);
  const lo = parse(min);
  const hi = parse(max);
  const outOfRange = (p: Parts) => (lo ? key(p) < key(lo) : false) || (hi ? key(p) > key(hi) : false);

  // form.reset() (ActionForm resetOnSuccess) puts the field back to its default
  useEffect(() => {
    const form = hiddenRef.current?.form;
    if (!form) return;
    const onReset = () => setValue(parse(defaultValue));
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [defaultValue]);

  function openPicker() {
    const start = value ?? istNow();
    setView(start);
    setFocus(start);
    setMonthPicker(false);
    setOpen(true);
  }
  function close(refocus = true) {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }

  // place the popover under (or above) the trigger, inside the viewport
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const t = triggerRef.current?.getBoundingClientRect();
      const p = popRef.current;
      if (!t || !p) return;
      const w = p.offsetWidth;
      const h = p.offsetHeight;
      const below = window.innerHeight - t.bottom;
      const top = below >= h + 12 || below >= t.top ? t.bottom + 6 : t.top - h - 6;
      const left = Math.min(Math.max(8, t.left), window.innerWidth - w - 8);
      setPos({ top: Math.max(8, top), left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, monthPicker]);

  // outside click / Escape closes
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const n = e.target as Node;
      if (popRef.current?.contains(n) || wrapRef.current?.contains(n)) return;
      close(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  // keep keyboard focus on the focused day; centre selected time options
  useEffect(() => {
    if (!open || monthPicker) return;
    const day = gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${key(focus)}"]`);
    if (day && (keyboardNav.current || !popRef.current?.contains(document.activeElement))) day.focus({ preventScroll: true });
    keyboardNav.current = false;
  }, [open, focus, monthPicker]);
  useEffect(() => {
    if (!open) return;
    popRef.current?.querySelectorAll<HTMLElement>("[data-col]").forEach((col) => {
      const sel = col.querySelector<HTMLElement>("[aria-selected='true']");
      if (sel) col.scrollTop = sel.offsetTop - (col.clientHeight - sel.offsetHeight) / 2;
    });
  }, [open]);

  function pickDay(p: Parts) {
    if (outOfRange(p)) return;
    const base = value ?? (() => {
      // first pick: start from the current IST time, rounded up to the minute step
      const n = istNow();
      const m = Math.ceil(n.min / minuteStep) * minuteStep;
      return { ...n, h: m >= 60 ? (n.h + 1) % 24 : n.h, min: m >= 60 ? 0 : m };
    })();
    const next = { ...base, y: p.y, m: p.m, d: p.d };
    setValue(next);
    setFocus(next);
    if (p.m !== view.m || p.y !== view.y) setView(next);
    if (mode === "date") close();
  }
  function setTime(h: number, mi: number) {
    const base = value ?? { ...istNow() };
    setValue({ ...base, h, min: mi });
  }

  function onGridKey(e: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, () => Parts> = {
      ArrowLeft: () => shift(focus, -1),
      ArrowRight: () => shift(focus, 1),
      ArrowUp: () => shift(focus, -7),
      ArrowDown: () => shift(focus, 7),
      PageUp: () => addMonths(focus, -1),
      PageDown: () => addMonths(focus, 1),
      Home: () => shift(focus, -new Date(Date.UTC(focus.y, focus.m, focus.d)).getUTCDay()),
      End: () => shift(focus, 6 - new Date(Date.UTC(focus.y, focus.m, focus.d)).getUTCDay()),
    };
    const fn = moves[e.key];
    if (!fn) return;
    e.preventDefault();
    const next = fn();
    keyboardNav.current = true;
    setFocus(next);
    if (next.m !== view.m || next.y !== view.y) setView(next);
  }

  // 6-week grid starting on Sunday
  const firstDow = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay();
  const cells = Array.from({ length: 42 }, (_, i) => shift({ ...view, d: 1 }, i - firstDow));
  const today = istNow();
  const h12 = value ? value.h % 12 || 12 : null;
  const pm = value ? value.h >= 12 : null;
  const to24 = (h: number, isPm: boolean) => (h % 12) + (isPm ? 12 : 0);
  const minutes = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => i * minuteStep);

  const text = value ? label(value, mode) : placeholder ?? (mode === "date" ? "Pick a date" : "Pick date & time");

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <input ref={hiddenRef} type="hidden" name={name} value={value ? serialize(value, mode) : ""} />
      {required ? (
        // lets the browser's "please fill in this field" work for a required picker
        <input
          tabIndex={-1}
          aria-hidden
          required
          value={value ? "x" : ""}
          onChange={() => {}}
          onInvalid={() => triggerRef.current?.focus()}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0"
        />
      ) : null}
      <button
        ref={triggerRef}
        type="button"
        title={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openPicker())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            openPicker();
          }
        }}
        className={cn(
          "input flex items-center gap-2.5 text-left",
          size === "sm" && "min-h-9 py-1 text-sm",
          value && !required ? "pr-9" : null,
          open && "border-ember shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-ember)_20%,transparent)]",
        )}
      >
        <CalendarDays className={cn("shrink-0 text-ember", size === "sm" ? "size-3.5" : "size-4")} aria-hidden />
        <span className={cn("min-w-0 flex-1 truncate tabular-nums", !value && "text-dim")}>{text}</span>
      </button>
      {value && !required ? (
        <button
          type="button"
          aria-label="Clear date"
          onClick={() => {
            setValue(null);
            triggerRef.current?.focus();
          }}
          className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-dim transition hover:bg-panel-2 hover:text-text"
        >
          <X className="size-3.5" />
        </button>
      ) : null}

      {open
        ? createPortal(
            <div
              ref={popRef}
              role="dialog"
              aria-label={mode === "date" ? "Choose date" : "Choose date and time"}
              style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
              className="fixed z-[200] w-max max-w-[calc(100vw-16px)] rounded-2xl border border-line-2 bg-panel p-3 text-text shadow-[var(--pg-shadow)]"
            >
              <div className="flex gap-3 max-sm:flex-col">
                <div className="w-[266px] max-sm:w-full">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setMonthPicker((v) => !v)}
                      className="rounded-lg px-2 py-1 font-display text-[0.95rem] font-semibold tracking-tight transition hover:bg-panel-2"
                      aria-label="Choose month and year"
                    >
                      {monthPicker ? view.y : `${MONTHS[view.m]} ${view.y}`}
                    </button>
                    <div className="flex gap-1">
                      <IconBtn label={monthPicker ? "Previous year" : "Previous month"} onClick={() => setView((v) => (monthPicker ? { ...v, y: v.y - 1 } : addMonths(v, -1)))}>
                        <ChevronLeft className="size-4" />
                      </IconBtn>
                      <IconBtn label={monthPicker ? "Next year" : "Next month"} onClick={() => setView((v) => (monthPicker ? { ...v, y: v.y + 1 } : addMonths(v, 1)))}>
                        <ChevronRight className="size-4" />
                      </IconBtn>
                    </div>
                  </div>

                  {monthPicker ? (
                    <div className="grid grid-cols-3 gap-1.5 py-1">
                      {MONTHS.map((mName, i) => {
                        const on = view.m === i;
                        return (
                          <button
                            key={mName}
                            type="button"
                            onClick={() => {
                              setView((v) => ({ ...v, m: i, d: 1 }));
                              setFocus((f) => ({ ...f, y: view.y, m: i, d: Math.min(f.d, daysIn(view.y, i)) }));
                              setMonthPicker(false);
                            }}
                            className={cn(
                              "h-11 rounded-xl text-sm font-medium transition",
                              on ? "bg-ember font-semibold text-[var(--pg-on-ember)]" : "hover:bg-panel-2",
                            )}
                          >
                            {mName.slice(0, 3)}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-7 pb-1 text-center text-[0.7rem] font-semibold uppercase tracking-wide text-dim">
                        {DOW.map((d) => (
                          <span key={d} className="py-1">{d}</span>
                        ))}
                      </div>
                      <div ref={gridRef} role="grid" onKeyDown={onGridKey} className="grid grid-cols-7 gap-0.5">
                        {cells.map((c) => {
                          const k = key(c);
                          const inMonth = c.m === view.m;
                          const selected = value ? key(value) === k : false;
                          const isToday = key(today) === k;
                          const disabled = outOfRange(c);
                          return (
                            <button
                              key={k}
                              type="button"
                              data-day={k}
                              tabIndex={key(focus) === k ? 0 : -1}
                              disabled={disabled}
                              aria-selected={selected}
                              aria-current={isToday ? "date" : undefined}
                              aria-label={`${c.d} ${MONTHS[c.m]} ${c.y}`}
                              onClick={() => pickDay(c)}
                              className={cn(
                                "relative grid h-9 place-items-center rounded-[10px] text-sm tabular-nums transition",
                                "focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ember",
                                selected
                                  ? "bg-ember font-semibold text-[var(--pg-on-ember)]"
                                  : disabled
                                    ? "cursor-not-allowed text-dim/40"
                                    : cn("hover:bg-panel-2", inMonth ? "text-text" : "text-dim"),
                                isToday && !selected && "font-semibold text-ember-2 ring-1 ring-inset ring-ember/50",
                              )}
                            >
                              {c.d}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                {mode === "datetime" ? (
                  <div className="flex gap-1 border-line max-sm:justify-center max-sm:gap-3 max-sm:border-t max-sm:pt-3 sm:border-l sm:pl-3">
                    <TimeCol label="Hour" short="Hr">
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
                        <TimeOpt key={h} on={h12 === h} onClick={() => setTime(to24(h, pm ?? false), value?.min ?? 0)}>
                          {pad(h)}
                        </TimeOpt>
                      ))}
                    </TimeCol>
                    <TimeCol label="Minute" short="Min">
                      {minutes.map((mi) => (
                        <TimeOpt key={mi} on={value?.min === mi} onClick={() => setTime(value?.h ?? 12, mi)}>
                          {pad(mi)}
                        </TimeOpt>
                      ))}
                    </TimeCol>
                    <div className="flex w-14 flex-col gap-1" role="listbox" aria-label="AM or PM">
                      <span className="pb-1 text-center text-[0.7rem] font-semibold uppercase tracking-wide text-dim" aria-hidden>&nbsp;</span>
                      {(["AM", "PM"] as const).map((ap) => (
                        <TimeOpt key={ap} on={pm === (ap === "PM")} onClick={() => setTime(to24(h12 ?? 12, ap === "PM"), value?.min ?? 0)}>
                          {ap}
                        </TimeOpt>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                <div className="flex gap-1">
                  {!required ? (
                    <button type="button" onClick={() => setValue(null)} className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-muted transition hover:bg-panel-2 hover:text-text">
                      Clear
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      const n = istNow();
                      if (outOfRange(n)) return;
                      setValue(mode === "date" ? { ...n, h: 0, min: 0 } : n);
                      setView(n);
                      setFocus(n);
                      if (mode === "date") close();
                    }}
                    className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-ember-2 transition hover:bg-ember/10"
                  >
                    {mode === "date" ? "Today" : "Now"}
                  </button>
                </div>
                <button type="button" onClick={() => close()} className="btn btn-fire btn-sm min-h-8 px-4">
                  Done
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="grid size-8 place-items-center rounded-lg text-muted transition hover:bg-panel-2 hover:text-text">
      {children}
    </button>
  );
}

function TimeCol({ label, short, children }: { label: string; short: string; children: React.ReactNode }) {
  return (
    <div className="flex w-14 flex-col">
      <span className="pb-1 text-center text-[0.7rem] font-semibold uppercase tracking-wide text-dim">{short}</span>
      <div data-col role="listbox" aria-label={label} className="thin-scroll flex h-[262px] flex-col gap-1 overflow-y-auto overscroll-contain pr-1 max-sm:h-36">
        {children}
      </div>
    </div>
  );
}

function TimeOpt({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={on}
      onClick={onClick}
      className={cn(
        "h-8 shrink-0 rounded-lg text-sm tabular-nums transition",
        on ? "bg-ember font-semibold text-[var(--pg-on-ember)]" : "text-muted hover:bg-panel-2 hover:text-text",
      )}
    >
      {children}
    </button>
  );
}
