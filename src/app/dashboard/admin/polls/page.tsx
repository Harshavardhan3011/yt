import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, StatusChip } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { pollAction, savePoll } from "@/app/actions/engage";
import { fmtDateTime } from "@/lib/utils";

function istInput(d: Date | null | undefined) {
  return d ? new Date(new Date(d).getTime() + 5.5 * 3600_000).toISOString().slice(0, 16) : "";
}

type Poll = {
  id: string; question: string; description: string; options: { id: string; label: string }[]; multi: boolean; anonymous: boolean; visibility: string;
  team_id: string | null; team: string | null; starts_at: Date; ends_at: Date | null; status: string; created_at: Date; voters: number;
  counts: Record<string, number> | null;
};

export default async function PollsAdmin({ searchParams }: { searchParams: Promise<{ edit?: string; voters?: string }> }) {
  const sp = await searchParams;
  await requirePerm("polls.manage", "/dashboard/admin/polls");
  const [polls, teams] = await Promise.all([
    sql<Poll[]>`
      select p.*, t.name as team,
             (select count(distinct user_id)::int from poll_votes v where v.poll_id = p.id) as voters,
             (select json_object_agg(option_id, n) from (select option_id, count(*)::int as n from poll_votes v where v.poll_id = p.id group by option_id) x) as counts
      from polls p left join teams t on t.id = p.team_id order by p.created_at desc limit 60`,
    sql<{ id: string; name: string }[]>`select id, name from teams where active order by name`,
  ]);
  const editing = polls.find((p) => p.id === sp.edit);
  const voterList = sp.voters
    ? await sql<{ name: string; option_id: string }[]>`
        select u.display_name as name, v.option_id from poll_votes v join users u on u.id = v.user_id join polls p on p.id = v.poll_id
        where v.poll_id = ${sp.voters} and not p.anonymous order by v.created_at`
    : [];

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Engagement" title="Polls" desc="Public, guild-only or squad-only polls. Single or multiple choice, anonymous, scheduled. Voters earn XP once per poll." />
      <Panel title={editing ? `Edit poll` : "Create a poll"} actions={editing ? <Link href="/dashboard/admin/polls" className="btn btn-ghost btn-sm">New poll</Link> : null}>
        <ActionForm key={editing?.id ?? "new"} action={savePoll} submit={editing ? "Save poll" : "Create poll"} resetOnSuccess={!editing}>
          {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
          <Field label="Question"><input name="question" required defaultValue={editing?.question} maxLength={200} className="input" /></Field>
          <Field label="Description (optional)"><input name="description" defaultValue={editing?.description} className="input" /></Field>
          <Field label="Options" hint="One per line, 2–12 options."><textarea name="options" required defaultValue={editing?.options.map((o) => o.label).join("\n")} className="textarea min-h-28" /></Field>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Who can vote">
              <select name="visibility" defaultValue={editing?.visibility ?? "public"} className="select">
                <option value="public">Everyone (signed in)</option>
                <option value="guild">Guild only</option>
                <option value="team">One squad</option>
              </select>
            </Field>
            <Field label="Squad (for squad-only)">
              <select name="team_id" defaultValue={editing?.team_id ?? ""} className="select">
                <option value="">—</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Starts (IST)" hint="Future = scheduled"><input name="starts_at" type="datetime-local" defaultValue={istInput(editing?.starts_at)} className="input" /></Field>
            <Field label="Ends (IST)"><input name="ends_at" type="datetime-local" defaultValue={istInput(editing?.ends_at)} className="input" /></Field>
          </div>
          <div className="flex flex-wrap gap-5 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="multi" defaultChecked={editing?.multi} className="check" /> Multiple choice</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="anonymous" defaultChecked={editing?.anonymous} className="check" /> Anonymous (hide voters)</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="status" value="draft" defaultChecked={editing?.status === "draft"} className="check" /> Save as draft</label>
            {!editing ? <label className="flex items-center gap-2"><input type="checkbox" name="announce" defaultChecked className="check" /> Announce when it opens</label> : null}
          </div>
        </ActionForm>
      </Panel>

      <Panel title="All polls">
        {polls.length ? (
          <div className="space-y-3">
            {polls.map((p) => {
              const total = Object.values(p.counts ?? {}).reduce((a, b) => a + b, 0);
              const upcoming = new Date(p.starts_at) > new Date();
              return (
                <div key={p.id} className="rounded-xl border border-line bg-void/40 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex-1 font-semibold">{p.question}</div>
                    <span className="chip">{p.visibility === "team" ? `squad: ${p.team}` : p.visibility}</span>
                    {p.multi ? <span className="chip">multi</span> : null}
                    {p.anonymous ? <span className="chip">anonymous</span> : null}
                    <StatusChip status={upcoming && p.status === "open" ? "scheduled" : p.status} />
                  </div>
                  <div className="mt-1 text-xs text-muted">
                    {upcoming ? `Opens ${fmtDateTime(p.starts_at)}` : `Opened ${fmtDateTime(p.starts_at)}`}{p.ends_at ? ` · ends ${fmtDateTime(p.ends_at)}` : ""} · {p.voters} voter(s)
                  </div>
                  <div className="mt-3 space-y-1.5">
                    {p.options.map((o) => {
                      const n = p.counts?.[o.id] ?? 0;
                      const pct = total ? Math.round((n / total) * 100) : 0;
                      return (
                        <div key={o.id} className="text-sm">
                          <div className="flex justify-between"><span>{o.label}</span><span className="font-mono text-muted">{n} · {pct}%</span></div>
                          <div className="mt-0.5 h-1.5 rounded-full bg-line"><div className="h-full rounded-full bg-ember" style={{ width: `${pct}%` }} /></div>
                        </div>
                      );
                    })}
                  </div>
                  {sp.voters === p.id && voterList.length ? (
                    <div className="mt-3 flex flex-wrap gap-1 text-xs">{voterList.map((v, i) => <span key={i} className="chip">{v.name} → {p.options.find((o) => o.id === v.option_id)?.label}</span>)}</div>
                  ) : null}
                  <ActionForm action={pollAction} className="mt-3">
                    <input type="hidden" name="id" value={p.id} />
                    <div className="flex flex-wrap gap-2">
                      <Link href={`?edit=${p.id}`} className="btn btn-ghost btn-sm">Edit</Link>
                      {!p.anonymous ? <Link href={`?voters=${p.id}`} className="btn btn-ghost btn-sm">Voters</Link> : null}
                      {p.status === "open" ? <button name="op" value="close" className="btn btn-ghost btn-sm">Close now</button> : <button name="op" value="reopen" className="btn btn-ghost btn-sm">Open</button>}
                      <button name="op" value="delete" className="btn btn-ghost btn-sm text-bad">Delete</button>
                    </div>
                  </ActionForm>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyNote>No polls yet.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
