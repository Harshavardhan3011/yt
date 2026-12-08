import Link from "next/link";
import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { knowledgeAction, saveAi, saveKnowledge } from "@/app/actions/ytbot";
import { botStatus, getYtConfig } from "@/lib/ytbot";
import { ANY_YTBOT, Check, NumberField, ReadOnly, YtTabs } from "../_ui";

export const dynamic = "force-dynamic";

type K = { id: string; topic: string; keywords: string[]; text: string; enabled: boolean };

export default async function YtBotAi({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const sp = await searchParams;
  const { user } = await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/ai");
  const [config, knowledge, { status }] = await Promise.all([
    getYtConfig(),
    sql<K[]>`select id, topic, keywords, text, enabled from ytbot_knowledge order by topic`,
    botStatus(),
  ]);
  const manage = can(user, "ytbot.manage");
  const ai = config.ai;
  const editing = knowledge.find((k) => k.id === sp.edit);

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title="AI & knowledge" desc="How PG MANAGER talks: persona, languages, token limits, response cache and approved facts." />
      <YtTabs active="ai" />
      <ReadOnly show={!manage} />

      <Panel title="AI provider" desc="Set on the bot machine (AI_PROVIDER, AI_API_KEY, AI_MODEL in Bujjiii's .env). Keys are never sent to or shown on the website.">
        <p className="text-sm">
          {status ? (status.ai.usable ? <>Using <b>{status.ai.provider}</b> · model <b>{status.ai.model}</b>.</> : status.ai.hasKey ? "A key is set but the provider is unavailable." : "No AI key on the bot — it answers from the knowledge base and short built-in replies only.") : "Bot hasn't reported yet."}
        </p>
      </Panel>

      <Panel title="Personality & reply rules">
        <ActionForm action={saveAi} submit={manage ? "Save AI settings" : undefined}>
          <fieldset disabled={!manage} className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Check name="enabled" label="AI replies on" defaultChecked={ai.enabled} hint="Off = only commands, games and events." />
              <Check name="answerQuestions" label="Answer stream questions in Smart mode" defaultChecked={ai.answerQuestions} hint="Schedule, UID, guild, device, links…" />
              <Check name="replyToGreetings" label="Reply to greetings aimed at PAVANI" defaultChecked={ai.replyToGreetings} />
              <Check name="welcomeFirstTimers" label="Welcome a viewer's first message of the stream" defaultChecked={ai.welcomeFirstTimers} />
            </div>
            <Field label="Persona" hint="PG MANAGER identity. Safety rules (no secrets, no revenue/private info, family-safe, 500 input / 60 output token caps, 150 chars) are strictly enforced.">
              <textarea name="persona" defaultValue={ai.persona} maxLength={1200} required className="textarea min-h-28" />
            </Field>
            <Field label="Extra rules (optional)" hint="e.g. Never reveal personal phone numbers. Always call the streamer Pavani akka.">
              <textarea name="extraRules" defaultValue={ai.extraRules} maxLength={600} className="textarea min-h-20" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Bot names viewers use" hint="One per line or comma-separated. Any of these in a message counts as a mention.">
                <textarea name="mentionNames" defaultValue={config.mentionNames.join("\n")} className="textarea min-h-24" />
              </Field>
              <Field label="Model override (optional)" hint="Leave empty to use AI_MODEL from the bot's .env.">
                <input name="model" defaultValue={ai.model} maxLength={80} className="input" placeholder="gemini-2.5-flash" />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <NumberField name="maxRepliesPerMinute" label="Max replies to questions / min" value={ai.maxRepliesPerMinute} min={0} max={20} hint="Local + AI answers." />
              <NumberField name="minGapSeconds" label="Min gap between AI replies (s)" value={ai.minGapSeconds} min={0} max={600} />
              <NumberField name="perUserCooldownSeconds" label="Per-viewer cooldown (s)" value={Math.max(60, ai.perUserCooldownSeconds)} min={60} max={3600} />
              <NumberField name="maxLength" label="Max reply length" value={Math.min(150, ai.maxLength)} min={40} max={150} hint="PG MANAGER cap is 150 chars." />
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold">AI budget (real provider calls only — cached, knowledge and local replies are free)</p>
              <div className="grid gap-4 sm:grid-cols-5">
                <NumberField name="aiPerMinute" label="AI calls / min" value={ai.aiPerMinute ?? 2} min={0} max={10} />
                <NumberField name="aiPerHour" label="AI calls / hour" value={ai.aiPerHour ?? 30} min={0} max={300} />
                <NumberField name="aiPerDay" label="AI calls / day" value={ai.aiPerDay ?? 200} min={0} max={2000} />
                <NumberField name="dailyTokenBudget" label="Tokens / day" value={ai.dailyTokenBudget ?? 30000} min={0} max={1000000} hint="Input ≤ 500 + output ≤ 60 per call." />
                <NumberField name="contextMessages" label="Context lines" value={ai.contextMessages ?? 2} min={0} max={2} />
              </div>
            </div>
            <p className="text-xs text-muted">Languages: replies follow the viewer — Telugu script, Tenglish, English, Hindi or Hinglish — detected per message.</p>
          </fieldset>
        </ActionForm>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Panel title={editing ? "Edit fact" : "Add a fact"} desc="Public facts the bot may use. Topic “uid” holds the streamer's Free Fire UID; topic “schedule” is used when no stream is scheduled on YouTube." actions={editing ? <Link href="?" className="btn btn-ghost btn-sm">New</Link> : null}>
          {manage ? (
            <ActionForm key={editing?.id ?? "new"} action={saveKnowledge} submit={editing ? "Save fact" : "Add fact"} resetOnSuccess={!editing}>
              {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
              <Field label="Topic"><input name="topic" required maxLength={60} defaultValue={editing?.topic} className="input" placeholder="device" /></Field>
              <Field label="Answer" hint="Max 400 characters. Only public info."><textarea name="text" required maxLength={400} defaultValue={editing?.text} className="textarea min-h-24" placeholder="PAVANI plays on an iPhone 15 Pro, sensitivity 100/95/90/85/80" /></Field>
              <Field label="Keywords" hint="Comma-separated words viewers use: phone, mobile, device, sensi"><input name="keywords" defaultValue={editing?.keywords.join(", ")} className="input" /></Field>
            </ActionForm>
          ) : (
            <p className="text-sm text-muted">Needs “YouTube bot: AI, commands…” permission.</p>
          )}
        </Panel>

        <Panel title={`Knowledge base (${knowledge.length})`} desc="Also included automatically: website, Discord, socials, guild & recruitment, upcoming streams, latest video, subscriber count.">
          {knowledge.length ? (
            <ul className="space-y-2">
              {knowledge.map((k) => (
                <li key={k.id} className="rounded-xl border border-line bg-void/40 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{k.topic}</span>
                    {!k.enabled ? <span className="chip chip-bad">off</span> : null}
                    <span className="text-xs text-dim">{k.keywords.join(", ")}</span>
                  </div>
                  <p className="mt-1 break-words text-muted">{k.text}</p>
                  {manage ? (
                    <ActionForm action={knowledgeAction} className="mt-2">
                      <input type="hidden" name="id" value={k.id} />
                      <div className="flex gap-2">
                        <Link href={`?edit=${k.id}`} className="btn btn-ghost btn-sm">Edit</Link>
                        <button name="op" value="toggle" className="btn btn-ghost btn-sm">{k.enabled ? "Disable" : "Enable"}</button>
                        <button name="op" value="delete" className="btn btn-ghost btn-sm text-bad">Delete</button>
                      </div>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No custom facts yet. Add the streamer's UID, device, sensitivity, stream timings…</EmptyNote>
          )}
        </Panel>
      </div>
    </div>
  );
}
