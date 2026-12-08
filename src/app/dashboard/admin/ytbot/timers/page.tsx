import Link from "next/link";
import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { saveEvents, saveTimer, timerAction } from "@/app/actions/ytbot";
import { getYtConfig } from "@/lib/ytbot";
import { ANY_YTBOT, NumberField, ReadOnly, YtTabs } from "../_ui";

export const dynamic = "force-dynamic";

type T = { id: string; name: string; messages: string[]; interval_minutes: number; min_chat_lines: number; enabled: boolean };

const EVENTS: { key: "superChat" | "superSticker" | "newMember" | "milestone" | "gifting" | "streamStart"; label: string; vars: string }[] = [
  { key: "streamStart", label: "Stream start (bot joins chat)", vars: "{coinName}" },
  { key: "superChat", label: "Super Chat", vars: "{user} {amount}" },
  { key: "superSticker", label: "Super Sticker", vars: "{user} {amount}" },
  { key: "newMember", label: "New member", vars: "{user} {level}" },
  { key: "milestone", label: "Membership milestone", vars: "{user} {months}" },
  { key: "gifting", label: "Gifted memberships", vars: "{user} {count}" },
];

export default async function YtBotTimers({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const sp = await searchParams;
  const { user } = await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/timers");
  const [config, timers] = await Promise.all([getYtConfig(), sql<T[]>`select id, name, messages, interval_minutes, min_chat_lines, enabled from ytbot_timers order by sort, name`]);
  const manage = can(user, "ytbot.manage");
  const editing = timers.find((t) => t.id === sp.edit);

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title="Timers & events" desc="Timed messages post only while live, after their interval AND enough chat activity — a quiet chat is never spammed." />
      <YtTabs active="timers" />
      <ReadOnly show={!manage} />

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        {manage ? (
          <Panel title={editing ? `Edit “${editing.name}”` : "Add a timer"} actions={editing ? <Link href="?" className="btn btn-ghost btn-sm">New timer</Link> : null}>
            <ActionForm key={editing?.id ?? "new"} action={saveTimer} submit={editing ? "Save timer" : "Add timer"} resetOnSuccess={!editing}>
              {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
              <Field label="Name"><input name="name" required maxLength={60} defaultValue={editing?.name} className="input" /></Field>
              <Field label="Messages" hint="One per line (max 10, 200 chars each). They rotate. Variables: {discord} {website} {coinName} {uptime} {time}">
                <textarea name="messages" required defaultValue={editing?.messages.join("\n")} className="textarea min-h-28" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumberField name="intervalMinutes" label="Every (minutes)" value={editing?.interval_minutes ?? 20} min={2} max={720} />
                <NumberField name="minChatLines" label="Min chat messages since last" value={editing?.min_chat_lines ?? 10} min={0} max={1000} />
              </div>
            </ActionForm>
          </Panel>
        ) : null}

        <Panel title={`Timers (${timers.length})`}>
          {timers.length ? (
            <ul className="space-y-2">
              {timers.map((t) => (
                <li key={t.id} className={`rounded-xl border border-line bg-void/40 p-3 text-sm ${t.enabled ? "" : "opacity-55"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{t.name}</span>
                    <span className="chip">every {t.interval_minutes}m</span>
                    <span className="chip">≥ {t.min_chat_lines} msgs</span>
                    {!t.enabled ? <span className="chip chip-bad">off</span> : null}
                  </div>
                  <ul className="mt-1 list-disc pl-5 text-muted">{t.messages.map((m, i) => <li key={i} className="break-words">{m}</li>)}</ul>
                  {manage ? (
                    <ActionForm action={timerAction} className="mt-2">
                      <input type="hidden" name="id" value={t.id} />
                      <div className="flex gap-2">
                        <Link href={`?edit=${t.id}`} className="btn btn-ghost btn-sm">Edit</Link>
                        <button name="op" value="toggle" className="btn btn-ghost btn-sm">{t.enabled ? "Disable" : "Enable"}</button>
                        <button name="op" value="delete" className="btn btn-ghost btn-sm text-bad">Delete</button>
                      </div>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No timers.</EmptyNote>
          )}
        </Panel>
      </div>

      <Panel title="Event messages" desc="Said automatically for YouTube events (not in Commands-only, Moderation-only or Silent modes). Leave empty to stay quiet.">
        <ActionForm action={saveEvents} submit={manage ? "Save event messages" : undefined}>
          <fieldset disabled={!manage} className="grid gap-4 sm:grid-cols-2">
            {EVENTS.map((e) => (
              <Field key={e.key} label={e.label} hint={`Variables: ${e.vars}`}>
                <input name={e.key} defaultValue={config.events[e.key]} maxLength={200} className="input" />
              </Field>
            ))}
          </fieldset>
        </ActionForm>
      </Panel>
    </div>
  );
}
