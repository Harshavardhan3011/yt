import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { missingLinks, navFor } from "@/lib/dash-nav";
import { roleBadgesFor, topRoleKey } from "@/lib/auth/roles";
import { sql } from "@/lib/db";
import { Sidebar } from "./sidebar";
import { kickJobs } from "@/lib/kick";
import { SessionKeepAlive } from "@/components/session-keepalive";

export const metadata = { title: "Dashboard", robots: { index: false } };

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
  const badges = roleBadgesFor(u.roles);
  const topKey = topRoleKey(u.roles);
  const topBadge = badges.find((b) => b.key === topKey) ?? badges[0] ?? { key: "fan", label: "Fan", tone: "fan" as const };
  return (
    <div className="min-h-dvh bg-void">
      <Sidebar
        groups={groups}
        unread={counts.unread}
        user={{ name: u.display_name, avatar: u.avatar_url }}
        roleLabel={topBadge.label}
        roleTone={topBadge.tone}
      />
      <main className="relative lg:pl-[17.5rem]">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-12">{children}</div>
      </main>
      <SessionKeepAlive />
    </div>
  );
}
