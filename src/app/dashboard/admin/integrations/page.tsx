import { CheckCircle2, CircleAlert, CircleDashed } from "lucide-react";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getLiveState } from "@/lib/youtube";
import { isFirebaseConfigured } from "@/lib/firebase/config";
import { DashHeader, Panel } from "@/components/dash/ui";
import { ActionButton } from "@/components/dash/form";
import { runLiveCheck, syncYoutubeNow } from "@/app/actions/admin";
import { fmtDateTime, timeAgo } from "@/lib/utils";
import { redirectUri } from "@/lib/auth/oauth";
import { canonicalSiteOrigin } from "@/lib/auth/cookie";

type Health = { ok?: boolean; at?: string; error?: string | null; [k: string]: unknown };

/** Shows whether each integration is configured and healthy. Secret values are NEVER read into the page — only presence. */
export default async function IntegrationsPage() {
  await requirePerm("integrations.view", "/dashboard/admin/integrations");
  const [health, live, outbox, lastSync] = await Promise.all([
    sql<{ key: string; value: Health; updated_at: Date }[]>`select key, value, updated_at from settings where key like 'health:%'`,
    getLiveState().catch(() => null),
    sql<{ status: string; n: number }[]>`select status, count(*)::int as n from discord_outbox where created_at > now() - interval '7 days' group by status`,
    sql<{ value: { at?: string } }[]>`select value from settings where key = 'yt:last_sync'`.then((r) => r[0]?.value ?? null),
  ]);
  const h = (k: string) => health.find((x) => x.key === `health:${k}`)?.value ?? null;
  const set = (...names: string[]) => names.every((n) => !!process.env[n]);
  const bot = h("bot");
  const botAlive = bot?.at ? Date.now() - new Date(bot.at).getTime() < 3 * 60_000 : false;
  const quota = h("yt_quota") as { day?: string; units?: number } | null;

  const rows: { name: string; configured: boolean; ok: boolean | null; detail: string }[] = [
    { name: "Database (Supabase Postgres)", configured: set("DATABASE_URL"), ok: true, detail: "Connected" },
    { name: "YouTube Data API", configured: set("YOUTUBE_API_KEY"), ok: h("yt_api")?.ok ?? null, detail: h("yt_api")?.error ? String(h("yt_api")!.error) : `Quota today ≈ ${quota?.units ?? 0} units · last upload sync ${lastSync?.at ? timeAgo(lastSync.at) : "never"}` },
    { name: "YouTube OAuth (Analytics)", configured: set("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN"), ok: h("yt_oauth")?.ok ?? null, detail: h("yt_oauth")?.error ? String(h("yt_oauth")!.error) : "Refresh token in use" },
    { name: "Live detection", configured: set("YOUTUBE_CHANNEL_ID"), ok: live ? true : null, detail: live ? `${live.status.toUpperCase()} · checked ${timeAgo(live.checkedAt)}` : "Not checked yet" },
    { name: "Resend (OTP & security email)", configured: set("RESEND_API_KEY"), ok: h("resend")?.ok ?? null, detail: h("resend")?.error ? String(h("resend")!.error) : h("resend")?.at ? `Last email ${timeAgo(h("resend")!.at!)}` : "No email sent yet" },
    { name: "Web Push (VAPID)", configured: set("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY"), ok: h("push")?.ok ?? null, detail: h("push")?.at ? `Last batch ${timeAgo(h("push")!.at!)}: ${h("push")!.sent ?? 0} sent, ${h("push")!.failed ?? 0} failed` : "No pushes sent yet" },
    { name: "Bujjiii Discord bot", configured: set("BOT_API_SECRET"), ok: bot ? botAlive : null, detail: bot?.at ? `${botAlive ? "Online" : "Offline"} · last heartbeat ${timeAgo(bot.at)}${bot.guilds ? ` · ${bot.guilds} server(s)` : ""}` : "Bot hasn't connected yet" },
    { name: "Google sign-in", configured: isFirebaseConfigured(), ok: null, detail: `Firebase Auth (${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "not set"})` },
    {
      name: "Member YouTube verification (Firebase)",
      configured: isFirebaseConfigured(),
      ok: h("yt_member_verify")?.ok ?? null,
      detail: h("yt_member_verify")?.error
        ? `${String(h("yt_member_verify")!.error)} Enable it in Google Cloud Console → APIs & Services → Library.`
        : h("yt_member_verify")?.at
          ? `Last channel check succeeded ${timeAgo(h("yt_member_verify")!.at!)}`
          : `No member has connected yet. Needs YouTube Data API v3 enabled in the "${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "Firebase"}" Google Cloud project.`,
    },
    { name: "Google OAuth (server redirect)", configured: set("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"), ok: null, detail: `Authorized redirect URI in Google Cloud Console: ${redirectUri("google", canonicalSiteOrigin())}` },
    { name: "Discord sign-in", configured: set("DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET"), ok: null, detail: `Redirect URI: ${redirectUri("discord", canonicalSiteOrigin())}` },
    { name: "Media storage (Supabase)", configured: set("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"), ok: null, detail: "Public bucket pavani-media" },
    { name: "Free Fire UID API", configured: set("FREEFIRE_API_KEY", "FREEFIRE_API_URL"), ok: null, detail: set("FREEFIRE_API_KEY") && !set("FREEFIRE_API_URL") ? "FREEFIRE_API_KEY set — add FREEFIRE_API_URL in .env" : "Player lookup + guild roster check (/verify-uid)" },
    { name: "Background jobs", configured: process.env.ENABLE_BACKGROUND_JOBS !== "false" || set("CRON_SECRET"), ok: h("jobs")?.ok ?? (live ? true : null), detail: process.env.ENABLE_BACKGROUND_JOBS === "false" ? "External cron → /api/cron/tick" : "In-process scheduler" },
  ];

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="System" title="Integrations" desc="Health of every connected service. API keys and secrets are never displayed — only whether they're configured.">
        <ActionButton action={runLiveCheck}>Check live now</ActionButton>
        <ActionButton action={syncYoutubeNow} className="btn btn-fire btn-sm">Sync YouTube</ActionButton>
      </DashHeader>
      <Panel>
        <ul className="divide-y divide-line">
          {rows.map((r) => {
            const Icon = !r.configured ? CircleAlert : r.ok === false ? CircleAlert : r.ok ? CheckCircle2 : CircleDashed;
            const tone = !r.configured || r.ok === false ? "text-bad" : r.ok ? "text-ok" : "text-muted";
            return (
              <li key={r.name} className="flex flex-wrap items-center gap-3 py-3">
                <Icon className={`size-5 ${tone}`} />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{r.name}</div>
                  <div className="break-words text-xs text-muted">{r.detail}</div>
                </div>
                <span className={r.configured ? "chip chip-ok" : "chip chip-bad"}>{r.configured ? "configured" : "missing"}</span>
              </li>
            );
          })}
        </ul>
      </Panel>
      <Panel title="Discord delivery (7 days)">
        <div className="flex flex-wrap gap-2 text-sm">
          {outbox.length ? outbox.map((o) => <span key={o.status} className={o.status === "failed" ? "chip chip-bad" : o.status === "sent" ? "chip chip-ok" : "chip chip-warn"}>{o.status}: {o.n}</span>) : <span className="text-muted">Nothing queued.</span>}
        </div>
        <p className="mt-3 text-xs text-dim">The bot claims messages from the outbox, retries failures and resumes where it left off after a restart — nothing is posted twice.</p>
      </Panel>
      <Panel title="Raw health beacons">
        <ul className="space-y-1 font-mono text-xs text-muted">
          {health.map((x) => <li key={x.key}>{x.key} · {fmtDateTime(x.updated_at)} · {x.value.ok === false ? "error" : "ok"}</li>)}
        </ul>
      </Panel>
    </div>
  );
}
