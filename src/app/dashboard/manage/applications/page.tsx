import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, StatusChip, Tabs } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { reviewApplication } from "@/app/actions/guild";
import { fmtDateTime } from "@/lib/utils";

const TABS = [
  { key: "new", label: "New", statuses: ["submitted", "pending", "info_requested"] },
  { key: "trial", label: "Trial", statuses: ["trial"] },
  { key: "accepted", label: "Accepted", statuses: ["accepted"] },
  { key: "rejected", label: "Rejected", statuses: ["rejected"] },
];

type App = {
  id: string; player_name: string; ign: string; ff_uid: string; ff_level: number; current_rank: string; highest_rank: string | null; game_roles: string[];
  play_style: string; experience: string | null; discord_username: string | null; screenshot_url: string | null; reason: string; contact_email: string | null;
  status: string; decision_note: string | null; created_at: Date; updated_at: Date; user_id: string | null; reviewer: string | null; uid_taken: boolean;
};

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "new" } = await searchParams;
  await requirePerm(["guild.manage", "guild.members"], "/dashboard/manage/applications");
  const t = TABS.find((x) => x.key === tab) ?? TABS[0];
  const [apps, counts] = await Promise.all([
    sql<App[]>`
      select a.*, r.display_name as reviewer, exists(select 1 from users u where u.ff_uid = a.ff_uid and u.id is distinct from a.user_id) as uid_taken
      from applications a left join users r on r.id = a.reviewed_by
      where a.status = any(${t.statuses}) order by a.created_at ${tab === "new" ? sql`asc` : sql`desc`} limit 100`,
    sql<{ status: string; n: number }[]>`select status, count(*)::int as n from applications group by status`,
  ]);
  const count = (st: string[]) => counts.filter((c) => st.includes(c.status)).reduce((a, b) => a + b.n, 0);

  return (
    <div>
      <DashHeader eyebrow="Guild recruitment" title="Applications" desc="Submitted → Pending → Trial → Accepted / Rejected. Accepting creates the guildmate's UID login automatically." />
      <Tabs active={t.key} items={TABS.map((x) => ({ key: x.key, label: x.label, href: `/dashboard/manage/applications?tab=${x.key}`, count: count(x.statuses) }))} />
      {apps.length ? (
        <div className="space-y-4">
          {apps.map((a) => (
            <Panel key={a.id} title={`${a.ign} — ${a.player_name}`} actions={<StatusChip status={a.status} />} desc={`Applied ${fmtDateTime(a.created_at)}${a.reviewer ? ` · last reviewed by ${a.reviewer}` : ""}`}>
              <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
                <div className="space-y-4">
                  <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                    <div><dt className="text-xs text-muted">UID</dt><dd className="font-mono">{a.ff_uid} {a.uid_taken ? <span className="chip chip-bad">in use</span> : null}</dd></div>
                    <div><dt className="text-xs text-muted">Level</dt><dd>{a.ff_level}</dd></div>
                    <div><dt className="text-xs text-muted">Rank</dt><dd>{a.current_rank}{a.highest_rank ? ` (best ${a.highest_rank})` : ""}</dd></div>
                    <div><dt className="text-xs text-muted">Play style</dt><dd>{a.play_style}</dd></div>
                    <div><dt className="text-xs text-muted">Discord</dt><dd>{a.discord_username ?? "—"}</dd></div>
                    <div><dt className="text-xs text-muted">Account</dt><dd>{a.user_id ? "Signed-in fan" : a.contact_email ? "Email given" : "Guest"}</dd></div>
                  </dl>
                  <div className="flex flex-wrap gap-2">{a.game_roles.map((r) => <span key={r} className="chip chip-fire">{r}</span>)}</div>
                  {a.experience ? <div><div className="text-xs text-muted">Experience</div><p className="whitespace-pre-wrap text-sm">{a.experience}</p></div> : null}
                  <div><div className="text-xs text-muted">Why they want to join</div><p className="whitespace-pre-wrap text-sm">{a.reason}</p></div>
                  {a.screenshot_url ? (
                    <a href={a.screenshot_url} target="_blank" rel="noopener noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={a.screenshot_url} alt="Profile screenshot" className="max-h-64 rounded-xl border border-line" />
                    </a>
                  ) : null}
                </div>
                <ActionForm action={reviewApplication} submit="Update application" className="content-start rounded-xl border border-line bg-void/40 p-4">
                  <input type="hidden" name="id" value={a.id} />
                  <Field label="Decision">
                    <select name="status" defaultValue={a.status === "submitted" ? "pending" : a.status} className="select">
                      <option value="pending">Pending review</option>
                      <option value="trial">Trial</option>
                      <option value="info_requested">Need more info</option>
                      <option value="accepted">Accept</option>
                      <option value="rejected">Reject</option>
                    </select>
                  </Field>
                  <Field label="Note to applicant"><textarea name="note" defaultValue={a.decision_note ?? ""} className="textarea min-h-20" /></Field>
                  {!a.user_id ? (
                    <label className="flex items-start gap-2 text-xs text-muted">
                      <input type="hidden" name="create_account" value="off" />
                      <input type="checkbox" name="create_account" value="on" defaultChecked className="check mt-0.5" />
                      On accept, create a guildmate login (UID + temporary password)
                    </label>
                  ) : (
                    <p className="text-xs text-muted">On accept, their existing fan account becomes a guild member account.</p>
                  )}
                </ActionForm>
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <EmptyNote>No applications here.</EmptyNote>
      )}
    </div>
  );
}
