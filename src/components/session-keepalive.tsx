"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

type SessionApiResponse = {
  state:
    | "authenticated"
    | "mfa_required"
    | "password_change_required"
    | "setup_2fa_required"
    | "suspended"
    | "expired"
    | "revoked"
    | "unauthenticated"
    | "network_error";
  authenticated: boolean;
  reason?: string | null;
};

const REFRESH_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Keeps persistent website sessions alive across tab reopens, browser sleep/resume,
 * and sliding 30-day renewal without triggering false redirects during transient offline blips.
 */
export function SessionKeepAlive() {
  const pathname = usePathname();
  const router = useRouter();
  const [networkWarning, setNetworkWarning] = useState(false);

  useEffect(() => {
    let lastChecked = 0;
    let cancelled = false;

    async function checkAndRenew(force = false) {
      if (cancelled) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setNetworkWarning(true);
        return;
      }
      const now = Date.now();
      if (!force && now - lastChecked < 60_000) return;
      lastChecked = now;

      try {
        const res = await fetch("/api/auth/session", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (cancelled) return;
        if (res.status >= 500) {
          setNetworkWarning(true);
          return;
        }
        const data = (await res.json().catch(() => null)) as SessionApiResponse | null;
        if (!data) {
          setNetworkWarning(true);
          return;
        }
        if (data.state === "network_error") {
          setNetworkWarning(true);
          return;
        }
        setNetworkWarning(false);

        const next = pathname && pathname.startsWith("/") ? pathname : "/dashboard";
        if (data.state === "mfa_required") {
          router.replace(`/login/2fa?next=${encodeURIComponent(next)}`);
          return;
        }
        if (data.state === "password_change_required") {
          router.replace("/account/change-password");
          return;
        }
        if (data.state === "setup_2fa_required") {
          router.replace("/account/2fa?required=1");
          return;
        }
        if (data.state === "suspended") {
          window.location.assign("/login?error=suspended");
          return;
        }
        if (data.state === "revoked") {
          window.location.assign(`/login?next=${encodeURIComponent(next)}&reason=revoked`);
          return;
        }
        if (data.state === "expired") {
          window.location.assign(`/login?next=${encodeURIComponent(next)}&reason=expired`);
          return;
        }
        if (data.state === "unauthenticated") {
          window.location.assign(`/login?next=${encodeURIComponent(next)}`);
        }
      } catch {
        if (!cancelled) setNetworkWarning(true);
      }
    }

    void checkAndRenew(true);

    const interval = setInterval(() => void checkAndRenew(false), REFRESH_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkAndRenew(false);
    };
    const onOnline = () => {
      setNetworkWarning(false);
      void checkAndRenew(true);
    };
    const onOffline = () => setNetworkWarning(true);

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [pathname, router]);

  if (!networkWarning) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 rounded-full border border-warn/40 bg-ink/95 px-4 py-2 text-xs text-warn shadow-lg backdrop-blur"
    >
      Connection offline — keeping your session active
    </div>
  );
}
