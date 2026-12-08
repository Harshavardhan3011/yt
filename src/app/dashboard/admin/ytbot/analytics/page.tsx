import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, Stat, TableWrap } from "@/components/dash/ui";
import { getYtState } from "@/lib/ytbot";
import { compact, duration } from "@/lib/utils";
import { ANY_YTBOT, YtTabs, fmtIst } from "../_ui";

export const dynamic = "force-dynamic";

type S = { video_id: string; title: string | null; started_at: Date; ended_at: Date | null; messages: number; bot_messages: number; ai_replies: number; commands: number; unique_chatters: number; coins_awarded: number; moderation_actions: number };
type Analytics = { commandStats: { name: string; uses: number; last_used_at: string | null }[]; quotaHistory: { day: string; units: number; calls: number; exhausted: number }[]; daily: { day: string; metric: string; value: number }[] };

const METRICS: { key: string; label: string }[] = [
  { key: "chat_messages", label: "Chat messages" }, { key: "commands", label: "Commands" }, { key: "ai_replies", label: "AI replies" },
  { key: "games_won", label: "Game rounds won" }, { key: "mod_delete", label: "Messages removed" }, { key: "mod_queued", label: "Sent to review" },
  { key: "super_chats", label: "Super Chats" }, { key: "new_members", label: "New members" },
];

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <div className="h-2 w-full rounded-full bg-line" aria-hidden>
      <div className="h-full rounded-full bg-ember" style={{ width: `${max ? Math.max(2, Math.round((value / max) * 100)) : 0}%` }} />
    </div>
  );
}

export default async function YtBotAnalytics() {
  await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/analytics");
  const [streams, a, outBy] = await Promise.all([
    sql<S[]>`select video_id, title, started_at, ended_at, messages, bot_messages, ai_replies, commands, unique_chatters, coins_awarded::float8 as coins_awarded, moderation_actions
             from ytbot_streams order by started_at desc limit 20`,
    getYtState<Analytics>("analytics"),
    sql<{ source: string; n: number }[]>`select source, count(*)::int as n from ytbot_outgoing where status = 'sent' group by source order by n desc`,
  ]);
  const daily = a?.daily ?? [];
  const days = [...new Set(daily.map((d) => d.day))].sort().slice(-14);
  const val = (day: string, metric: string) => daily.find((d) => d.day === day && d.metric === metric)?.value ?? 0;
  const totals = Object.fromEntries(METRICS.map((m) => [m.key, days.reduce((s, d) => s + val(d, m.key), 0)]));
  const maxMsgs = Math.max(0, ...days.map((d) => val(d, "chat_messages")));
  const cmds = (a?.commandStats ?? []).slice(0, 12);
  const maxCmd = Math.max(0, ...cmds.map((c) => c.uses));
  const quota = (a?.quotaHistory ?? []).slice(0, 14);
  const maxOut = Math.max(0, ...outBy.map((o) => o.n));

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title="Bot analytics" desc="Last 14 days (IST). Numbers come from the bot's own counters." />
      <YtTabs active="analytics" />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {METRICS.slice(0, 4).map((m) => <Stat key={m.key} label={m.label} value={compact(totals[m.key])} sub="last 14 days" />)}
      </div>

      <Panel title="Chat activity per day">
        {days.length ? (
          <TableWrap>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr><th className="py-2 pr-3">Day</th><th className="w-1/3 pr-3">Chat messages</th>{METRICS.slice(1).map((m) => <th key={m.key} className="pr-3 text-right">{m.label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[...days].reverse().map((d) => (
                  <tr key={d}>
                    <td className="py-2 pr-3 font-mono text-xs">{d}</td>
                    <td className="pr-3"><div className="flex items-center gap-2"><Bar value={val(d, "chat_messages")} max={maxMsgs} /><span className="w-12 text-right font-mono">{val(d, "chat_messages")}</span></div></td>
                    {METRICS.slice(1).map((m) => <td key={m.key} className="pr-3 text-right font-mono">{val(d, m.key)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <EmptyNote>No activity recorded yet.</EmptyNote>
        )}
      </Panel>

      <Panel title="Streams">
        {streams.length ? (
          <TableWrap>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr><th className="py-2 pr-3">Stream</th><th className="pr-3 text-right">Length</th><th className="pr-3 text-right">Chatters</th><th className="pr-3 text-right">Messages</th><th className="pr-3 text-right">Bot msgs</th><th className="pr-3 text-right">AI</th><th className="pr-3 text-right">Commands</th><th className="pr-3 text-right">Coins</th><th className="text-right">Mod</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {streams.map((s) => (
                  <tr key={s.video_id}>
                    <td className="py-2 pr-3"><a href={`https://youtu.be/${s.video_id}`} target="_blank" rel="noreferrer" className="hover:underline">{s.title || s.video_id}</a><div className="text-xs text-dim">{fmtIst(s.started_at)}</div></td>
                    <td className="pr-3 text-right">{s.ended_at ? duration((new Date(s.ended_at).getTime() - new Date(s.started_at).getTime()) / 1000) : <span className="chip chip-ok">live</span>}</td>
                    <td className="pr-3 text-right font-mono">{s.unique_chatters}</td>
                    <td className="pr-3 text-right font-mono">{s.messages}</td>
                    <td className="pr-3 text-right font-mono">{s.bot_messages}</td>
                    <td className="pr-3 text-right font-mono">{s.ai_replies}</td>
                    <td className="pr-3 text-right font-mono">{s.commands}</td>
                    <td className="pr-3 text-right font-mono">{compact(s.coins_awarded)}</td>
                    <td className="text-right font-mono">{s.moderation_actions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <EmptyNote>No streams yet.</EmptyNote>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Top commands">
          {cmds.length ? (
            <ul className="space-y-2 text-sm">{cmds.map((c) => <li key={c.name}><div className="flex justify-between"><span className="font-mono">!{c.name}</span><span className="font-mono text-muted">{c.uses}</span></div><Bar value={c.uses} max={maxCmd} /></li>)}</ul>
          ) : <EmptyNote>No commands used yet.</EmptyNote>}
        </Panel>
        <Panel title="Bot messages by source">
          {outBy.length ? (
            <ul className="space-y-2 text-sm">{outBy.map((o) => <li key={o.source}><div className="flex justify-between"><span>{o.source}</span><span className="font-mono text-muted">{o.n}</span></div><Bar value={o.n} max={maxOut} /></li>)}</ul>
          ) : <EmptyNote>Nothing sent yet.</EmptyNote>}
        </Panel>
        <Panel title="API quota per day" desc="Units used (resets midnight Pacific).">
          {quota.length ? (
            <ul className="space-y-1.5 text-sm">{quota.map((q) => <li key={q.day} className="flex justify-between"><span className="font-mono text-xs">{q.day}</span><span className={`font-mono ${q.exhausted ? "text-bad" : "text-muted"}`}>{compact(q.units)} · {q.calls} calls{q.exhausted ? " · exhausted" : ""}</span></li>)}</ul>
          ) : <EmptyNote>No API calls yet.</EmptyNote>}
        </Panel>
      </div>
    </div>
  );
}
