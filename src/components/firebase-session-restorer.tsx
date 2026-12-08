"use client";
import { useEffect, useState } from "react";
import { restoreFirebaseSession } from "@/lib/firebase/client";
import { isFirebaseConfigured } from "@/lib/firebase/config";

type Props = {
  enabled: boolean;
  next: string;
};

/**
 * Checks persisted Firebase Google Authentication on login mount when no explicit logout/revocation
 * occurred, showing an explicit loading state rather than flashing logged-out controls prematurely.
 */
export function FirebaseSessionRestorer({ enabled, next }: Props) {
  const [status, setStatus] = useState<"idle" | "checking" | "transient">("idle");

  useEffect(() => {
    if (!enabled || !isFirebaseConfigured()) return;
    let active = true;
    setStatus("checking");
    void restoreFirebaseSession(next).then((res) => {
      if (!active) return;
      if (res?.ok && res.redirectTo) {
        window.location.replace(res.redirectTo);
        return;
      }
      if (res && !res.ok && res.transient) {
        setStatus("transient");
        return;
      }
      setStatus("idle");
    });
    return () => {
      active = false;
    };
  }, [enabled, next]);

  if (status === "checking") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-0 z-50 grid place-items-center bg-void/85 px-6 backdrop-blur-sm"
      >
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-ink px-6 py-5 text-center shadow-2xl">
          <span className="size-6 animate-spin rounded-full border-2 border-ember border-t-transparent" />
          <p className="text-sm font-medium">Checking your saved session…</p>
        </div>
      </div>
    );
  }

  if (status === "transient") {
    return (
      <p className="mb-4 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-xs text-warn" role="status">
        Connection hiccup while restoring Google session — try signing in below or reload once online.
      </p>
    );
  }

  return null;
}
