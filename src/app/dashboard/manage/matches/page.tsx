import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, StatusChip, Tabs } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { deleteMatch, reviewMatch } from "@/app/actions/guild";
import { fmtDateTime } from "@/lib/utils";

type M = {
  id: string; title: string; mode: string; played_at: Date; placement: number | null; won: boolean; points: number; screenshot_url: string | null;
  status: string; note: string | null; team: string | null; by: string | null; created_at: Date;
  players: { user_id: string; ign: string; kills: number; damage: number; headshots: number; assists: number; survival_s: number }[];
};

export default async function MatchReviewPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "pending" } = await searchParams;
  await requirePerm("stats.update", "/dashboard/manage/matches");
  const status = ["pending", "approved", "rejected"].includes(tab) ? tab : "pending";
  const [rows, counts] = await Promise.all([
    sql<M[]>`
      select m.id, m.title, m.mode, m.played_at, m.placement, m.won, m.points, m.screenshot_url, m.status, m.note, m.created_at,
             t.name as team, b.display_name as by,
             coalesce((select json_agg(json_build_object('user_id', mp.user_id, 'ign', coalesce(p.ign, u.display_name), 'kills', mp.kills, 'damage', mp.damage,
                       'headshots', mp.headshots, 'assists', mp.assists, 'survival_s', mp.survival_s))
                       from match_players mp join users u on u.id = mp.user_id left join player_profiles p on p.user_id = u.id where mp.match_id = m.id), '[]') as players
      from matches m left join teams t on t.id = m.team_id left join users b on b.id = m.submitted_by
      where m.status = ${status} order by m.created_at ${status === "pending" ? sql`asc` : sql`desc`} limit 60`,
    sql<{ status: string; n: number }[]>`select status, count(*)::int as n from matches group by status`,
  ]);
  const c = (k: string) => counts.find((x) => x.status === k)?.n ?? 0;

  return (
    <div>
      <DashHeader eyebrow="Manually verified stats" title="Match review" desc="Only approved results count toward player stats, team analytics and the leaderboard. Check the screenshot, correct kills if needed, then approve." />
      <Tabs
        active={status}
        items={[
          { key: "pending", label: "Pending", href: "?tab=pending", count: c("pending") },
          { key: "approved", label: "Approved", href: "?tab=approved", count: c("approved") },
          { key: "rejected", label: "Rejected", href: "?tab=rejected", count: c("rejected") },
        ]}
      />
      {rows.length ? (
        <div className="space-y-4">
          {rows.map((m) => (
            <Panel
              key={m.id}
              title={`${m.team ?? "Personal"} — ${m.title || m.mode}`}
              desc={`${m.mode} · played ${fmtDateTime(m.played_at)} · submitted by ${m.by ?? "?"} ${fmtDateTime(m.created_at)}`}
              actions={<StatusChip status={m.status} />}
            >
              <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
                {m.screenshot_url ? (
                  <a href={m.screenshot_url} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.screenshot_url} alt="Result screenshot" className="w-full rounded-xl border border-line" />
                  </a>
                ) : (
                  <div className="grid aspect-video place-items-center rounded-xl border border-dashed border-line text-xs text-dim">No screenshot</div>
                )}
                <ActionForm action={reviewMatch} className="content-start">
                  <input type="hidden" name="id" value={m.id} />
                  <div className="text-sm">
                    Placement <b>{m.won ? "#1 Booyah" : m.placement ?? "—"}</b> · team points <b>{m.points}</b>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="tbl">
                      <thead><tr><th>Player</th><th>Kills</th><th>Damage</th><th>HS</th><th>Ast</th><th>Surv.</th></tr></thead>
                      <tbody>
                        {m.players.map((p) => (
                          <tr key={p.user_id}>
                            <td>{p.ign}</td>
                            <td>{m.status === "pending" ? <input name={`kills_${p.user_id}`} type="number" min={0} defaultValue={p.kills} className="input min-h-8 w-20 px-2 py-1 text-sm" /> : p.kills}</td>
                            <td>{p.damage}</td><td>{p.headshots}</td><td>{p.assists}</td><td>{Math.round(p.survival_s / 60)}m</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {m.note ? <p className="text-sm text-muted">Note: {m.note}</p> : null}
                  <Field label="Review note (sent to the submitter)"><input name="note" className="input" /></Field>
                  <div className="flex flex-wrap gap-2">
                    {m.status !== "approved" ? <button name="decision" value="approved" className="btn btn-fire btn-sm">Approve</button> : null}
                    {m.status !== "rejected" ? <button name="decision" value="rejected" className="btn btn-ghost btn-sm">Reject</button> : null}
                  </div>
                </ActionForm>
              </div>
              <div className="mt-4 flex justify-end">
                <ActionButton action={deleteMatch} fields={{ id: m.id }} className="btn btn-ghost btn-sm text-bad" confirm="Delete this match permanently?">Delete</ActionButton>
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <EmptyNote>Nothing {status} right now.</EmptyNote>
      )}
    </div>
  );
}
