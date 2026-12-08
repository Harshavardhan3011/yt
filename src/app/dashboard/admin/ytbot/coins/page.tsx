import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, Stat, TableWrap } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { adjustCoins, saveCoins } from "@/app/actions/ytbot";
import { getYtConfig } from "@/lib/ytbot";
import { compact } from "@/lib/utils";
import { ANY_YTBOT, Check, NumberField, ReadOnly, YtTabs, fmtIst } from "../_ui";

export const dynamic = "force-dynamic";

type V = { channel_id: string; display_name: string; coins: number; lifetime_earned: number; messages: number; streams: number; is_member: boolean; last_seen: Date | null; linked: string | null };
type L = { bot_id: string; display_name: string | null; delta: number; balance_after: number; reason: string; actor: string | null; created_at: Date };

export default async function YtBotCoins({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const { user } = await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/coins");
  const [config, viewers, ledger, totals] = await Promise.all([
    getYtConfig(),
    sql<V[]>`
      select v.channel_id, v.display_name, v.coins::float8 as coins, v.lifetime_earned::float8 as lifetime_earned, v.messages, v.streams, v.is_member, v.last_seen, u.display_name as linked
      from ytbot_viewers v left join ytbot_links l on l.channel_id = v.channel_id left join users u on u.id = l.user_id
      where ${q ? sql`v.display_name ilike ${"%" + q + "%"} or v.channel_id = ${q}` : sql`true`}
      order by v.coins desc, v.lifetime_earned desc limit 50`,
    sql<L[]>`select bot_id, display_name, delta, balance_after::float8 as balance_after, reason, actor, created_at from ytbot_ledger order by bot_id desc limit 40`,
    sql<{ viewers: number; circulating: number; earned: number }[]>`select count(*)::int as viewers, coalesce(sum(coins), 0)::float8 as circulating, coalesce(sum(lifetime_earned), 0)::float8 as earned from ytbot_viewers`.then((r) => r[0]),
  ]);
  const manage = can(user, "ytbot.manage");
  const adjust = can(user, "ytbot.coins");
  const security = can(user, "ytbot.security");
  const c = config.coins;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title={c.name} desc="A just-for-fun chat currency. No monetary value: coins can never be bought, sold, transferred for money or cashed out." />
      <YtTabs active="coins" />
      <ReadOnly show={!manage && !adjust} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Wallets" value={compact(totals.viewers)} />
        <Stat label="In circulation" value={compact(totals.circulating)} sub={c.short} tone="fire" />
        <Stat label="Earned all time" value={compact(totals.earned)} sub={c.short} />
      </div>

      <Panel title="Currency settings">
        <ActionForm action={saveCoins} submit={manage ? "Save currency" : undefined}>
          <fieldset disabled={!manage} className="grid gap-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <Check name="enabled" label="Coins on" defaultChecked={c.enabled} />
              <Check name="giveEnabled" label="Viewers can !give coins to each other" defaultChecked={c.giveEnabled} />
              <Check name="chanceGamesEnabled" label="Chance games (!gamble, !slots, !betflip)" defaultChecked={c.chanceGamesEnabled} hint={security ? "Off by default. Wagering just-for-fun coins on luck." : "Only Super Admin / Owner can turn this on."} />
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="Name"><input name="name" defaultValue={c.name} maxLength={30} className="input" /></Field>
              <Field label="Short name"><input name="short" defaultValue={c.short} maxLength={6} className="input" /></Field>
              <NumberField name="perMessage" label="Per chat message" value={c.perMessage} min={0} max={1000} />
              <NumberField name="messageCooldownSeconds" label="Earn cooldown (s)" value={c.messageCooldownSeconds} min={0} max={3600} />
              <NumberField name="firstMessageBonus" label="First message of stream" value={c.firstMessageBonus} min={0} max={10000} />
              <NumberField name="daily" label="!daily bonus" value={c.daily} min={0} max={100000} />
              <NumberField name="memberMultiplier" label="Member multiplier" value={c.memberMultiplier} min={1} max={10} step={0.5} />
              <NumberField name="superChatBonus" label="Super Chat bonus" value={c.superChatBonus} min={0} max={100000} />
              <NumberField name="newMemberBonus" label="New member / gift bonus" value={c.newMemberBonus} min={0} max={100000} />
              <NumberField name="giveMax" label="Max per !give" value={c.giveMax} min={1} max={1000000} />
              <NumberField name="maxBet" label="Max chance bet" value={c.maxBet} min={1} max={100000} />
            </div>
          </fieldset>
        </ActionForm>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Viewers" actions={
          <form className="flex gap-2">
            <input name="q" defaultValue={q} placeholder="Search name or UC…" className="input min-h-9 w-48 py-1.5 text-sm" />
            <button className="btn btn-ghost btn-sm">Search</button>
          </form>
        }>
          {viewers.length ? (
            <TableWrap>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr><th className="py-2 pr-3">#</th><th className="pr-3">Viewer</th><th className="pr-3 text-right">{c.short}</th><th className="pr-3 text-right">Earned</th><th className="pr-3 text-right">Msgs</th><th>Last seen</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {viewers.map((v, i) => (
                    <tr key={v.channel_id}>
                      <td className="py-2 pr-3 text-muted">{q ? "" : i + 1}</td>
                      <td className="pr-3">
                        <a href={`https://www.youtube.com/channel/${v.channel_id}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">{v.display_name}</a>
                        {v.is_member ? <span className="chip chip-fire ml-1">member</span> : null}
                        {v.linked ? <div className="text-xs text-dim">linked: {v.linked}</div> : null}
                      </td>
                      <td className="pr-3 text-right font-mono">{compact(v.coins)}</td>
                      <td className="pr-3 text-right font-mono text-muted">{compact(v.lifetime_earned)}</td>
                      <td className="pr-3 text-right font-mono text-muted">{v.messages}</td>
                      <td className="text-xs text-dim">{fmtIst(v.last_seen)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <EmptyNote>{q ? "No viewer matches." : "No viewers yet — wallets appear after people chat."}</EmptyNote>
          )}
        </Panel>

        <div className="space-y-6">
          {adjust ? (
            <Panel title="Adjust a balance" desc="Logged in the ledger and the security log.">
              <ActionForm action={adjustCoins} submit="Apply" resetOnSuccess>
                <Field label="Viewer">
                  <select name="channelId" required className="select" defaultValue="">
                    <option value="" disabled>Pick a viewer…</option>
                    {viewers.map((v) => <option key={v.channel_id} value={v.channel_id}>{v.display_name} ({compact(v.coins)})</option>)}
                  </select>
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Amount" hint="Negative to remove"><input name="delta" type="number" required min={-1000000} max={1000000} className="input" /></Field>
                  <Field label="Reason"><input name="reason" maxLength={60} className="input" placeholder="giveaway winner" /></Field>
                </div>
              </ActionForm>
            </Panel>
          ) : null}
          <Panel title="Ledger">
            {ledger.length ? (
              <ul className="max-h-[460px] space-y-1.5 overflow-y-auto text-sm">
                {ledger.map((l) => (
                  <li key={l.bot_id} className="flex items-baseline gap-2">
                    <span className={`w-16 shrink-0 text-right font-mono ${l.delta > 0 ? "text-ok" : "text-bad"}`}>{l.delta > 0 ? "+" : ""}{l.delta}</span>
                    <span className="min-w-0 flex-1 truncate">{l.display_name} · {l.reason}</span>
                    <span className="shrink-0 text-xs text-dim">{fmtIst(l.created_at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyNote>No transactions yet.</EmptyNote>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
