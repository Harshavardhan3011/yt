import Link from "next/link";
import { ArrowRight, Bell, Flame, Radio, ShieldCheck } from "lucide-react";
import { requireUser, can, isStaff } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSettings, levelFor } from "@/lib/settings";
import { getLiveState } from "@/lib/youtube";
import { isGuildmate } from "@/lib/dash-nav";
import { userTeams } from "@/lib/data";
import { DashHeader, Panel, Stat, EmptyNote } from "@/components/dash/ui";
import { Countdown } from "@/components/countdown";
import { compact, fmtDateTime, timeAgo } from "@/lib/utils";
import { getSocial, socialEntries } from "@/lib/social";
import { SocialLinks } from "@/components/site/social-links";

export default async function DashboardHome() {
  const { user: u } = await requireUser("/dashboard");
  const staff = isStaff(u) || can(u, "guild.manage") || can(u, "teams.manage");
  const [{ levels }, live, counts, notes, teams, queue, social] = await Promise.all([
    getSettings(["levels"]),
    getLiveState().catch(() => null),
    sql<{ badges: number; saved: number; unread: number; votes: number }[]>`
      select (select count(*)::int from user_badges where user_id = ${u.id}) as badges,
             (select count(*)::int from favourites where user_id = ${u.id}) as saved,
             (select count(*)::int from notifications where user_id = ${u.id} and read_at is null) as unread,
             (select count(distinct poll_id)::int from poll_votes where user_id = ${u.id}) as votes`.then((r) => r[0]),
    sql<{ id: number; title: string; body: string; url: string | null; read_at: Date | null; created_at: Date }[]>`
      select id, title, body, url, read_at, created_at from notifications where user_id = ${u.id} order by created_at desc limit 5`,
    isGuildmate(u) ? userTeams(u.id) : Promise.resolve([]),
    staff
      ? sql<{ apps: number; posts: number; reports: number; claims: number; inbox: number; matches: number; roster: number }[]>`
          select (select count(*)::int from applications where status in ('submitted','pending','info_requested')) as apps,
                 (select count(*)::int from posts where status = 'pending') as posts,
                 (select count(*)::int from reports where status = 'open') as reports,
                 (select count(*)::int from reward_claims where status = 'pending') as claims,
                 (select count(*)::int from contact_messages where status = 'new') as inbox,
                 (select count(*)::int from matches where status = 'pending') as matches,
                 (select count(*)::int from roster_requests where status = 'pending') as roster`.then((r) => r[0])
      : Promise.resolve(null),
    getSocial(),
  ]);
  const lv = levelFor(u.xp, levels);

  const todo = queue
    ? [
        can(u, "guild.manage") || can(u, "guild.members") ? { n: queue.apps, label: "Guild applications", href: "/dashboard/manage/applications" } : null,
        can(u, "stats.update") ? { n: queue.matches, label: "Match results to verify", href: "/dashboard/manage/matches" } : null,
        can(u, "teams.manage") ? { n: queue.roster, label: "Roster change requests", href: "/dashboard/manage/teams" } : null,
        can(u, "community.moderate") ? { n: queue.posts, label: "Posts awaiting approval", href: "/dashboard/admin/community" } : null,
        can(u, "community.moderate") ? { n: queue.reports, label: "Open reports", href: "/dashboard/admin/community?tab=reports" } : null,
        can(u, "rewards.manage") ? { n: queue.claims, label: "Reward claims", href: "/dashboard/admin/rewards" } : null,
        can(u, "submissions.review") ? { n: queue.inbox, label: "New contact messages", href: "/dashboard/admin/inbox" } : null,
      ].filter((x): x is { n: number; label: string; href: string } => !!x)
    : [];

  return (
    <div className="space-y-8">
      <DashHeader eyebrow={`Welcome back`} title={u.display_name} desc="Your PAVANI GAMING hub — progress, alerts, squads and everything you manage.">
        <Link href="/" className="btn btn-ghost btn-sm">Open website</Link>
      </DashHeader>

      {live && live.status !== "offline" ? (
        <Link href="/live" className="card group relative flex items-center gap-4 overflow-hidden p-4 sm:p-5">
          <div className="absolute inset-0 bg-gradient-to-r from-blaze/12 to-transparent" />
          <Radio className={live.status === "live" ? "relative size-8 text-blaze" : "relative size-8 text-ember-2"} />
          <div className="relative min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className={live.status === "live" ? "chip chip-live" : "chip chip-fire"}>{live.status === "live" ? "Live now" : "Upcoming"}</span>
              {live.status === "live" && live.viewers ? <span className="text-xs text-muted">{compact(live.viewers)} watching</span> : null}
            </div>
            <div className="mt-1 truncate font-semibold">{live.title}</div>
            {live.status === "upcoming" && live.scheduledStart ? <Countdown to={live.scheduledStart} className="text-sm text-muted" /> : null}
          </div>
          <ArrowRight className="relative size-5 transition group-hover:translate-x-1" />
        </Link>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card relative overflow-hidden p-6 lg:col-span-2">


          <div className="relative flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="eyebrow">Fan level</div>
              <div className="h-display mt-2 text-4xl">{lv.current?.name ?? "Fan"}</div>
              <div className="mt-1 text-sm text-muted">
                {compact(u.xp)} XP {lv.next ? <>· {compact(lv.next.xp - u.xp)} XP to {lv.next.name}</> : "· max level"}
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-full border border-ember/40 bg-ember/10 px-3.5 py-1.5 text-sm">
              <Flame className="size-4 text-ember-2" /> {u.login_streak}-day streak
            </div>
          </div>
          <div className="relative mt-5 h-2.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-ember" style={{ width: `${Math.round(lv.progress * 100)}%` }} />
          </div>
          <p className="relative mt-3 text-xs text-dim">Log in daily (once per IST day) for XP. 3-day and 7-day streaks earn bonus XP.</p>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Stat label="Unread" value={counts.unread} sub={<Link href="/dashboard/notifications" className="text-ember-2">Open</Link>} />
          <Stat label="Badges" value={counts.badges} />
          <Stat label="Saved" value={counts.saved} />
          <Stat label="Polls voted" value={counts.votes} />
        </div>
      </div>

      {todo.length ? (
        <Panel title="Needs your attention">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {todo.map((t) => (
              <Link key={t.href + t.label} href={t.href} className="flex items-center justify-between rounded-xl border border-line bg-void/40 px-4 py-3 transition hover:border-ember/60">
                <span className="text-sm">{t.label}</span>
                <span className={t.n ? "chip chip-fire" : "chip"}>{t.n}</span>
              </Link>
            ))}
          </div>
        </Panel>
      ) : null}

      {teams.length ? (
        <Panel title="My squads" actions={<Link href="/dashboard/guild" className="btn btn-ghost btn-sm">Guild hub</Link>}>
          <div className="grid gap-3 sm:grid-cols-2">
            {teams.map((t) => (
              <div key={t.id} className="rounded-xl border border-line bg-void/40 p-4">
                <div className="font-display text-lg font-bold">{t.name}</div>
                <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted">
                  <span className="chip">{t.team_type}</span>
                  <span className="chip">{t.roster === "main" ? "Main roster" : "Substitute"}</span>
                  {t.game_role ? <span className="chip chip-fire">{t.game_role}</span> : null}
                  {t.captain_id === u.id ? <span className="chip chip-ok">Captain</span> : null}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Latest notifications" actions={<Link href="/dashboard/notifications" className="text-sm text-ember-2">All</Link>}>
          {notes.length ? (
            <ul className="divide-y divide-line">
              {notes.map((n) => (
                <li key={n.id}>
                  <a href={`/dashboard/notifications/open/${n.id}`} className="flex gap-3 py-3">
                    <Bell className={n.read_at ? "mt-0.5 size-4 text-dim" : "mt-0.5 size-4 text-ember-2"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{n.title}</span>
                      <span className="block truncate text-xs text-muted">{n.body}</span>
                    </span>
                    <span className="text-xs text-dim">{timeAgo(n.created_at)}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No notifications yet. Turn on alerts so you never miss a live stream.</EmptyNote>
          )}
        </Panel>
        <Panel title="Account">
          <ul className="space-y-3 text-sm">
            <li className="flex items-center justify-between">
              <span className="text-muted">Email</span>
              <span>{u.email ?? "—"} {u.email && u.email_verified_at ? <span className="chip chip-ok ml-1">verified</span> : null}</span>
            </li>
            {u.ff_uid ? (
              <li className="flex items-center justify-between">
                <span className="text-muted">Free Fire UID</span>
                <span className="font-mono">{u.ff_uid}</span>
              </li>
            ) : null}
            <li className="flex items-center justify-between">
              <span className="text-muted">Two-factor</span>
              <span className={u.totp_enabled ? "chip chip-ok" : "chip chip-warn"}>
                <ShieldCheck className="size-3" /> {u.totp_enabled ? "On" : "Off"}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-muted">Discord</span>
              <span>{u.discord_username ?? <Link href="/dashboard/security#discord" className="text-ember-2">Link account</Link>}</span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-muted">Times shown in</span>
              <span>IST · {fmtDateTime(new Date())}</span>
            </li>
          </ul>
        </Panel>
      </div>

      {socialEntries(social).length ? (
        <Panel title="Follow PAVANI" desc="Official links — join the Discord for live alerts and chat with the squad.">
          <SocialLinks variant="cards" links={socialEntries(social)} handles={{ instagram: social.instagram_handle }} className="sm:grid-cols-2 lg:grid-cols-4" />
        </Panel>
      ) : null}
    </div>
  );
}
