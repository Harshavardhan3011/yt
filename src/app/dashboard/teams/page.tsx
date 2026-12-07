import Link from "next/link";
import { requireUser, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { teamStats } from "@/lib/data";
import { DashHeader, EmptyNote } from "@/components/dash/ui";

export default async function MyTeamsPage() {
  const { user: u } = await requireUser("/dashboard/teams");
  const ids = (await sql<{ id: string }[]>`select id from teams where manager_id = ${u.id} or captain_id = ${u.id}`).map((r) => r.id);
  const teams = ids.length ? await teamStats({ teamIds: ids }) : [];
  return (
    <div>
      <DashHeader eyebrow="Team management" title="My teams" desc="Teams you manage or captain: roster, roles, results and analytics.">
        {can(u, "teams.manage") ? <Link href="/dashboard/manage/teams" className="btn btn-ghost btn-sm">All teams</Link> : null}
      </DashHeader>
      {teams.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {teams.map((t) => (
            <Link key={t.id} href={`/dashboard/teams/${t.id}`} className="card group p-5 transition hover:border-ember/60">
              <div className="flex items-center gap-3">
                {t.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.logo_url} alt="" className="size-12 rounded-xl object-cover" />
                ) : (
                  <span className="grid size-12 place-items-center rounded-xl bg-ember/15 font-display text-lg font-bold text-ember-2">{t.name.slice(0, 2).toUpperCase()}</span>
                )}
                <div>
                  <div className="font-display text-xl font-bold">{t.name}</div>
                  <div className="text-xs text-muted">{t.team_type} · {t.members} players {t.manager_id === u.id ? "· you manage" : "· you captain"}</div>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2 text-center text-xs">
                <div><div className="font-display text-xl font-bold">{t.matches}</div>matches</div>
                <div><div className="font-display text-xl font-bold">{t.wins}</div>booyahs</div>
                <div><div className="font-display text-xl font-bold">{t.kills}</div>kills</div>
                <div><div className="font-display text-xl font-bold">{t.points}</div>points</div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyNote>No teams assigned to you yet.</EmptyNote>
      )}
    </div>
  );
}
