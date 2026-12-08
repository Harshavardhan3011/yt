import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getYtState } from "@/lib/ytbot";
import { DashBreadcrumbs, DashHeader, EmptyNote, Panel, Stat, TableWrap } from "@/components/dash/ui";
import { ANY_YTBOT, YtTabs } from "../_ui";
import { compact, fmtDate, num } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function BotAiUsagePage() {
  await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/usage");

  const [usageRows, analytics] = await Promise.all([
    sql<{ day: string; provider: string; model: string; input_tokens: number; output_tokens: number; cache_hits: number; calls: number }[]>`
      select to_char(day, 'YYYY-MM-DD') as day, provider, model, input_tokens, output_tokens, cache_hits, calls
      from ytbot_ai_usage
      order by day desc, updated_at desc
      limit 60`,
    getYtState<{ quotaHistory?: { day: string; calls: number; units: number; exhausted: number }[] }>("analytics"),
  ]);

  const totalInput = usageRows.reduce((s, r) => s + r.input_tokens, 0);
  const totalOutput = usageRows.reduce((s, r) => s + r.output_tokens, 0);
  const totalCacheHits = usageRows.reduce((s, r) => s + r.cache_hits, 0);
  const totalCalls = usageRows.reduce((s, r) => s + r.calls, 0);

  return (
    <div className="space-y-6">
      <DashBreadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "PG MANAGER", href: "/dashboard/admin/ytbot" }, { label: "AI Usage & Quota" }]} />
      <DashHeader
        eyebrow="PG MANAGER Telemetry"
        title="AI Token Usage & Quota"
        desc="Strict prompt budgets (500 max input tokens, 60 max output tokens, 30-min response cache, 60s user cooldown) tracked per provider/model."
      />
      <YtTabs active="usage" />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="AI Calls Tracked" value={compact(totalCalls)} tone="fire" />
        <Stat label="Input Tokens" value={compact(totalInput)} sub="Max 500 tokens / prompt" />
        <Stat label="Output Tokens" value={compact(totalOutput)} sub="Max 60 tokens / reply" />
        <Stat label="Cache Hits (30m)" value={compact(totalCacheHits)} sub="Zero-cost repeat replies" tone="ok" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Daily AI token consumption">
          {usageRows.length ? (
            <TableWrap>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Provider / Model</th>
                    <th>Calls</th>
                    <th>Cache Hits</th>
                    <th>Input / Output Tokens</th>
                  </tr>
                </thead>
                <tbody>
                  {usageRows.map((u, i) => (
                    <tr key={`${u.day}-${u.model}-${i}`}>
                      <td>{fmtDate(u.day)}</td>
                      <td className="font-mono text-xs">{u.provider} / {u.model}</td>
                      <td className="font-mono">{num(u.calls)}</td>
                      <td className="font-mono text-ok">{num(u.cache_hits)}</td>
                      <td className="font-mono text-xs">{num(u.input_tokens)} in / {num(u.output_tokens)} out</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <EmptyNote>No PG MANAGER AI calls tracked yet today. Telemetry syncs automatically once the bot handles live chat AI triggers.</EmptyNote>
          )}
        </Panel>

        <Panel title="YouTube Data API Quota History">
          {analytics?.quotaHistory?.length ? (
            <TableWrap>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>API Calls</th>
                    <th>Quota Units</th>
                    <th>Exhausted</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.quotaHistory.map((q) => (
                    <tr key={q.day}>
                      <td>{fmtDate(q.day)}</td>
                      <td className="font-mono">{num(q.calls)}</td>
                      <td className="font-mono">{num(q.units)}</td>
                      <td className="font-mono">{q.exhausted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <EmptyNote>No YouTube quota history synced yet.</EmptyNote>
          )}
        </Panel>
      </div>
    </div>
  );
}
