import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { CATEGORIES } from "@/lib/notify";
import { DashHeader, Panel, Stat, StatusChip, EmptyNote } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { broadcastAction, composeBroadcast } from "@/app/actions/engage";
import { compact, fmtDateTime } from "@/lib/utils";
import { DateTimeInput } from "@/components/date-time-input";

type B = { id: string; category: string; title: string; body: string; audience: { type: string }; channels: string[]; status: string; send_at: Date; sent_at: Date | null; is_test: boolean; stats: Record<string, number | string>; by: string | null; dedupe_key: string | null; discord_sent: number; discord_failed: number; discord_pending: number };

export default async function NotificationCenter() {
  await requirePerm("notifications.send", "/dashboard/admin/notifications");
  const [rows, roles, teams, totals] = await Promise.all([
    sql<B[]>`
      select b.id, b.category, b.title, b.body, b.audience, b.channels, b.status, b.send_at, b.sent_at, b.is_test, b.stats, b.dedupe_key, u.display_name as by,
             (select count(*)::int from discord_outbox o where o.broadcast_id = b.id and o.status = 'sent') as discord_sent,
             (select count(*)::int from discord_outbox o where o.broadcast_id = b.id and o.status = 'failed') as discord_failed,
             (select count(*)::int from discord_outbox o where o.broadcast_id = b.id and o.status in ('pending','claimed')) as discord_pending
      from broadcasts b left join users u on u.id = b.created_by order by b.send_at desc limit 60`,
    sql<{ key: string; name: string }[]>`select key, name from roles order by rank desc`,
    sql<{ id: string; name: string }[]>`select id, name from teams where active order by name`,
    sql<{ subs: number; guests: number; users_push: number; sent24: number; outbox: number }[]>`
      select (select count(*)::int from push_subscriptions) as subs,
             (select count(*)::int from push_subscriptions where user_id is null) as guests,
             (select count(distinct user_id)::int from push_subscriptions where user_id is not null) as users_push,
             (select count(*)::int from broadcasts where status = 'sent' and sent_at > now() - interval '24 hours') as sent24,
             (select count(*)::int from discord_outbox where status in ('pending','claimed')) as outbox`.then((r) => r[0]),
  ]);

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Notification control center" title="Notifications" desc="Website inbox, Web Push and the Bujjiii Discord bot. Live, upload and poll alerts are automatic and de-duplicated — use this for manual announcements." />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        <Stat label="Push devices" value={compact(totals.subs)} />
        <Stat label="Signed-in w/ push" value={compact(totals.users_push)} />
        <Stat label="Guest devices" value={compact(totals.guests)} />
        <Stat label="Sent (24h)" value={totals.sent24} />
        <Stat label="Discord queue" value={totals.outbox} tone={totals.outbox > 20 ? "warn" : undefined} />
      </div>

      <Panel title="Compose">
        <ActionForm action={composeBroadcast} submit="Send / schedule" resetOnSuccess>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Category">
              <select name="category" defaultValue="announcement" className="select">
                {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
            <Field label="Title" className="sm:col-span-2"><input name="title" required maxLength={120} className="input" /></Field>
          </div>
          <Field label="Message"><textarea name="body" maxLength={600} className="textarea min-h-24" /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Link" hint="/live, /videos/ID or https://…"><input name="url" className="input" /></Field>
            <Field label="Image (optional)"><input type="file" name="image" accept="image/*" className="text-sm text-muted" /></Field>
            <Field label="Send at (IST)" hint="Empty = now"><DateTimeInput name="send_at" placeholder="Send now" /></Field>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <div className="label mb-2">Audience</div>
              <div className="flex flex-wrap gap-2">
                {[
                  ["all", "Everyone"], ["fans", "Fans"], ["guild", "Guildmates"], ["managers", "Managers & squad leaders"], ["staff", "Staff"], ["roles", "Specific roles ↓"], ["teams", "Specific teams ↓"],
                ].map(([v, l]) => (
                  <label key={v} className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm has-[:checked]:border-ember has-[:checked]:bg-ember/10">
                    <input type="radio" name="audience" value={v} defaultChecked={v === "all"} className="check" /> {l}
                  </label>
                ))}
              </div>
              <details className="mt-3 rounded-lg border border-line p-3 text-sm">
                <summary className="cursor-pointer text-muted">Roles / teams</summary>
                <div className="mt-3 flex flex-wrap gap-3">{roles.map((r) => <label key={r.key} className="flex items-center gap-1.5"><input type="checkbox" name="roles" value={r.key} className="check" /> {r.name}</label>)}</div>
                <div className="mt-3 flex flex-wrap gap-3">{teams.map((t) => <label key={t.id} className="flex items-center gap-1.5"><input type="checkbox" name="teams" value={t.id} className="check" /> {t.name}</label>)}</div>
              </details>
            </div>
            <div>
              <div className="label mb-2">Channels</div>
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" name="channels" value="site" defaultChecked className="check" /> Website inbox</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="channels" value="push" defaultChecked className="check" /> Web Push</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="channels" value="discord" defaultChecked className="check" /> Discord (Bujjiii)</label>
              </div>
              <div className="label mb-2 mt-4">Mode</div>
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-2"><input type="radio" name="mode" value="live" defaultChecked className="check" /> Real send</label>
                <label className="flex items-center gap-2"><input type="radio" name="mode" value="test" className="check" /> Test (only me)</label>
              </div>
            </div>
          </div>
        </ActionForm>
      </Panel>

      <Panel title="History & delivery">
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Notification</th><th>Audience</th><th>When</th><th>Site</th><th>Push ✓/✗</th><th>Discord</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id}>
                    <td className="max-w-72">
                      <div className="truncate font-semibold">{b.title}</div>
                      <div className="text-xs text-muted">{CATEGORIES[b.category as keyof typeof CATEGORIES]?.label ?? b.category}{b.dedupe_key ? " · auto" : b.by ? ` · ${b.by}` : ""}{b.is_test ? " · test" : ""}</div>
                    </td>
                    <td className="text-xs">{b.audience?.type}</td>
                    <td className="text-xs">{fmtDateTime(b.sent_at ?? b.send_at)}</td>
                    <td className="font-mono">{b.stats?.site ?? "—"}</td>
                    <td className="font-mono">{b.stats?.push_ok ?? 0}/{b.stats?.push_fail ?? 0}</td>
                    <td className="text-xs">{b.discord_sent ? `${b.discord_sent} sent` : ""}{b.discord_pending ? ` ${b.discord_pending} queued` : ""}{b.discord_failed ? <span className="text-bad"> {b.discord_failed} failed</span> : ""}{!b.discord_sent && !b.discord_pending && !b.discord_failed ? "—" : ""}</td>
                    <td><StatusChip status={b.status} />{b.status === "failed" && b.stats?.error ? <div className="max-w-40 truncate text-xs text-bad" title={String(b.stats.error)}>{String(b.stats.error)}</div> : null}</td>
                    <td>
                      <div className="flex gap-1">
                        {b.status === "scheduled" ? <ActionButton action={broadcastAction} fields={{ id: b.id, op: "cancel" }} confirm="Cancel this notification?">Cancel</ActionButton> : null}
                        {b.status === "failed" || Number(b.stats?.push_fail) > 0 || b.discord_failed ? <ActionButton action={broadcastAction} fields={{ id: b.id, op: "retry" }}>Retry</ActionButton> : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyNote>No notifications sent yet.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
