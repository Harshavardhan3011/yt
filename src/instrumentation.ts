// Starts the 24/7 YouTube live monitor + notification dispatcher inside the Node server process.
// Disable with ENABLE_BACKGROUND_JOBS=false (e.g. on serverless) and call /api/cron/tick instead.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.ENABLE_BACKGROUND_JOBS === "false") return;
  if (process.env.VERCEL) return; // no long-running process on Vercel — use /api/cron/tick instead
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startJobs } = await import("./lib/jobs");
  startJobs();
}
