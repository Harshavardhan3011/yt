"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Horizontal strip (tabs, filter chips) that is easy to move on every device:
 * - arrow buttons appear on the side that has more items, with a soft fade
 * - mouse wheel scrolls it sideways (only while it can still move, so the page keeps scrolling)
 * - click-and-drag with a mouse; touch swipes natively
 * - the active item ([aria-current] or [data-active]) is centred on load, so it's never cut off
 */
export function ScrollRow({ children, className, outerClassName }: { children: ReactNode; className?: string; outerClassName?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      setEdge({ left: el.scrollLeft > 2, right: el.scrollLeft < max - 2 });
    };
    // centre the active item without moving the page
    const active = el.querySelector<HTMLElement>('[aria-current="page"], [aria-current="true"], [data-active="true"]');
    if (active && el.scrollWidth > el.clientWidth) {
      const left = active.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
      el.scrollTo({ left: left - (el.clientWidth - active.offsetWidth) / 2, behavior: "instant" });
    }
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);

    // vertical wheel → sideways, but hand the wheel back to the page at either end
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || el.scrollWidth <= el.clientWidth) return;
      const max = el.scrollWidth - el.clientWidth;
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1)) return;
      e.preventDefault();
      e.stopPropagation(); // keep smooth-scroll (Lenis) from also moving the page
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", wheel, { passive: false });

    // mouse drag (touch/pen already swipe natively)
    let drag: { x: number; left: number; moved: boolean } | null = null;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || el.scrollWidth <= el.clientWidth) return;
      drag = { x: e.clientX, left: el.scrollLeft, moved: false };
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 5) return;
      if (!drag.moved) {
        drag.moved = true;
        el.setPointerCapture(e.pointerId);
        el.style.cursor = "grabbing";
        el.style.scrollBehavior = "auto";
      }
      el.scrollLeft = drag.left - dx;
    };
    const up = (e: PointerEvent) => {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      el.style.cursor = "";
      el.style.scrollBehavior = "";
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      if (moved) {
        // a drag must not also click the tab under the pointer
        const stop = (c: Event) => { c.preventDefault(); c.stopPropagation(); };
        el.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => el.removeEventListener("click", stop, { capture: true }), 0);
      }
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("scroll", update);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      ro.disconnect();
    };
  }, []);

  const nudge = (dir: -1 | 1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.7), behavior: "smooth" });
  };
  const fade = edge.left && edge.right
    ? "linear-gradient(90deg, transparent, #000 44px, #000 calc(100% - 44px), transparent)"
    : edge.left
      ? "linear-gradient(90deg, transparent, #000 44px)"
      : edge.right
        ? "linear-gradient(90deg, #000 calc(100% - 44px), transparent)"
        : undefined;

  return (
    <div className={cn("relative max-w-full", outerClassName)}>
      <div
        ref={ref}
        className={cn("scrollbar-none overflow-x-auto overscroll-x-contain scroll-smooth", className)}
        style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
      >
        {children}
      </div>
      <Arrow side="left" show={edge.left} onClick={() => nudge(-1)} />
      <Arrow side="right" show={edge.right} onClick={() => nudge(1)} />
    </div>
  );
}

function Arrow({ side, show, onClick }: { side: "left" | "right"; show: boolean; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden={!show}
      aria-label={side === "left" ? "Scroll left" : "Scroll right"}
      onClick={onClick}
      className={cn(
        "absolute top-1/2 z-10 grid size-8 -translate-y-1/2 place-items-center rounded-full border border-line-2 bg-panel text-text shadow-lg transition duration-200 hover:border-ember hover:text-ember",
        side === "left" ? "left-0.5" : "right-0.5",
        show ? "opacity-100" : "pointer-events-none scale-75 opacity-0",
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}
