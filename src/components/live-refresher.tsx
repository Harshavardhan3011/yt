"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Polls the live status and refreshes the page when it changes (stream starts/ends). */
export function LiveRefresher({ status }: { status: string }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.hidden) return;
      const r = await fetch("/api/live", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
      if (r && r.status !== status) router.refresh();
    }, 20_000);
    return () => clearInterval(t);
  }, [status, router]);
  return null;
}
