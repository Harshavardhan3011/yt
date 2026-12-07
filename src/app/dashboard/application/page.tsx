import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, StatusChip } from "@/components/dash/ui";
import { ApplicationTimeline } from "@/components/application-timeline";
import { fmtDateTime } from "@/lib/utils";

export default async function MyApplicationPage() {
  const { user: u } = await requireUser("/dashboard/application");
  const apps = await sql<{ id: string; ign: string; ff_uid: string; status: string; decision_note: string | null; created_at: Date; updated_at: Date; game_roles: string[] }[]>`
    select id, ign, ff_uid, status, decision_note, created_at, updated_at, game_roles from applications
    where user_id = ${u.id} ${u.email ? sql`or contact_email = ${u.email}` : sql``}
    order by created_at desc`;
  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Guild recruitment" title="My application">
        <Link href="/guild/apply" className="btn btn-fire btn-sm">Apply to the guild</Link>
      </DashHeader>
      {apps.length ? (
        apps.map((a) => (
          <Panel key={a.id} title={`${a.ign} · UID ${a.ff_uid}`} actions={<StatusChip status={a.status} />} desc={`Submitted ${fmtDateTime(a.created_at)}`}>
            <ApplicationTimeline status={a.status} note={a.decision_note} created={a.created_at} updated={a.updated_at} />
            {a.status === "accepted" ? (
              <p className="mt-4 rounded-xl border border-ok/40 bg-ok/10 p-3 text-sm text-ok">
                Welcome to the guild! Your guild leader will share your guildmate login (Free Fire UID + temporary password). Log in with your Free Fire UID on the normal login page and set your own password.
              </p>
            ) : null}
          </Panel>
        ))
      ) : (
        <EmptyNote>
          You haven&apos;t applied yet. <Link href="/guild/apply" className="text-ember-2">Apply to join PAVANI GAMING</Link>.
        </EmptyNote>
      )}
    </div>
  );
}
