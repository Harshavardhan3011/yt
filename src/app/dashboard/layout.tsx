import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { missingLinks, navFor } from "@/lib/dash-nav";
import { sql } from "@/lib/db";
import { Sidebar } from "./sidebar";
import { kickJobs } from "@/lib/kick";

export const metadata = { title: "Dashboard", robots: { index: false } };

const ROLE_NAMES: Record<string, string> = {
  owner: "Owner", super_admin: "Super Admin", admin: "Admin", guild_leader: "Guild Leader", co_leader: "Co-Leader", moderator: "Moderator",
  team_manager: "Team Manager", squad_leader: "Squad Leader", guild_member: "Guild Member", fan: "Fan",
};

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const s = await requireUser("/dashboard");
  const u = s.user;
  if (missingLinks(u)) redirect("/account/connect");
  const [counts] = await sql<{ unread: number; manages: boolean; app: boolean }[]>`
    select (select count(*)::int from notifications where user_id = ${u.id} and read_at is null) as unread,
           exists(select 1 from teams where manager_id = ${u.id} or captain_id = ${u.id}) as manages,
           exists(select 1 from applications where user_id = ${u.id}) as app`.catch(() => [{ unread: 0, manages: false, app: false }]);
  kickJobs();
  const groups = navFor(u, { managesTeams: counts.manages, hasApplication: counts.app });
  const top = [...u.roles].sort((a, b) => Object.keys(ROLE_NAMES).indexOf(a) - Object.keys(ROLE_NAMES).indexOf(b))[0];
  return (
    <div className="min-h-dvh bg-void">
      <Sidebar groups={groups} unread={counts.unread} user={{ name: u.display_name, avatar: u.avatar_url }} roleLabel={ROLE_NAMES[top] ?? top ?? "Member"} />
      <main className="relative lg:pl-[17.5rem]">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-12">{children}</div>
      </main>
    </div>
  );
}
