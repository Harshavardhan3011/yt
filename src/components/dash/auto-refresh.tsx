"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Re-renders the current server page every `everyMs` while the tab is visible, so live status (bot heartbeat,
 * connection, queue) stays current. Paused while the tab is hidden; refreshes at once when it becomes visible.
 * Skips a tick while the user is typing in a form on the page, so nothing they enter is disturbed.
 */
export function AutoRefresh({ everyMs = 8000 }: { everyMs?: number }) {
  const router = useRouter();
  const [on, setOn] = useState(true);
  const last = useRef(0);

  useEffect(() => {
    if (!on) return;
    const busy = () => {
      const el = document.activeElement as HTMLElement | null;
      return !!el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
    };
    const tick = () => {
      if (document.visibilityState !== "visible" || busy()) return;
      last.current = Date.now();
      router.refresh();
    };
    const id = window.setInterval(tick, everyMs);
    const onVisible = () => { if (document.visibilityState === "visible" && Date.now() - last.current > 2000) tick(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [on, everyMs, router]);

  return (
    <button type="button" onClick={() => setOn((v) => !v)} className="chip" aria-pressed={on} title="Live status refresh">
      <span className={`mr-1 inline-block h-2 w-2 rounded-full ${on ? "bg-ok animate-pulse" : "bg-dim"}`} aria-hidden />
      {on ? `Live · every ${Math.round(everyMs / 1000)}s` : "Auto-refresh off"}
    </button>
  );
}
