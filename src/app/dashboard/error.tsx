"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);

  const msg = (error?.message ?? "").toLowerCase();
  const isNetwork =
    error?.name === "SessionNetworkError" ||
    msg.includes("temporary connection issue") ||
    msg.includes("econn") ||
    msg.includes("timeout");

  useEffect(() => {
    if (!isNetwork) return;
    const onOnline = () => {
      setRetrying(true);
      reset();
      router.refresh();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [isNetwork, reset, router]);

  return (
    <main className="grid min-h-[70vh] place-items-center px-6 text-center">
      <div className="max-w-md space-y-4">
        <div className="eyebrow">{isNetwork ? "Connection interrupted" : "Dashboard recovery"}</div>
        <h1 className="h-display text-3xl">
          {isNetwork ? "Keeping your session safe" : "Couldn't load this page"}
        </h1>
        <p className="text-sm text-muted">
          {isNetwork
            ? "A temporary connection or database hiccup interrupted loading. You have not been logged out — tap retry once your connection settles."
            : "Something went wrong while loading this dashboard view. Your session was preserved."}
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={retrying}
            onClick={() => {
              setRetrying(true);
              reset();
              router.refresh();
              setTimeout(() => setRetrying(false), 1500);
            }}
            className="btn btn-fire"
          >
            {retrying ? "Retrying…" : "Retry"}
          </button>
          <a href="/dashboard" className="btn btn-ghost">
            Dashboard home
          </a>
        </div>
      </div>
    </main>
  );
}
