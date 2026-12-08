import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { botControl, saveBridge, saveGeneral, saveLimits } from "@/app/actions/ytbot";
import { REPLY_MODES, botStatus, getYtConfig } from "@/lib/ytbot";
import { ANY_YTBOT, Check, NumberField, ReadOnly, YtTabs } from "../_ui";

export const dynamic = "force-dynamic";

const CREDS: [string, string][] = [
  ["YOUTUBE_CHAT_CLIENT_ID", "OAuth client ID (Google Cloud → Credentials)"],
  ["YOUTUBE_CHAT_CLIENT_SECRET", "OAuth client secret"],
  ["YOUTUBE_CHAT_REFRESH_TOKEN", "Refresh token of the BOT account (scope youtube.force-ssl)"],
  ["YOUTUBE_CHAT_CHANNEL_ID", "PAVANI GAMING channel ID (UC…)"],
  ["YOUTUBE_CHAT_BOT_CHANNEL_ID", "Bot account's channel ID — must match the refresh token"],
];

export default async function YtBotSettings() {
  const { user } = await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/settings");
  const [config, { status, online, ageSec }, links] = await Promise.all([
    getYtConfig(),
    botStatus(),
    sql<{ n: number }[]>`select count(*)::int as n from ytbot_links`.then((r) => r[0].n),
  ]);
  const security = can(user, "ytbot.security");
  const q = config.quota;
  const s = config.send;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title="Settings & security" desc="Module switch, trusted admins, API quota, send limits and the Discord bridge. Secrets live only in the bot's .env and are never shown here." />
      <YtTabs active="settings" />
      <ReadOnly show={!security}>Only Super Admin / Owner can change these settings.</ReadOnly>

      <Panel title="Credentials on the bot" desc="Reported by the bot as set / missing only — values never leave the bot machine. This is separate from the website's YouTube analytics token, which is never touched.">
        {status ? (
          <>
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            {CREDS.map(([k, hint]) => (
              <li key={k} className="flex items-start gap-2 rounded-xl border border-line bg-void/40 px-3 py-2">
                <span className={`chip ${status.credentials[k] ? "chip-ok" : "chip-bad"}`}>{status.credentials[k] ? "set" : "missing"}</span>
                <span><span className="font-mono text-xs">{k}</span><span className="block text-xs text-muted">{hint}</span></span>
              </li>
            ))}
            <li className="flex items-start gap-2 rounded-xl border border-line bg-void/40 px-3 py-2">
              <span className={`chip ${status.identity?.ok ? "chip-ok" : status.identity || status.lastError ? "chip-bad" : "chip-warn"}`}>
                {status.identity?.ok ? "verified" : status.identity ? "failed" : "not verified"}
              </span>
              <span className="text-xs text-muted">
                Bot channel identity
                {status.identity?.ok
                  ? ` (${status.identity.title || status.identity.id}${status.identity.id ? ` · ${status.identity.id}` : ""}). Verified against YouTube channels.list(mine=true).`
                  : status.identity
                    ? `${status.identity.title ? ` (${status.identity.title}${status.identity.id ? ` · ${status.identity.id}` : ""})` : ""}. ${status.identity.reason || status.lastError || "Channel verification failed."}`
                    : `${status.lastError ? `: ${status.lastError}` : ": not checked yet."} The bot refuses to post if the token does not match YOUTUBE_CHAT_BOT_CHANNEL_ID.`}
              </span>
            </li>
          </ul>
          {security ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <ActionButton action={botControl} fields={{ op: "verify_identity" }}>Verify channel identity</ActionButton>
            </div>
          ) : null}
        </>
        ) : (
          <p className="text-sm text-muted">The bot hasn&apos;t reported yet{ageSec != null && !online ? " (offline)" : ""}.</p>
        )}
        <p className="mt-3 text-xs text-muted">Also needed on the bot: <span className="font-mono">WEBSITE_URL</span>, <span className="font-mono">BOT_API_SECRET</span> (same as the website), optional <span className="font-mono">AI_PROVIDER / AI_API_KEY / AI_MODEL</span>. Set <span className="font-mono">YOUTUBE_CHAT_DRY_RUN=true</span> to test without posting. The bot account must be a moderator in PAVANI&apos;s chat for moderation.</p>
      </Panel>

      <Panel title="General">
        <ActionForm action={saveGeneral} submit={security ? "Save" : undefined}>
          <fieldset disabled={!security} className="grid gap-4">
            <Check name="enabled" label="YouTube chat bot enabled" defaultChecked={config.enabled} hint="Master switch. Off = the bot does nothing in YouTube chat (Discord & music are unaffected)." />
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="Reply mode">
                <select name="mode" defaultValue={config.mode} className="select">{REPLY_MODES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select>
              </Field>
              <Field label="Command prefix"><select name="prefix" defaultValue={config.prefix} className="select">{["!", "#", "$", "?", ".", "~"].map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
              <Field label="Bot name"><input name="botName" defaultValue={config.botName} maxLength={30} className="input" /></Field>
              <NumberField name="retentionDays" label="Keep chat logs (days)" value={config.retentionDays} min={1} max={90} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Trusted admin channel IDs" hint="YouTube channel IDs (UC…), one per line. They get 'admin' command access (e.g. !addcoins). Display names are never trusted.">
                <textarea name="admins" defaultValue={config.admins.join("\n")} className="textarea min-h-24 font-mono text-xs" />
              </Field>
              <Field label="Force a live video ID (optional)" hint="Normally the bot detects the live stream automatically from the website. Use this if detection fails.">
                <input name="manualVideoId" defaultValue={config.manualVideoId} maxLength={11} className="input font-mono" placeholder="dQw4w9WgXcQ" />
              </Field>
            </div>
          </fieldset>
        </ActionForm>
      </Panel>

      <Panel title="API quota & sending limits" desc="YouTube gives 10,000 units/day by default. Reading chat costs ~5 units per poll; each message sent, deleted or timeout ~50. The bot slows polling automatically to fit the day.">
        <ActionForm action={saveLimits} submit={security ? "Save limits" : undefined}>
          <fieldset disabled={!security} className="grid gap-5">
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <NumberField name="dailyBudget" label="Daily budget (units)" value={q.dailyBudget} min={100} max={1000000} />
              <NumberField name="reserveUnits" label="Reserve for sends/mod" value={q.reserveUnits} min={0} max={1000000} />
              <NumberField name="expectedStreamHours" label="Planned stream hours" value={q.expectedStreamHours} min={0.5} max={24} step={0.5} />
              <NumberField name="minPollSeconds" label="Fastest poll (s)" value={q.minPollSeconds} min={2} max={120} />
              <NumberField name="maxPollSeconds" label="Slowest poll (s)" value={q.maxPollSeconds} min={2} max={600} />
              <div className="pt-6"><Check name="searchFallback" label="Search fallback (100 units)" defaultChecked={q.searchFallback} /></div>
            </div>
            <div>
              <div className="label mb-2">Unit cost per call (change only if Google changes pricing)</div>
              <div className="grid gap-3 sm:grid-cols-4 lg:grid-cols-8">
                {(Object.keys(q.costs) as (keyof typeof q.costs)[]).map((k) => <NumberField key={k} name={`cost_${k}`} label={k} value={q.costs[k]} min={0} max={1000} />)}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-5">
              <NumberField name="minGapSeconds" label="Min gap between messages (s)" value={s.minGapSeconds} min={1} max={120} />
              <NumberField name="maxPerMinute" label="Max messages / min" value={s.maxPerMinute} min={1} max={30} />
              <NumberField name="maxPerStream" label="Max messages / stream" value={s.maxPerStream} min={1} max={5000} />
              <NumberField name="queueMax" label="Queue size" value={s.queueMax} min={1} max={200} />
              <NumberField name="staleSeconds" label="Drop if older than (s)" value={s.staleSeconds} min={10} max={3600} />
            </div>
          </fieldset>
        </ActionForm>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="YouTube → Discord bridge" desc="Mirror live chat into a Discord channel. Off by default. Mentions are disabled in mirrored messages.">
          <ActionForm action={saveBridge} submit={security ? "Save bridge" : undefined}>
            <fieldset disabled={!security} className="grid gap-4">
              <Check name="enabled" label="Bridge on" defaultChecked={config.bridge.enabled} />
              <Check name="includeBot" label="Also mirror the bot's own messages" defaultChecked={config.bridge.includeBot} />
              <Field label="Discord channel ID"><input name="discordChannelId" defaultValue={config.bridge.discordChannelId} maxLength={22} className="input font-mono" /></Field>
            </fieldset>
          </ActionForm>
        </Panel>

        <Panel title="Maintenance">
          <p className="text-sm text-muted">{links} viewer(s) linked their YouTube channel to a website account (Dashboard → Security → YouTube).</p>
          {security ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <ActionButton action={botControl} fields={{ op: "reconnect" }}>Reconnect</ActionButton>
              <ActionButton action={botControl} fields={{ op: "reload" }}>Reload settings & knowledge</ActionButton>
              <ActionButton action={botControl} fields={{ op: "prune" }} confirm={`Delete bot chat logs older than ${config.retentionDays} days now?`}>Prune old logs</ActionButton>
            </div>
          ) : null}
          <p className="mt-4 text-xs text-muted">Discord staff can also use <span className="font-mono">/ytbot status · enable · disable · mode · send · reconnect · games · points · moderation · stats · test</span>.</p>
        </Panel>
      </div>
    </div>
  );
}
