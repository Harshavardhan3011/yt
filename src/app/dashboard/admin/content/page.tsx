import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { CMS_KINDS, CONTENT_STATUSES } from "@/lib/cms";
import type { ContentItem } from "@/lib/data";
import { DashHeader, Panel, EmptyNote, StatusChip, Tabs } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { deleteContent, saveContent, setContentStatus } from "@/app/actions/admin";
import { fmtDateTime } from "@/lib/utils";
import { DateTimeInput } from "@/components/date-time-input";

/** "2026-12-07T18:30" in IST for datetime-local inputs. */
function istInput(d: Date | string | null | undefined, dateOnly = false) {
  if (!d) return "";
  const t = new Date(new Date(d).getTime() + 5.5 * 3600_000).toISOString();
  return dateOnly ? t.slice(0, 10) : t.slice(0, 16);
}

export default async function ContentAdmin({ searchParams }: { searchParams: Promise<{ kind?: string; edit?: string; status?: string }> }) {
  const sp = await searchParams;
  await requirePerm("content.manage", "/dashboard/admin/content");
  const kind = CMS_KINDS.find((k) => k.key === sp.kind) ?? CMS_KINDS[0];
  const [items, counts] = await Promise.all([
    sql<ContentItem[]>`
      select id, kind, title, body, media_url, data, status, visibility, pinned, sort, publish_at, created_at, team_id from content_items
      where kind = ${kind.key} ${sp.status ? sql`and status = ${sp.status}` : sql``}
      order by pinned desc, sort, created_at desc limit 200`,
    sql<{ kind: string; n: number }[]>`select kind, count(*)::int as n from content_items group by kind`,
  ]);
  const editing = sp.edit && sp.edit !== "new" ? items.find((i) => i.id === sp.edit) ?? null : null;
  const showForm = sp.edit === "new" || !!editing;
  const base = `/dashboard/admin/content?kind=${kind.key}`;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="CMS" title="Website content" desc="Draft, schedule, publish, unpublish or archive anything on the public site. Changes go live instantly — no rebuild.">
        <Link href={`${base}&edit=new`} className="btn btn-fire btn-sm">New {kind.label.replace(/s$/, "").toLowerCase()}</Link>
        <Link href="/dashboard/admin/settings?tab=creator" className="btn btn-ghost btn-sm">Creator profile & socials</Link>
      </DashHeader>
      <Tabs active={kind.key} items={CMS_KINDS.map((k) => ({ key: k.key, label: k.label, href: `/dashboard/admin/content?kind=${k.key}`, count: counts.find((c) => c.kind === k.key)?.n }))} />

      {showForm ? (
        <Panel title={editing ? `Edit — ${editing.title}` : `New — ${kind.label}`} desc={kind.desc} actions={<Link href={base} className="btn btn-ghost btn-sm">Close</Link>}>
          <ActionForm key={editing?.id ?? "new"} action={saveContent} submit="Save" resetOnSuccess={!editing}>
            <input type="hidden" name="kind" value={kind.key} />
            {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Title" className="sm:col-span-2"><input name="title" defaultValue={editing?.title} required={kind.key !== "legal"} className="input" /></Field>
              <Field label="Visibility">
                <select name="visibility" defaultValue={editing?.visibility ?? "public"} className="select">
                  <option value="public">Public</option>
                  <option value="fans">Signed-in fans</option>
                  <option value="guild">Guild only</option>
                  <option value="staff">Staff only</option>
                </select>
              </Field>
            </div>
            {kind.fields.length ? (
              <div className="grid gap-4 sm:grid-cols-3">
                {kind.fields.map((f) => {
                  const v = editing?.data?.[f.key] as string | undefined;
                  return (
                    <Field key={f.key} label={f.label} hint={f.hint}>
                      {f.type === "select" ? (
                        <select name={`data_${f.key}`} defaultValue={v ?? f.options?.[0]} className="select">
                          {f.options?.map((o) => <option key={o}>{o}</option>)}
                        </select>
                      ) : f.type === "datetime" || f.type === "date" ? (
                        <DateTimeInput name={`data_${f.key}`} mode={f.type === "date" ? "date" : "datetime"} defaultValue={f.type === "datetime" ? istInput(v) : v ? String(v).slice(0, 10) : ""} />
                      ) : (
                        <input
                          name={`data_${f.key}`}
                          type={f.type === "url" ? "url" : "text"}
                          defaultValue={v ?? ""}
                          className="input"
                        />
                      )}
                    </Field>
                  );
                })}
              </div>
            ) : null}
            {kind.body ? <Field label={kind.body}><textarea name="body" defaultValue={editing?.body} className="textarea min-h-40" /></Field> : null}
            {kind.media ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={kind.media === "file" ? "File (PDF / image)" : "Image / video"}>
                  <input type="file" name="media" accept={kind.media === "file" ? "application/pdf,image/*" : "image/*,video/mp4,video/webm"} className="text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-ember file:px-3 file:py-1.5 file:font-semibold file:text-black" />
                </Field>
                <Field label="…or media URL"><input name="media_url_text" type="url" defaultValue={editing?.media_url ?? ""} className="input" /></Field>
              </div>
            ) : null}
            {editing?.media_url ? (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {/\.(png|jpe?g|webp|gif|avif)$/i.test(editing.media_url) ? <img src={editing.media_url} alt="" className="h-16 rounded-lg" /> : <a href={editing.media_url} target="_blank" rel="noopener noreferrer" className="text-sm text-ember-2">Current file</a>}
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="remove_media" className="check" /> Remove</label>
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="Status">
                <select name="status" defaultValue={editing?.status ?? "published"} className="select">
                  {CONTENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Publish at (IST, for scheduled)"><DateTimeInput name="publish_at" defaultValue={istInput(editing?.publish_at)} /></Field>
              <Field label="Sort order"><input name="sort" type="number" defaultValue={editing?.sort ?? 0} className="input" /></Field>
              <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" name="pinned" defaultChecked={editing?.pinned} className="check" /> Pinned</label>
            </div>
          </ActionForm>
        </Panel>
      ) : null}

      <Panel
        title={kind.label}
        desc={kind.desc}
        actions={
          <div className="flex flex-wrap gap-1 text-xs">
            {["", ...CONTENT_STATUSES].map((s) => (
              <Link key={s} href={`${base}${s ? `&status=${s}` : ""}`} className={(sp.status ?? "") === s ? "chip chip-fire" : "chip"}>{s || "all"}</Link>
            ))}
            <a href={kind.publicPath} target="_blank" className="chip">view page ↗</a>
          </div>
        }
      >
        {items.length ? (
          <ul className="divide-y divide-line">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 py-3">
                {i.media_url && /\.(png|jpe?g|webp|gif|avif)$/i.test(i.media_url) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={i.media_url} alt="" className="h-12 w-20 rounded-lg object-cover" />
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{i.pinned ? "📌 " : ""}{i.title || "(untitled)"}</div>
                  <div className="text-xs text-muted">
                    {i.visibility} · created {fmtDateTime(i.created_at)}
                    {i.status === "scheduled" && i.publish_at ? ` · goes live ${fmtDateTime(i.publish_at)}` : ""}
                    {Object.entries(i.data ?? {}).length ? ` · ${Object.entries(i.data).map(([k, v]) => `${k}: ${String(v).slice(0, 24)}`).join(", ")}` : ""}
                  </div>
                </div>
                <StatusChip status={i.status} />
                <Link href={`${base}&edit=${i.id}`} className="btn btn-ghost btn-sm">Edit</Link>
                {i.status !== "published" ? (
                  <ActionButton action={setContentStatus} fields={{ id: i.id, status: "published" }}>Publish</ActionButton>
                ) : (
                  <ActionButton action={setContentStatus} fields={{ id: i.id, status: "unpublished" }}>Unpublish</ActionButton>
                )}
                {i.status !== "archived" ? <ActionButton action={setContentStatus} fields={{ id: i.id, status: "archived" }}>Archive</ActionButton> : null}
                <ActionButton action={deleteContent} fields={{ id: i.id }} className="btn btn-ghost btn-sm text-bad" confirm="Delete permanently?">Delete</ActionButton>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote>No {kind.label.toLowerCase()} yet.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
