import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { DashHeader, Panel, EmptyNote, StatusChip, Tabs } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { announceEvent, deleteEvent, eventEntryAction, saveEvent } from "@/app/actions/engage";
import { fmtDateTime } from "@/lib/utils";
import { DateTimeInput } from "@/components/date-time-input";

const istInput = (d: Date | null | undefined) => (d ? new Date(new Date(d).getTime() + 5.5 * 3600_000).toISOString().slice(0, 16) : "");
const KINDS = [
  { key: "giveaway", label: "Giveaways", topic: "giveaways", flag: "giveaways" },
  { key: "tournament", label: "Tournaments", topic: "tournaments", flag: "tournaments" },
  { key: "scrim", label: "Scrims", topic: "scrims", flag: "scrims" },
] as const;

type Ev = { id: string; kind: string; title: string; description: string; banner_url: string | null; rules: string; prizes: string; eligibility: string; event_at: Date | null; status: string; publish_at: Date | null; registrations_open: boolean; entries: number };

export default async function EventsAdmin({ searchParams }: { searchParams: Promise<{ kind?: string; edit?: string; entries?: string }> }) {
  const sp = await searchParams;
  await requirePerm("events.manage", "/dashboard/admin/events");
  const k = KINDS.find((x) => x.key === sp.kind) ?? KINDS[0];
  const [features, events, subs] = await Promise.all([
    getSetting("features"),
    sql<Ev[]>`select e.*, (select count(*)::int from event_entries x where x.event_id = e.id) as entries from events e where kind = ${k.key} order by created_at desc`,
    sql<{ topic: string; n: number }[]>`select topic, count(*)::int as n from notify_me group by topic`,
  ]);
  const editing = events.find((e) => e.id === sp.edit);
  const entries = sp.entries
    ? await sql<{ id: string; name: string | null; ff_uid: string | null; team: string | null; status: string; created_at: Date }[]>`
        select x.id, u.display_name as name, u.ff_uid, t.name as team, x.status, x.created_at
        from event_entries x left join users u on u.id = x.user_id left join teams t on t.id = x.team_id where x.event_id = ${sp.entries} order by x.created_at`
    : [];
  const live = features[k.flag];

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Coming-soon modules" title="Giveaways & events" desc="These modules show as “Coming soon” with a Notify-me button until you switch them on in Site settings. Prepare everything here in advance." />
      <Tabs active={k.key} items={KINDS.map((x) => ({ key: x.key, label: x.label, href: `?kind=${x.key}` }))} />
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel/60 px-4 py-3 text-sm">
        Module status: {live ? <span className="chip chip-ok">live</span> : <span className="chip chip-warn">coming soon</span>}
        <span className="text-muted">· {subs.find((s) => s.topic === k.topic)?.n ?? 0} people tapped “Notify me”</span>
        <Link href="/dashboard/admin/settings" className="ml-auto text-ember-2">Toggle in settings</Link>
      </div>

      <Panel title={editing ? `Edit — ${editing.title}` : `New ${k.key}`} actions={editing ? <Link href={`?kind=${k.key}`} className="btn btn-ghost btn-sm">New</Link> : null}>
        <ActionForm key={editing?.id ?? "new"} action={saveEvent} submit="Save" resetOnSuccess={!editing}>
          <input type="hidden" name="kind" value={k.key} />
          {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Title" className="sm:col-span-2"><input name="title" required defaultValue={editing?.title} className="input" /></Field>
            <Field label="Banner"><input type="file" name="banner" accept="image/*" className="text-sm text-muted" /></Field>
          </div>
          <Field label="Description"><textarea name="description" defaultValue={editing?.description} className="textarea min-h-24" /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Prizes"><textarea name="prizes" defaultValue={editing?.prizes} className="textarea min-h-20" /></Field>
            <Field label="Eligibility"><textarea name="eligibility" defaultValue={editing?.eligibility} className="textarea min-h-20" /></Field>
            <Field label="Rules"><textarea name="rules" defaultValue={editing?.rules} className="textarea min-h-20" /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Event date (IST)"><DateTimeInput name="event_at" defaultValue={istInput(editing?.event_at)} /></Field>
            <Field label="Status">
              <select name="status" defaultValue={editing?.status ?? "draft"} className="select">
                {["draft", "scheduled", "published", "unpublished", "archived"].map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Publish at (IST)"><DateTimeInput name="publish_at" defaultValue={istInput(editing?.publish_at)} /></Field>
            <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" name="registrations_open" defaultChecked={editing?.registrations_open} className="check" /> Registrations open</label>
          </div>
        </ActionForm>
      </Panel>

      <Panel title={k.label}>
        {events.length ? (
          <div className="space-y-3">
            {events.map((e) => (
              <div key={e.id} className="rounded-xl border border-line bg-void/40 p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1">
                    <div className="font-semibold">{e.title}</div>
                    <div className="text-xs text-muted">{e.event_at ? fmtDateTime(e.event_at) : "No date"} · {e.entries} entr{e.entries === 1 ? "y" : "ies"} · registrations {e.registrations_open ? "open" : "closed"}</div>
                  </div>
                  <StatusChip status={e.status} />
                  <Link href={`?kind=${k.key}&edit=${e.id}`} className="btn btn-ghost btn-sm">Edit</Link>
                  <Link href={`?kind=${k.key}&entries=${e.id}`} className="btn btn-ghost btn-sm">Entries</Link>
                  <ActionButton action={deleteEvent} fields={{ id: e.id }} className="btn btn-ghost btn-sm text-bad" confirm="Delete this event and its entries?">Delete</ActionButton>
                </div>
                <ActionForm action={announceEvent} className="mt-3 flex flex-wrap items-center gap-3" submit="Send announcement" submitClass="btn btn-ghost btn-sm" confirm="Send this announcement now?">
                  <input type="hidden" name="id" value={e.id} />
                  <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="everyone" className="check" /> Everyone (otherwise only “Notify me” subscribers)</label>
                </ActionForm>
                {sp.entries === e.id ? (
                  entries.length ? (
                    <div className="mt-3 overflow-x-auto">
                    <table className="tbl">
                      <tbody>
                        {entries.map((x) => (
                          <tr key={x.id}>
                            <td>{x.team ?? x.name}{x.ff_uid ? <span className="text-xs text-muted"> · UID {x.ff_uid}</span> : null}</td>
                            <td className="text-xs">{fmtDateTime(x.created_at)}</td>
                            <td><StatusChip status={x.status} /></td>
                            <td>
                              <div className="flex gap-1">
                                <ActionButton action={eventEntryAction} fields={{ id: x.id, status: "approved" }}>Approve</ActionButton>
                                <ActionButton action={eventEntryAction} fields={{ id: x.id, status: "winner" }} className="btn btn-fire btn-sm">Winner</ActionButton>
                                <ActionButton action={eventEntryAction} fields={{ id: x.id, status: "rejected" }}>Reject</ActionButton>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-muted">No entries yet.</p>
                  )
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <EmptyNote>Nothing prepared yet.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
