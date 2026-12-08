"use client";
import { useEffect, useState } from "react";

const KEY = "pg:recovered";
const WINDOW_MS = 20_000;

export function isSessionNetworkError(error: Error & { digest?: string }): boolean {
  const name = error?.name ?? "";
  const msg = (error?.message ?? "").toLowerCase();
  return (
    name === "SessionNetworkError" ||
    msg.includes("temporary connection issue") ||
    msg.includes("econn") ||
    msg.includes("timeout")
  );
}

/**
 * Client-side crashes (a browser extension or translator editing the page, a tab left open across a
 * deploy, a failed script chunk) leave React's tree unusable, but the server renders every page fine.
 * Transient DB/network errors show a dedicated connection-recovery prompt instead of kicking to login.
 */
export function useRecover(error: Error & { digest?: string }) {
  const [gaveUp, setGaveUp] = useState(false);
  const network = isSessionNetworkError(error);

  useEffect(() => {
    console.error("[page error]", error);
    if (network) {
      setGaveUp(true);
      return;
    }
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
  }, [error, network]);

  return { gaveUp, network };
}

export function RecoverScreen({
  gaveUp,
  network = false,
  retry,
}: {
  gaveUp: boolean;
  network?: boolean;
  retry?: () => void;
}) {
  if (!gaveUp) {
    return (
      <div style={{ minHeight: "60vh", display: "grid", placeItems: "center" }} aria-busy="true">
        <span style={{ fontSize: 14, opacity: 0.6 }}>Restoring session…</span>
      </div>
    );
  }
  return (
    <div style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
      <div style={{ maxWidth: 420 }}>
        <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "#ff6a1a" }}>
          PAVANI GAMING
        </div>
        <h1 style={{ margin: "12px 0 8px", fontSize: 28, fontWeight: 700, lineHeight: 1.15 }}>
          {network ? "Temporary connection issue" : "This page hit a snag"}
        </h1>
        <p style={{ margin: 0, fontSize: 15, opacity: 0.7 }}>
          {network
            ? "Your session is still active. We couldn't reach the server right now — retry when your connection stabilizes."
            : "Reloading usually fixes it. If it keeps happening, try turning off translate or page-editing extensions for this site."}
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 22 }}>
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.removeItem(KEY);
              } catch {}
              if (retry) retry();
              else location.reload();
            }}
            style={{ padding: "10px 20px", borderRadius: 999, border: 0, background: "#ff6a1a", color: "#160800", fontWeight: 600, cursor: "pointer" }}
          >
            {network ? "Retry connection" : "Reload"}
          </button>
          <a href="/" style={{ padding: "10px 20px", borderRadius: 999, border: "1px solid currentColor", opacity: 0.8, fontWeight: 600, textDecoration: "none", color: "inherit" }}>
            Home
          </a>
        </div>
      </div>
    </div>
  );
}
