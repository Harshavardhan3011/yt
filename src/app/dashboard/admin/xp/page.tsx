import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { DashHeader, Panel } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { adjustXp, deleteBadge, grantBadge, saveBadge, saveXpConfig } from "@/app/actions/engage";
import { fmtDateTime } from "@/lib/utils";

const XP_LABELS: Record<string, string> = {
  daily_login: "Daily login (once per IST day)", streak_3: "3-day streak bonus", streak_7: "7-day streak bonus", poll_vote: "Poll vote",
  approved_post: "Approved community post", approved_fanart: "Approved fan art", event_participation: "Event participation",
  yt_stream: "YouTube live: first chat in a stream", yt_chat: "YouTube live: per 5 min of chatting", yt_chat_cap: "YouTube live: chat XP cap per day",
};
const XP_DEFAULTS: Record<string, number> = { yt_chat: 2, yt_stream: 10, yt_chat_cap: 40 };
const ICONS = ["award", "flame", "crown", "heart", "shield", "swords", "trophy", "sparkles", "gavel", "gift"];

export default async function XpAdmin({ searchParams }: { searchParams: Promise<{ badge?: string }> }) {
  const sp = await searchParams;
  await requirePerm("xp.manage", "/dashboard/admin/xp");
  const [{ xp, levels }, badges, recent] = await Promise.all([
    getSettings(["xp", "levels"]),
    sql<{ id: string; key: string; name: string; description: string; icon: string; color: string; holders: number }[]>`
      select b.*, (select count(*)::int from user_badges ub where ub.badge_id = b.id) as holders from badges b order by b.name`,
    sql<{ name: string; amount: number; reason: string; note: string | null; created_at: Date; by: string | null }[]>`
      select u.display_name as name, e.amount, e.reason, e.note, e.created_at, g.display_name as by
      from xp_events e join users u on u.id = e.user_id left join users g on g.id = e.granted_by
      where e.reason = 'manual' order by e.created_at desc limit 15`,
  ]);
  const editing = badges.find((b) => b.id === sp.badge);

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Fan progression" title="XP & badges" desc="XP is awarded once per action (enforced in the database) — refreshes and double clicks can't farm it." />
      <Panel title="XP rules & levels">
        <ActionForm action={saveXpConfig} submit="Save XP rules">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Object.entries(XP_LABELS).map(([k, label]) => (
              <Field key={k} label={label}><input name={k} type="number" min={0} defaultValue={xp[k as keyof typeof xp] ?? XP_DEFAULTS[k] ?? 0} className="input" /></Field>
            ))}
          </div>
          <Field label="Levels" hint="One per line: Name | XP needed. First level must be 0.">
            <textarea name="levels" defaultValue={levels.map((l) => `${l.name} | ${l.xp}`).join("\n")} className="textarea min-h-36 font-mono text-sm" />
          </Field>
        </ActionForm>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Manual XP adjustment">
          <ActionForm action={adjustXp} submit="Apply" resetOnSuccess>
            <Field label="User" hint="Email, username or Free Fire UID"><input name="who" required className="input" /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Amount" hint="Negative removes XP"><input name="amount" type="number" required className="input" /></Field>
              <Field label="Reason"><input name="note" required maxLength={200} className="input" /></Field>
            </div>
          </ActionForm>
          {recent.length ? (
            <ul className="mt-5 space-y-1 text-xs text-muted">
              {recent.map((r, i) => <li key={i}>{fmtDateTime(r.created_at)} — <b className="text-text">{r.name}</b> {r.amount > 0 ? "+" : ""}{r.amount} ({r.note}) by {r.by ?? "?"}</li>)}
            </ul>
          ) : null}
        </Panel>
        <Panel title="Give or remove a badge">
          <ActionForm action={grantBadge} submit="Apply" resetOnSuccess>
            <Field label="User" hint="Email, username or Free Fire UID"><input name="who" required className="input" /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Badge">
                <select name="badge_id" className="select">{badges.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              </Field>
              <Field label="Action">
                <select name="op" className="select"><option value="grant">Give</option><option value="revoke">Remove</option></select>
              </Field>
            </div>
          </ActionForm>
        </Panel>
      </div>

      <Panel title="Badges" actions={editing ? <Link href="/dashboard/admin/xp" className="btn btn-ghost btn-sm">New badge</Link> : null}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {badges.map((b) => (
            <div key={b.id} className="flex items-center gap-3 rounded-xl border border-line bg-void/40 p-3">
              <span className="size-8 rounded-lg" style={{ background: b.color }} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{b.name}</div>
                <div className="text-xs text-muted">{b.holders} holder(s) · {b.icon}</div>
              </div>
              <Link href={`?badge=${b.id}`} className="text-xs text-ember-2">Edit</Link>
              <ActionButton action={deleteBadge} fields={{ id: b.id }} className="text-xs text-bad" confirm={`Delete badge “${b.name}”?`}>Delete</ActionButton>
            </div>
          ))}
        </div>
        <div className="mt-6 border-t border-line pt-5">
          <div className="mb-3 font-semibold">{editing ? `Edit ${editing.name}` : "Create badge"}</div>
          <ActionForm key={editing?.id ?? "new"} action={saveBadge} submit="Save badge" resetOnSuccess={!editing}>
            {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="Name"><input name="name" required defaultValue={editing?.name} className="input" /></Field>
              <Field label="Description" className="sm:col-span-2"><input name="description" defaultValue={editing?.description} className="input" /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Icon"><select name="icon" defaultValue={editing?.icon ?? "award"} className="select">{ICONS.map((i) => <option key={i}>{i}</option>)}</select></Field>
                <Field label="Color"><input name="color" type="color" defaultValue={editing?.color ?? "#ff6a1a"} className="input h-11 p-1" /></Field>
              </div>
            </div>
          </ActionForm>
        </div>
      </Panel>
    </div>
  );
}
