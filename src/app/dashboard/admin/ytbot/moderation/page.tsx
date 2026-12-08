import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, StatusChip } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { modAction, modDecide, saveModeration } from "@/app/actions/ytbot";
import { getYtConfig } from "@/lib/ytbot";
import { ANY_YTBOT, Check, NumberField, ReadOnly, YtTabs, fmtIst } from "../_ui";

export const dynamic = "force-dynamic";

type Q = { bot_id: string; message_id: string | null; channel_id: string; display_name: string | null; text: string | null; reason: string; score: number; suggested: string; status: string; decided_by: string | null; created_at: Date; decision_requested: boolean };
type L = { bot_id: string; action: string; display_name: string | null; reason: string | null; actor: string; ok: boolean; error: string | null; created_at: Date };
type M = { id: string; channel_id: string | null; display_name: string | null; text: string | null; roles: string; created_at: Date };

export default async function YtBotModeration() {
  const { user } = await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/moderation");
  const [config, queue, decided, log, recent] = await Promise.all([
    getYtConfig(),
    sql<Q[]>`select * from ytbot_mod_queue where status = 'pending' order by created_at desc limit 50`,
    sql<Q[]>`select * from ytbot_mod_queue where status <> 'pending' order by decided_at desc nulls last limit 15`,
    sql<L[]>`select bot_id, action, display_name, reason, actor, ok, error, created_at from ytbot_mod_log order by bot_id desc limit 40`,
    sql<M[]>`select id, channel_id, display_name, text, roles, created_at from ytbot_messages
             where type = 'textMessageEvent' and route is distinct from 'self' and route is distinct from 'backlog' and route is distinct from 'moderated'
             order by created_at desc limit 20`,
  ]);
  const manage = can(user, "ytbot.manage");
  const moderate = can(user, "ytbot.moderate");
  const security = can(user, "ytbot.security");
  const m = config.moderation;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title="Moderation" desc="Clear violations are removed automatically. Uncertain messages wait here for a human. Permanent bans always need Super Admin / Owner approval." />
      <YtTabs active="moderation" counts={{ moderation: queue.length }} />
      <ReadOnly show={!moderate && !manage} />

      <Panel title={`Review queue (${queue.length})`} desc="Needs the bot account to be a moderator in PAVANI's live chat for delete / timeout / ban to work.">
        {queue.length ? (
          <ul className="space-y-3">
            {queue.map((q) => (
              <li key={q.bot_id} className="rounded-xl border border-line bg-void/40 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{q.display_name}</span>
                  <span className={`chip ${q.suggested === "ban" ? "chip-bad" : "chip-warn"}`}>suggested: {q.suggested}</span>
                  <span className="text-xs text-dim">{q.reason}</span>
                  <span className="ml-auto text-xs text-dim">#{q.bot_id} · {fmtIst(q.created_at)}</span>
                </div>
                {q.text ? <p className="mt-1 break-words rounded-lg bg-void/60 px-2 py-1.5">{q.text}</p> : null}
                {q.decision_requested ? (
                  <p className="mt-2 text-xs text-muted">Decision sent — waiting for the bot.</p>
                ) : moderate ? (
                  <ActionForm action={modDecide} className="mt-2">
                    <input type="hidden" name="id" value={q.bot_id} />
                    <div className="flex flex-wrap items-center gap-2">
                      <select name="action" defaultValue={q.suggested} className="select min-h-9 w-40 py-1 text-sm">
                        <option value="delete">Delete message</option>
                        <option value="timeout">Timeout {Math.round(m.timeoutSeconds / 60)}m</option>
                        {security ? <option value="ban">Permanent ban</option> : null}
                      </select>
                      <button name="op" value="approve" className="btn btn-fire btn-sm">Approve</button>
                      <button name="op" value="reject" className="btn btn-ghost btn-sm">Dismiss</button>
                      {q.suggested === "ban" && !security ? <span className="text-xs text-warn">Ban needs Super Admin / Owner</span> : null}
                    </div>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote>Nothing to review. 🎉</EmptyNote>
        )}
      </Panel>

      {moderate ? (
        <Panel title="Recent chat — quick actions" desc="Timeouts run immediately. Ban requests go to the review queue for approval.">
          {recent.length ? (
            <ul className="divide-y divide-line text-sm">
              {recent.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="font-medium">{r.display_name}</span>
                  {r.roles ? <span className="chip">{r.roles}</span> : null}
                  <span className="min-w-0 flex-1 break-words text-muted">{r.text}</span>
                  {r.channel_id ? (
                    <span className="flex gap-1">
                      <ActionButton action={modAction} fields={{ action: "delete", channelId: r.channel_id, messageId: r.id, displayName: r.display_name, reason: "manual" }} confirm="Delete this message?">Delete</ActionButton>
                      <ActionButton action={modAction} fields={{ action: "timeout", channelId: r.channel_id, displayName: r.display_name, seconds: m.timeoutSeconds, reason: "manual" }} confirm={`Timeout ${r.display_name} for ${Math.round(m.timeoutSeconds / 60)} minutes?`}>Timeout</ActionButton>
                      <ActionButton action={modAction} fields={{ action: "ban", channelId: r.channel_id, messageId: r.id, displayName: r.display_name, text: r.text, reason: "ban request" }} className="btn btn-ghost btn-sm text-bad" confirm="Request a permanent ban? It needs Super Admin / Owner approval.">Ban…</ActionButton>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No recent chat.</EmptyNote>
          )}
        </Panel>
      ) : null}

      <Panel title="Rules">
        <ActionForm action={saveModeration} submit={manage ? "Save moderation" : undefined}>
          <fieldset disabled={!manage} className="grid gap-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <Check name="enabled" label="Moderation on" defaultChecked={m.enabled} />
              <Check name="deleteViolations" label="Delete clear violations" defaultChecked={m.deleteViolations} hint="Off = everything goes to the review queue" />
              <Check name="warnInChat" label="Friendly warning in chat" defaultChecked={m.warnInChat} hint="Max once per viewer per 2 min" />
              <Check name="autoTimeout" label="Auto-timeout spammers" defaultChecked={m.autoTimeout} hint="Repeated messages, floods, banned words" />
              <Check name="reviewUncertain" label="Queue uncertain messages" defaultChecked={m.reviewUncertain} hint="Possible scams / self-promo" />
              <Check name="aiAssist" label="AI pre-check uncertain messages" defaultChecked={m.aiAssist} hint="AI never bans; it can only delete or keep" />
              <Check name="blockLinks" label="Block links" defaultChecked={m.blockLinks} />
              <Check name="allowLinksForMembers" label="Members may post links" defaultChecked={m.allowLinksForMembers} />
              <Check name="exemptMembers" label="Members exempt from all rules" defaultChecked={m.exemptMembers} />
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <NumberField name="timeoutSeconds" label="Timeout length (s)" value={m.timeoutSeconds} min={10} max={86400} />
              <NumberField name="capsPercent" label="CAPS limit (%)" value={m.capsPercent} min={30} max={100} />
              <NumberField name="capsMinLength" label="CAPS min letters" value={m.capsMinLength} min={4} max={200} />
              <NumberField name="maxRepeatChars" label="Max repeated chars" value={m.maxRepeatChars} min={4} max={50} />
              <NumberField name="maxEmojis" label="Max emojis" value={m.maxEmojis} min={1} max={200} />
              <NumberField name="maxMessageLength" label="Max length" value={m.maxMessageLength} min={20} max={500} />
              <NumberField name="spamRepeatCount" label="Same message ×" value={m.spamRepeatCount} min={2} max={20} />
              <NumberField name="spamWindowSeconds" label="…within (s)" value={m.spamWindowSeconds} min={5} max={600} />
              <NumberField name="floodMessages" label="Flood: messages" value={m.floodMessages} min={2} max={50} />
              <NumberField name="floodWindowSeconds" label="…within (s)" value={m.floodWindowSeconds} min={2} max={120} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Banned words" hint="One per line. Leetspeak (b4dw0rd) is caught too."><textarea name="bannedWords" defaultValue={m.bannedWords.join("\n")} className="textarea min-h-32" /></Field>
              <Field label="Banned patterns (regex)" hint="Advanced. One per line; no lookarounds."><textarea name="bannedPatterns" defaultValue={m.bannedPatterns.join("\n")} className="textarea min-h-32 font-mono text-xs" /></Field>
              <Field label="Allowed link domains" hint="Links to these are never blocked"><textarea name="allowedDomains" defaultValue={m.allowedDomains.join("\n")} className="textarea min-h-32" /></Field>
            </div>
          </fieldset>
        </ActionForm>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Moderation log">
          {log.length ? (
            <ul className="space-y-1.5 text-sm">
              {log.map((l) => (
                <li key={l.bot_id} className="flex flex-wrap items-baseline gap-2">
                  <span className={`chip ${l.ok ? "" : "chip-bad"}`}>{l.action}</span>
                  <span className="font-medium">{l.display_name ?? "—"}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{l.reason}{l.error ? ` · ${l.error}` : ""}</span>
                  <span className="text-xs text-dim">{l.actor} · {fmtIst(l.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No moderation actions yet.</EmptyNote>
          )}
        </Panel>
        <Panel title="Recent decisions">
          {decided.length ? (
            <ul className="space-y-1.5 text-sm">
              {decided.map((d) => (
                <li key={d.bot_id} className="flex flex-wrap items-baseline gap-2">
                  <StatusChip status={d.status} />
                  <span className="font-medium">{d.display_name}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{d.reason}</span>
                  <span className="text-xs text-dim">{d.decided_by}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No decisions yet.</EmptyNote>
          )}
        </Panel>
      </div>
    </div>
  );
}
