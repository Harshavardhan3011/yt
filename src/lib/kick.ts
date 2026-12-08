import "server-only";
import { after } from "next/server";

let lastKick = 0;

/**
 * Vercel has no long-running process, so page visits drive the YouTube live check, uploads sync and
 * notification dispatch: after the response is sent, run one throttled tick. Job timers are stored in
 * the database, so many instances don't repeat each other's work. /api/cron/tick still works too.
 */
export function kickJobs() {
  if (!process.env.VERCEL) return;
  const now = Date.now();
  if (now - lastKick < 15_000) return;
  lastKick = now;
  after(async () => {
    const { tick } = await import("./jobs");
    await tick().catch((e) => console.error("[jobs] tick failed:", (e as Error).message));
  });
}
