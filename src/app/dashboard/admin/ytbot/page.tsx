import Link from "next/link";
import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, Stat, EmptyNote, StatusChip } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { botControl, joinStream, setEnabled, setMode } from "@/app/actions/ytbot";
import { HEARTBEAT_STALE_SEC, QUIET_LABELS, REPLY_MODES, STATE_LABELS, botStatus, getYtConfig, ytConfigVersion } from "@/lib/ytbot";
import { compact, timeAgo } from "@/lib/utils";
import { AutoRefresh } from "@/components/dash/auto-refresh";
import { ANY_YTBOT, YtTabs, fmtIst } from "./_ui";

const ago = (iso?: string | null) => (iso ? timeAgo(iso) : "—");
const since = (iso?: string | null) => {
  if (!iso) return "—";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

export const dynamic = "force-dynamic";

type Msg = { id: string; display_name: string | null; text: string | null; type: string; roles: string; route: string | null; created_at: Date };
type Out = { bot_id: string; text: string; source: string; status: string; error: string | null; created_at: Date };

export default async function YtBotOverview() {
  const { user } = await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot");
  const [{ status, ageSec, online }, config, chat, out, pending, lastTest, cfgVersion] = await Promise.all([
    botStatus(),
    getYtConfig(),
    sql<Msg[]>`select id, display_name, text, type, roles, route, created_at from ytbot_messages where route is distinct from 'backlog' order by created_at desc limit 25`,
    sql<Out[]>`select bot_id, text, source, status, error, created_at from ytbot_outgoing order by bot_id desc limit 12`,
    sql<{ n: number }[]>`select count(*)::int as n from ytbot_mod_queue where status = 'pending'`.then((r) => r[0].n),
    sql<{ status: string; result: any; error: string | null; payload: any; done_at: Date | null }[]>`
      select status, result, error, payload, done_at from ytbot_actions where type = 'test' and created_by = ${user.id} order by id desc limit 1`.then((r) => r[0] ?? null),
    ytConfigVersion(),
  ]);
  const st = status;
  const state = online && st ? STATE_LABELS[st.state] ?? { label: st.state, tone: "warn" as const } : { label: st ? "Bot offline (no heartbeat)" : "Bot offline", tone: "bad" as const };
  const quiet = online && st?.quietReason ? st.quietReason : null;
  const conn = st?.connection;
  const configApplied = st?.configVersion ? st.configVersion === cfgVersion : null;
  const emergency = st?.pause?.kind === "emergency";
  const security = can(user, "ytbot.security");
  const manage = security || can(user, "ytbot.manage");
  const missing = st ? Object.entries(st.credentials).filter(([, v]) => !v).map(([k]) => k) : [];
  const quotaPct = st ? Math.min(100, Math.round((st.quota.used / Math.max(1, st.quota.budget)) * 100)) : 0;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title="PG MANAGER Bot Console" desc="PG MANAGER in PAVANI GAMING's YouTube live chat: AI replies (150-char limit), commands, PG Coins, games, timers and moderation.">
        <AutoRefresh everyMs={8000} />
        {security ? (
          <ActionButton action={setEnabled} fields={{ enabled: String(!config.enabled) }} className={config.enabled ? "btn btn-ghost btn-sm" : "btn btn-fire btn-sm"} confirm={config.enabled ? "Turn the YouTube bot off?" : "Turn the YouTube bot on?"}>
            {config.enabled ? "Disable bot" : "Enable bot"}
          </ActionButton>
        ) : null}
      </DashHeader>
      <YtTabs active="overview" counts={{ moderation: pending }} />

      {!online ? (
        <div role="status" className="rounded-2xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm">
          <span className="font-semibold text-bad">Bot process not reporting.</span>{" "}
          {ageSec != null ? `No heartbeat for ${ageSec >= 120 ? `${Math.round(ageSec / 60)} min` : `${ageSec}s`} (expected every 15s, stale after ${HEARTBEAT_STALE_SEC}s). ` : "It has never connected. "}
          The values below are the last ones it sent. Check that Bujjiii is running (<code>npm start</code> in the bot folder).
        </div>
      ) : quiet && quiet !== "waiting_for_live" ? (
        <div role="status" className={`flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 text-sm ${emergency || quiet === "authentication" ? "border-bad/40 bg-bad/10" : "border-warn/40 bg-warn/10"}`}>
          <span>
            <span className={`font-semibold ${emergency || quiet === "authentication" ? "text-bad" : "text-warn"}`}>Not replying: {QUIET_LABELS[quiet] ?? quiet}</span>
            {st?.pause?.by ? <span className="text-muted"> · by {st.pause.by.replace(/^(web|discord|yt):/, "")}{st.pause.at ? ` ${timeAgo(st.pause.at)}` : ""}</span> : null}
            {quiet === "authentication" && st?.lastError ? <span className="block text-xs text-bad">{st.lastError}</span> : null}
          </span>
          {st?.paused && (security || (!emergency && can(user, "ytbot.moderate"))) ? (
            <ActionButton action={botControl} fields={{ op: "resume" }} className="btn btn-fire btn-sm ml-auto" confirm={emergency ? "Lift the emergency stop? The bot will post, delete and time out again." : undefined}>
              {emergency ? "Lift emergency stop" : "Resume replies"}
            </ActionButton>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Status" value={<span className="text-lg sm:text-xl">{state.label}</span>} tone={state.tone} sub={ageSec != null ? `last heartbeat ${timeAgo(new Date(Date.now() - ageSec * 1000))}` : "never connected"} />
        <Stat
          label="Replying"
          value={!online ? "—" : quiet ? (quiet === "waiting_for_live" ? "Ready" : "No") : "Yes"}
          tone={!online ? "bad" : !quiet ? "ok" : quiet === "waiting_for_live" ? "ok" : "warn"}
          sub={`${config.enabled ? "enabled" : "disabled"} · mode: ${config.mode}${st?.dryRun ? ` · dry run${st.dryRunSource === "env" ? " (.env)" : ""}` : ""}`}
        />
        <Stat label="Quota today" value={st ? `${quotaPct}%` : "—"} tone={quotaPct > 85 ? "bad" : quotaPct > 60 ? "warn" : "ok"} sub={st ? `${compact(st.quota.used)} / ${compact(st.quota.budget)} units · reserve ${compact(st.quota.reserve)}` : "no data yet"} />
        <Stat label="Review queue" value={pending} tone={pending ? "warn" : "ok"} sub={<Link href="/dashboard/admin/ytbot/moderation" className="underline">open moderation</Link>} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Live connection" desc="Real runtime state from the bot's heartbeat (every 15 s). This page refreshes itself while it is open.">
          {!st ? (
            <EmptyNote>
              The bot hasn&apos;t reported yet. Start Bujjiii with <code>WEBSITE_URL</code> and <code>BOT_API_SECRET</code> set, then the status appears here.
            </EmptyNote>
          ) : (
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted">Live stream</dt>
                <dd>
                  {st.live ? <a className="underline" href={`https://youtu.be/${st.live.videoId}`} target="_blank" rel="noreferrer">{st.live.title || st.live.videoId}</a> : "Not connected"}
                  {st.live ? <span className="block font-mono text-xs text-muted">{st.live.videoId}</span> : conn?.lastEndReason ? <span className="block text-xs text-muted">last left: {conn.lastEndReason}</span> : null}
                </dd>
              </div>
              <div><dt className="text-muted">Connected</dt><dd>{st.live ? `${fmtIst(st.live.joinedAt)} · up ${since(conn?.connectedAt ?? st.live.joinedAt)}` : "—"}</dd></div>
              <div><dt className="text-muted">Target channel</dt><dd className="font-mono text-xs">{st.targetChannelId ?? "—"}</dd></div>
              <div><dt className="text-muted">Reconnects</dt><dd>{conn ? `${conn.reconnects}${conn.lastReconnectReason ? ` · last: ${conn.lastReconnectReason}` : ""}` : "—"}</dd></div>
              <div><dt className="text-muted">Last successful API call</dt><dd>{ago(conn?.lastApiOkAt)}</dd></div>
              <div><dt className="text-muted">Last chat message · last reply</dt><dd>{ago(conn?.lastMessageAt)} · {ago(conn?.lastReplyAt)}</dd></div>
              <div>
                <dt className="text-muted">Settings</dt>
                <dd>
                  {configApplied === null ? "—" : configApplied ? <span className="text-ok">Applied by the bot ✓</span> : <span className="text-warn">Saved — waiting for the bot to apply (≤ 30 s)</span>}
                  {st.lastConfigAt ? <span className="block text-xs text-muted">last fetched {timeAgo(st.lastConfigAt)}</span> : null}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Bot channel</dt>
                <dd>
                  {st.identity ? (
                    st.identity.ok ? (
                      <>
                        {st.identity.title || st.identity.id} ✅
                        {st.identity.id ? <span className="block font-mono text-xs text-muted">{st.identity.id}</span> : null}
                      </>
                    ) : (
                      <>
                        <span className="text-bad">❌ {st.identity.title ? `${st.identity.title} (${st.identity.id ?? "unknown"})` : "Not verified"}</span>
                        {st.identity.reason ? <span className="block text-xs text-bad">{st.identity.reason}</span> : null}
                      </>
                    )
                  ) : (
                    <>
                      not verified yet
                      {st.lastError ? <span className="block text-xs text-bad">{st.lastError}</span> : null}
                    </>
                  )}
                </dd>
              </div>
              <div><dt className="text-muted">Chat polling</dt><dd>{st.pollMs ? `every ${Math.round(st.pollMs / 1000)}s` : "—"} {st.lastPollAt ? `· last ${timeAgo(st.lastPollAt)}` : ""}</dd></div>
              <div><dt className="text-muted">AI</dt><dd>{st.ai.usable ? `${st.ai.provider} · ${st.ai.model}` : st.ai.hasKey ? "key set, provider unavailable" : "no AI key — knowledge & canned replies"}</dd></div>
              <div>
                <dt className="text-muted">Send queue</dt>
                <dd>
                  {st.queue} waiting
                  {st.sender?.counts ? <span className="block text-xs text-muted">sent {st.sender.counts.sent ?? 0} · failed {st.sender.counts.failed ?? 0} · expired {st.sender.counts.expired ?? 0} · dropped {st.sender.counts.dropped ?? 0}{st.sender.counts.uncertain ? ` · uncertain ${st.sender.counts.uncertain}` : ""}</span> : null}
                  {st.sender?.paused ? <span className="block text-xs text-bad">paused: {st.sender.pausedReason}</span> : null}
                </dd>
              </div>
              <div><dt className="text-muted">This session</dt><dd>{compact(st.counters.processed)} msgs · {st.counters.commands} cmds · {st.counters.aiReplies} AI · {st.counters.moderated} moderated</dd></div>
              <div><dt className="text-muted">Coins</dt><dd>{compact(st.coins.circulating)} in {st.coins.viewers} wallets</dd></div>
              {missing.length ? <div className="sm:col-span-2"><dt className="text-bad">Missing bot env vars</dt><dd className="font-mono text-xs">{missing.join(", ")}</dd></div> : null}
              {st.lastError ? <div className="sm:col-span-2"><dt className="text-bad">Last error {st.lastErrorAt ? `(${timeAgo(st.lastErrorAt)})` : ""}</dt><dd className="break-words font-mono text-xs">{st.lastError}</dd></div> : null}
            </dl>
          )}
          {security || can(user, "ytbot.moderate") ? (
            <div className="mt-5 space-y-3">
              <div className="flex flex-wrap gap-2">
                <ActionButton action={botControl} fields={{ op: "refresh_live" }}>Refresh live detection</ActionButton>
                {security ? <ActionButton action={botControl} fields={{ op: "reconnect" }}>Reconnect</ActionButton> : null}
                {st?.paused
                  ? (security || !emergency ? <ActionButton action={botControl} fields={{ op: "resume" }}>{emergency ? "Lift emergency stop" : "Resume replies"}</ActionButton> : null)
                  : <ActionButton action={botControl} fields={{ op: "pause" }} confirm="Pause all bot replies? Moderation keeps running. The pause survives a bot restart.">Pause replies</ActionButton>}
              </div>
              {security ? (
                <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                  <ActionButton action={botControl} fields={{ op: "verify_identity" }}>Test auth &amp; verify channel</ActionButton>
                  <ActionButton action={botControl} fields={{ op: "reload" }}>Reload settings</ActionButton>
                  {st?.dryRun && st.dryRunSource !== "env"
                    ? <ActionButton action={botControl} fields={{ op: "dry_run_off" }} confirm="Turn dry run off? The bot will post, delete and time out for real.">Dry run: ON → turn off</ActionButton>
                    : st?.dryRunSource === "env" ? <span className="chip">Dry run forced by .env</span>
                    : <ActionButton action={botControl} fields={{ op: "dry_run_on" }}>Dry run: off → turn on</ActionButton>}
                  {!emergency ? (
                    <ActionButton action={botControl} fields={{ op: "emergency_stop" }} className="btn btn-sm border-bad/50 text-bad" confirm="EMERGENCY STOP: nothing will be posted, deleted or banned until you lift it. Continue?">
                      Emergency stop
                    </ActionButton>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {security || can(user, "ytbot.moderate") ? (
            <div className="mt-5 border-t border-line pt-4">
              <ActionForm action={joinStream} submit="Join" submitClass="btn btn-fire btn-sm">
                <Field label="Live URL override" hint="Paste PAVANI's live link — public, unlisted or scheduled. The bot checks it first (must be PAVANI's channel, not ended, chat open). Leave empty and press Join to clear the override and go back to automatic detection.">
                  <input name="link" maxLength={300} placeholder="https://youtube.com/live/… or youtu.be/…" className="input font-mono text-xs" />
                </Field>
              </ActionForm>
            </div>
          ) : null}
        </Panel>

        <div className="space-y-6">
        <Panel title="Reply mode" desc="Choosing Smart, Mention or Commands also resumes a manual pause.">
          {manage ? (
            <ActionForm action={setMode} submit="Set mode" submitClass="btn btn-ghost btn-sm">
              <div className="grid gap-2">
                {REPLY_MODES.map((m) => (
                  <label key={m.key} className="flex items-start gap-2.5 rounded-xl border border-line bg-void/40 px-3 py-2 text-sm">
                    <input type="radio" name="mode" value={m.key} defaultChecked={config.mode === m.key} className="check mt-0.5" />
                    <span><span className="font-semibold">{m.label}</span><span className="block text-xs text-muted">{m.hint}</span></span>
                  </label>
                ))}
              </div>
            </ActionForm>
          ) : (
            <p className="text-sm">{REPLY_MODES.find((m) => m.key === config.mode)?.label}</p>
          )}
        </Panel>

        <Panel title="Diagnostics" desc="Connection history, AI budget and errors (safe — no tokens or private data).">
          {!st ? (
            <EmptyNote>No data yet.</EmptyNote>
          ) : (
            <div className="space-y-4 text-sm">
              {st.aiBudget ? (
                <div>
                  <div className="text-muted">AI budget today (IST)</div>
                  <div>
                    {st.aiBudget.calls}/{st.aiBudget.limits.perDay} calls · {compact(st.aiBudget.tokens)}/{compact(st.aiBudget.limits.dailyTokens)} tokens · {st.aiBudget.lastHourCalls}/{st.aiBudget.limits.perHour} this hour
                    {st.aiBudget.exhausted ? <span className="ml-1 chip chip-warn">limit reached — local replies only</span> : null}
                  </div>
                  {st.aiBudget.lastSkip ? <div className="text-xs text-muted">last AI skip: {st.aiBudget.lastSkip.reason} · {timeAgo(st.aiBudget.lastSkip.at)}</div> : null}
                </div>
              ) : null}
              <div>
                <div className="text-muted">Connection history</div>
                {conn?.history?.length ? (
                  <ul className="mt-1 max-h-56 space-y-1 overflow-y-auto pr-1 font-mono text-[11px]">
                    {[...conn.history].reverse().map((e, i) => (
                      <li key={`${e.at}-${i}`} className="break-words">
                        <span className="text-dim">{fmtIst(e.at)}</span> {e.event}{e.detail ? <span className="text-muted"> — {e.detail}</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted">No events since the bot started (older bot versions don&apos;t report this).</p>
                )}
              </div>
              {conn && conn.consecutiveFailures > 0 ? <p className="text-xs text-warn">{conn.consecutiveFailures} failed attempts in a row — retrying with backoff.</p> : null}
            </div>
          )}
        </Panel>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Live chat" desc="Latest messages the bot read, and what it did with each.">
          {chat.length ? (
            <ul className="max-h-[520px] space-y-2 overflow-y-auto pr-1 text-sm">
              {chat.map((m) => (
                <li key={m.id} className="rounded-xl border border-line bg-void/40 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className="font-semibold text-text">{m.display_name}</span>
                    {m.roles ? <span className="chip">{m.roles}</span> : null}
                    {m.type !== "textMessageEvent" ? <span className="chip chip-fire">{m.type.replace("Event", "")}</span> : null}
                    <span className="ml-auto">{fmtIst(m.created_at)}</span>
                  </div>
                  <div className="mt-0.5 break-words">{m.text}</div>
                  {m.route ? <div className="mt-0.5 font-mono text-[11px] text-dim">→ {m.route}</div> : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No chat yet. Messages appear here while the bot is connected to a live stream.</EmptyNote>
          )}
        </Panel>

        <div className="space-y-6">
          <Panel title="Bot messages" actions={<Link href="/dashboard/admin/ytbot/sender" className="btn btn-ghost btn-sm">Send a message</Link>}>
            {out.length ? (
              <ul className="space-y-2 text-sm">
                {out.map((o) => (
                  <li key={o.bot_id} className="flex items-start gap-2">
                    <StatusChip status={o.status} />
                    <div className="min-w-0 flex-1">
                      <div className="break-words">{o.text}</div>
                      <div className="text-xs text-dim">{o.source} · {fmtIst(o.created_at)}{o.error ? ` · ${o.error}` : ""}</div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyNote>The bot hasn&apos;t said anything yet.</EmptyNote>
            )}
          </Panel>

          <Panel title="Test a message" desc="Dry run: shows how the bot would route a chat message. Nothing is sent to YouTube.">
            <ActionForm action={botControl} submit="Test" submitClass="btn btn-ghost btn-sm">
              <input type="hidden" name="op" value="test" />
              <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
                <Field label="Chat message"><input name="text" required maxLength={200} placeholder="pg manager next stream eppudu?" className="input" /></Field>
                <Field label="Sent by">
                  <select name="level" className="select" defaultValue="everyone">
                    <option value="everyone">Viewer</option>
                    <option value="member">Member</option>
                    <option value="moderator">Moderator</option>
                    <option value="owner">Owner</option>
                  </select>
                </Field>
              </div>
            </ActionForm>
            {lastTest ? (
              <div className="mt-4 rounded-xl border border-line bg-void/40 p-3 text-sm">
                <div className="text-xs text-muted">Last test: “{String(lastTest.payload?.text ?? "")}” · <StatusChip status={lastTest.status === "done" ? "sent" : lastTest.status} /></div>
                {lastTest.status === "done" && lastTest.result ? (
                  <dl className="mt-2 grid gap-1">
                    <div><dt className="inline text-muted">Route: </dt><dd className="inline font-mono">{lastTest.result.route} ({lastTest.result.reason}) · {lastTest.result.language}</dd></div>
                    <div><dt className="inline text-muted">Moderation: </dt><dd className="inline">{lastTest.result.moderation}{lastTest.result.moderationReasons?.length ? ` — ${lastTest.result.moderationReasons.join(", ")}` : ""}</dd></div>
                    <div><dt className="inline text-muted">Would say: </dt><dd className="inline">{lastTest.result.reply ?? "(nothing)"}</dd></div>
                  </dl>
                ) : lastTest.status === "pending" || lastTest.status === "claimed" ? (
                  <p className="mt-1 text-xs text-muted">Waiting for the bot… refresh in a few seconds.</p>
                ) : (
                  <p className="mt-1 text-xs text-bad">{lastTest.error ?? "Failed."}</p>
                )}
              </div>
            ) : null}
          </Panel>
        </div>
      </div>
    </div>
  );
}
