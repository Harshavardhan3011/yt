import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

// Public deployment check. Reports only yes/no for settings and a sanitised database error —
// never values, hostnames or connection strings.
const REQUIRED = [
  "DATABASE_URL", "AUTH_SECRET", "NEXT_PUBLIC_SITE_URL", "YOUTUBE_API_KEY", "YOUTUBE_CHANNEL_ID",
  "YOUTUBE_REFRESH_TOKEN", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "RESEND_API_KEY", "RESEND_FROM",
  "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "VAPID_PUBLIC_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY", "BOT_API_SECRET", "CRON_SECRET", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET",
  "NEXT_PUBLIC_FIREBASE_API_KEY", "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "NEXT_PUBLIC_FIREBASE_PROJECT_ID", "NEXT_PUBLIC_FIREBASE_APP_ID",
];

function dbKind() {
  try {
    const u = new URL(process.env.DATABASE_URL ?? "");
    const kind = u.hostname.endsWith(".pooler.supabase.com") ? "supabase-pooler" : /^db\..+\.supabase\.co$/.test(u.hostname) ? "supabase-direct (IPv6 only — use the pooler URL)" : "other";
    const region = u.hostname.match(/^aws-\d+-([a-z]+-[a-z]+-\d)\./)?.[1] ?? null;
    return { kind, region, port: u.port || "5432", has_password: !!u.password };
  } catch {
    return { kind: process.env.DATABASE_URL ? "unparseable" : "missing" };
  }
}

function clean(msg: string) {
  return msg
    .replace(/postgres(ql)?:\/\/\S+/gi, "[url]")
    .replace(/[a-z0-9.-]+\.(supabase\.(co|com)|amazonaws\.com)/gi, "[host]")
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, "[ip]")
    .slice(0, 200);
}

export async function GET() {
  const env = Object.fromEntries(REQUIRED.map((k) => [k, !!process.env[k]]));
  const started = Date.now();
  let db: Record<string, unknown>;
  try {
    const [r] = await sql<{ videos: number; settings: number }[]>`
      select (select count(*)::int from yt_videos) as videos, (select count(*)::int from settings) as settings`;
    db = { ok: true, ms: Date.now() - started, videos: r.videos, settings: r.settings };
  } catch (e: any) {
    db = { ok: false, ms: Date.now() - started, code: e?.code ?? null, error: clean(String(e?.message ?? e)) };
  }
  return NextResponse.json(
    {
      ok: db.ok === true,
      runtime: { vercel: !!process.env.VERCEL, region: process.env.VERCEL_REGION ?? null, node: process.version },
      database: { ...dbKind(), ...db },
      env,
      missing: Object.entries(env).filter(([, v]) => !v).map(([k]) => k),
    },
    { status: db.ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
