"use client";
import { useEffect, useState } from "react";

const KEY = "pg:recovered";
const WINDOW_MS = 20_000;

/**
 * Client-side crashes (a browser extension or translator editing the page, a tab left open across a
 * deploy, a failed script chunk) leave React's tree unusable, but the server renders every page fine.
 * So the first time, reload the same URL quietly; only if it fails again soon after on the same URL,
 * show a fallback with Reload / Home.
 */
export function useRecover(error: Error & { digest?: string }) {
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    console.error("[page error]", error);
    const here = location.pathname + location.search;
    let last: { url?: string; at?: number } = {};
    try {
      last = JSON.parse(sessionStorage.getItem(KEY) || "{}");
    } catch {}
    if (last.url === here && Date.now() - (last.at ?? 0) < WINDOW_MS) {
      setGaveUp(true);
      return;
    }
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ url: here, at: Date.now() }));
    } catch {}
    location.reload();
  }, [error]);
  return gaveUp;
}

export function RecoverScreen({ gaveUp, retry }: { gaveUp: boolean; retry?: () => void }) {
  if (!gaveUp) {
    return (
      <div style={{ minHeight: "60vh", display: "grid", placeItems: "center" }} aria-busy="true">
        <span style={{ fontSize: 14, opacity: 0.6 }}>Loading…</span>
      </div>
    );
  }
  return (
    <div style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
      <div style={{ maxWidth: 420 }}>
        <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "#ff6a1a" }}>PAVANI GAMING</div>
        <h1 style={{ margin: "12px 0 8px", fontSize: 28, fontWeight: 700, lineHeight: 1.15 }}>This page hit a snag</h1>
        <p style={{ margin: 0, fontSize: 15, opacity: 0.7 }}>
          Reloading usually fixes it. If it keeps happening, try turning off translate or page-editing extensions for this site.
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 22 }}>
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.removeItem(KEY);
              } catch {}
              if (retry) retry();
              location.reload();
            }}
            style={{ padding: "10px 20px", borderRadius: 999, border: 0, background: "#ff6a1a", color: "#160800", fontWeight: 600, cursor: "pointer" }}
          >
            Reload
          </button>
          <a href="/" style={{ padding: "10px 20px", borderRadius: 999, border: "1px solid currentColor", opacity: 0.8, fontWeight: 600, textDecoration: "none", color: "inherit" }}>
            Home
          </a>
        </div>
      </div>
    </div>
  );
}
