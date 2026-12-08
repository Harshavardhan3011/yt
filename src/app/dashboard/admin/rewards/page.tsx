import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getFanLevels } from "@/lib/settings";
import { DashHeader, Panel, EmptyNote, StatusChip } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { deleteReward, reviewClaim, saveReward } from "@/app/actions/engage";
import { compact, fmtDateTime } from "@/lib/utils";
import { DateTimeInput } from "@/components/date-time-input";

const istInput = (d: Date | null | undefined) => (d ? new Date(new Date(d).getTime() + 5.5 * 3600_000).toISOString().slice(0, 16) : "");

export default async function RewardsAdmin({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const sp = await searchParams;
  await requirePerm("rewards.manage", "/dashboard/admin/rewards");
  const [rewards, claims, levels] = await Promise.all([
    sql<{ id: string; title: string; description: string; image_url: string | null; min_level_xp: number; min_level_id: string | null; stock: number | null; status: string; publish_at: Date | null; claimed: number }[]>`
      select r.*, (select count(*)::int from reward_claims c where c.reward_id = r.id and c.status <> 'rejected') as claimed from rewards r order by r.created_at desc`,
    sql<{ id: string; reward: string; user: string; email: string | null; ff_uid: string | null; discord: string | null; xp: number; status: string; created_at: Date }[]>`
      select c.id, r.title as reward, u.display_name as user, u.email, u.ff_uid, u.discord_username as discord, u.xp, c.status, c.created_at
      from reward_claims c join rewards r on r.id = c.reward_id join users u on u.id = c.user_id
      order by (c.status = 'pending') desc, c.created_at desc limit 80`,
    getFanLevels(),
  ]);
  const editing = rewards.find((r) => r.id === sp.edit);
  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Fan rewards" title="Rewards & claims" />
      <Panel title="Claims">
        {claims.length ? (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Reward</th><th>Fan</th><th>Contact</th><th>XP</th><th>Claimed</th><th>Status</th><th /></tr></thead>
              <tbody>
                {claims.map((c) => (
                  <tr key={c.id}>
                    <td>{c.reward}</td>
                    <td className="font-semibold">{c.user}</td>
                    <td className="text-xs text-muted">{[c.email, c.discord && `Discord ${c.discord}`, c.ff_uid && `UID ${c.ff_uid}`].filter(Boolean).join(" · ")}</td>
                    <td>{compact(c.xp)}</td>
                    <td className="text-xs">{fmtDateTime(c.created_at)}</td>
                    <td><StatusChip status={c.status} /></td>
                    <td>
                      {c.status === "pending" ? (
                        <div className="flex gap-1">
                          <ActionButton action={reviewClaim} fields={{ id: c.id, decision: "approved" }} className="btn btn-fire btn-sm">Approve</ActionButton>
                          <ActionButton action={reviewClaim} fields={{ id: c.id, decision: "rejected" }}>Reject</ActionButton>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyNote>No claims yet.</EmptyNote>
        )}
      </Panel>

      <Panel title={editing ? `Edit — ${editing.title}` : "New reward"} actions={editing ? <Link href="?" className="btn btn-ghost btn-sm">New</Link> : null}>
        <ActionForm key={editing?.id ?? "new"} action={saveReward} submit="Save reward" resetOnSuccess={!editing}>
          {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Title" className="sm:col-span-2"><input name="title" required defaultValue={editing?.title} className="input" /></Field>
            <Field label="Image"><input type="file" name="image" accept="image/*" className="text-sm text-muted" /></Field>
          </div>
          <Field label="Description"><textarea name="description" defaultValue={editing?.description} className="textarea min-h-20" /></Field>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Level tier (optional)">
              <select name="min_level_id" defaultValue={editing?.min_level_id ?? ""} className="select">
                <option value="">Use XP number</option>
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.min_xp} XP)
                  </option>
                ))}
              </select>
            </Field>
            <Field label="XP required"><input name="min_level_xp" type="number" min={0} defaultValue={editing?.min_level_xp ?? 0} className="input" /></Field>
            <Field label="Stock" hint="Empty = unlimited"><input name="stock" type="number" min={0} defaultValue={editing?.stock ?? ""} className="input" /></Field>
            <Field label="Status">
              <select name="status" defaultValue={editing?.status ?? "published"} className="select">
                {["draft", "scheduled", "published", "unpublished", "archived"].map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Publish at (IST)"><DateTimeInput name="publish_at" defaultValue={istInput(editing?.publish_at)} /></Field>
          </div>
        </ActionForm>
      </Panel>

      <Panel title="All rewards">
        {rewards.length ? (
          <ul className="divide-y divide-line">
            {rewards.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="flex-1">
                  <div className="font-semibold">{r.title}</div>
                  <div className="text-xs text-muted">{compact(r.min_level_xp)} XP · {r.stock === null ? "unlimited" : `${r.claimed}/${r.stock} claimed`}</div>
                </div>
                <StatusChip status={r.status} />
                <Link href={`?edit=${r.id}`} className="btn btn-ghost btn-sm">Edit</Link>
                <ActionButton action={deleteReward} fields={{ id: r.id }} className="btn btn-ghost btn-sm text-bad" confirm="Delete reward and its claims?">Delete</ActionButton>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote>No rewards yet.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
