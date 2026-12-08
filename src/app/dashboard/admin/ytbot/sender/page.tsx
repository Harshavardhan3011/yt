import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, StatusChip } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { cancelAction, sendChat } from "@/app/actions/ytbot";
import { botStatus } from "@/lib/ytbot";
import { ANY_YTBOT, Check, YtTabs, fmtIst } from "../_ui";
import { DateTimeInput } from "@/components/date-time-input";

export const dynamic = "force-dynamic";

type A = { id: string; payload: { text?: string }; status: string; error: string | null; run_after: Date; done_at: Date | null; by: string | null };
type O = { bot_id: string; text: string; source: string; status: string; error: string | null; created_at: Date; sent_at: Date | null };

export default async function YtBotSender() {
  const { user } = await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/sender");
  const [{ status, online }, mine, out] = await Promise.all([
    botStatus(),
    sql<A[]>`select a.id, a.payload, a.status, a.error, a.run_after, a.done_at, u.display_name as by
             from ytbot_actions a left join users u on u.id = a.created_by
             where a.type = 'send_message' order by (a.status = 'pending') desc, a.run_after desc limit 30`,
    sql<O[]>`select bot_id, text, source, status, error, created_at, sent_at from ytbot_outgoing order by bot_id desc limit 50`,
  ]);
  const send = can(user, "ytbot.send");
  const live = online && status?.live;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title="Message sender" desc="Post to PAVANI's live chat as Bujjiii — right now or at a scheduled time (IST). Manual messages jump ahead of everything else in the queue." />
      <YtTabs active="sender" />

      {send ? (
        <Panel title="New message" desc={live ? `Connected to: ${status!.live!.title}` : "The bot isn't connected to a live chat right now. Messages sent now will fail; scheduled ones go out at their time if PAVANI is live then."}>
          <ActionForm action={sendChat} submit="Send" resetOnSuccess>
            <Field label="Message" hint="Max 200 characters (YouTube limit). Links are replaced with [link] unless allowed below.">
              <textarea name="text" required maxLength={200} className="textarea min-h-24" placeholder="Next game in 2 minutes! Get ready 🔥" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Schedule (IST, optional)" hint="Empty = send now"><DateTimeInput name="at" placeholder="Send now" /></Field>
              <div className="pt-6"><Check name="allowLinks" label="Allow links in this message" /></div>
            </div>
          </ActionForm>
        </Panel>
      ) : (
        <p className="rounded-xl border border-line-2 bg-void/40 px-4 py-2.5 text-sm text-muted">Sending needs the “YouTube bot: send messages” permission.</p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Manual & scheduled">
          {mine.length ? (
            <ul className="space-y-2 text-sm">
              {mine.map((a) => (
                <li key={a.id} className="flex items-start gap-2">
                  <StatusChip status={a.status === "done" ? "sent" : a.status === "pending" && new Date(a.run_after) > new Date() ? "scheduled" : a.status} />
                  <div className="min-w-0 flex-1">
                    <div className="break-words">{a.payload?.text}</div>
                    <div className="text-xs text-dim">{a.by ?? "—"} · {a.status === "pending" ? `at ${fmtIst(a.run_after)}` : fmtIst(a.done_at ?? a.run_after)}{a.error ? ` · ${a.error}` : ""}</div>
                  </div>
                  {a.status === "pending" && send ? <ActionButton action={cancelAction} fields={{ id: a.id }}>Cancel</ActionButton> : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No manual messages yet.</EmptyNote>
          )}
        </Panel>
        <Panel title="Everything the bot posted" desc="Includes command replies, AI, timers, games and events.">
          {out.length ? (
            <ul className="max-h-[560px] space-y-2 overflow-y-auto text-sm">
              {out.map((o) => (
                <li key={o.bot_id} className="flex items-start gap-2">
                  <StatusChip status={o.status} />
                  <div className="min-w-0 flex-1">
                    <div className="break-words">{o.text}</div>
                    <div className="text-xs text-dim">{o.source} · {fmtIst(o.sent_at ?? o.created_at)}{o.error ? ` · ${o.error}` : ""}</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>Nothing posted yet.</EmptyNote>
          )}
        </Panel>
      </div>
    </div>
  );
}
