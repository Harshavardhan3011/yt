import Link from "next/link";
import { ArrowRight, Bell, CheckCircle2, Flame, Radio, ShieldCheck, Sparkles, Trophy, Users } from "lucide-react";
import { requireUser, can, isStaff } from "@/lib/auth/session";
import { isAdminUser, isFanEligible, roleBadgesFor } from "@/lib/auth/roles";
import { isGuildmate } from "@/lib/dash-nav";
import { sql } from "@/lib/db";
import { getFanLevels, levelFor } from "@/lib/settings";
import { getChannel, getLiveState } from "@/lib/youtube";
import { playerStats, userTeams } from "@/lib/data";
import { DashHeader, Panel, Stat, EmptyNote } from "@/components/dash/ui";
import { LevelGlyph } from "@/components/dash/fan-level-builder";
import { Countdown } from "@/components/countdown";
import { getSocial, socialEntries } from "@/lib/social";
import { SocialLinks } from "@/components/site/social-links";
import { compact, fmtDateTime, num, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function DashboardHome({
  searchParams,
}: {
  searchParams: Promise<{ fan_excluded?: string; denied?: string }>;
}) {
  const sp = await searchParams;
  const { user: u } = await requireUser("/dashboard");
  const admin = isAdminUser(u);
  const fanEligible = isFanEligible(u);
  const guildmate = isGuildmate(u);
  const staff = isStaff(u) || can(u, "guild.manage") || can(u, "teams.manage");
  const badgesDisplay = roleBadgesFor(u.roles);
  const isOwner = u.roles.includes("owner");
  const topRole = isOwner ? "Owner" : u.roles.includes("super_admin") ? "Super Admin" : admin ? "Admin / Creator" : guildmate ? "Guildmate" : "Fan";

  const [levels, live, channel, counts, notes, teams, queue, social, myStats, fanMetrics] = await Promise.all([
    fanEligible ? getFanLevels() : Promise.resolve([]),
    getLiveState().catch(() => null),
    admin ? getChannel().catch(() => null) : Promise.resolve(null),
    sql<{ badges: number; achs: number; saved: number; unread: number; votes: number }[]>`
      select (select count(*)::int from user_badges where user_id = ${u.id}) as badges,
             (select count(*)::int from user_achievements where user_id = ${u.id}) as achs,
             (select count(*)::int from favourites where user_id = ${u.id}) as saved,
             (select count(*)::int from notifications where user_id = ${u.id} and read_at is null) as unread,
             (select count(distinct poll_id)::int from poll_votes where user_id = ${u.id}) as votes`.then((r) => r[0]),
    sql<{ id: number; title: string; body: string; url: string | null; read_at: Date | null; created_at: Date }[]>`
      select id, title, body, url, read_at, created_at from notifications where user_id = ${u.id} order by created_at desc limit 5`,
    guildmate ? userTeams(u.id) : Promise.resolve([]),
    staff
      ? sql<{ apps: number; posts: number; reports: number; claims: number; inbox: number; matches: number; roster: number; modq: number }[]>`
          select (select count(*)::int from applications where status in ('submitted','pending','info_requested')) as apps,
                 (select count(*)::int from posts where status = 'pending') as posts,
                 (select count(*)::int from reports where status = 'open') as reports,
                 (select count(*)::int from reward_claims where status = 'pending') as claims,
                 (select count(*)::int from contact_messages where status = 'new') as inbox,
                 (select count(*)::int from matches where status = 'pending') as matches,
                 (select count(*)::int from roster_requests where status = 'pending') as roster,
                 (select count(*)::int from ytbot_mod_queue where status = 'pending') as modq`.then((r) => r[0])
      : Promise.resolve(null),
    getSocial(),
    guildmate && !admin ? playerStats({ userIds: [u.id] }).then((r) => r[0] ?? null) : Promise.resolve(null),
    admin
      ? sql<{ fans: number; guild_active: number }[]>`
          select
            (select count(*)::int from users f
             where f.fan_active = true and f.status = 'active'
               and exists (select 1 from user_roles ur where ur.user_id = f.id and ur.role_key = 'fan')
               and not exists (select 1 from user_roles sa where sa.user_id = f.id and sa.role_key in ('owner','super_admin','admin'))) as fans,
            (select count(distinct gm.user_id)::int from user_roles gm join users gu on gu.id = gm.user_id
             where gu.status = 'active' and gm.role_key in ('guild_member','squad_leader','team_manager','co_leader','guild_leader')) as guild_active`
          .then((r) => r[0])
      : Promise.resolve(null),
  ]);

  const todo = queue
    ? [
        can(u, "guild.manage") || can(u, "guild.members") ? { n: queue.apps, label: "Guild applications", href: "/dashboard/manage/applications" } : null,
        can(u, "stats.update") ? { n: queue.matches, label: "Match results to verify", href: "/dashboard/manage/matches" } : null,
        can(u, "teams.manage") ? { n: queue.roster, label: "Roster requests", href: "/dashboard/manage/teams" } : null,
        can(u, "community.moderate") ? { n: queue.posts, label: "Community posts awaiting approval", href: "/dashboard/admin/community" } : null,
        can(u, "community.moderate") ? { n: queue.reports, label: "Open reports", href: "/dashboard/admin/community?tab=reports" } : null,
        can(u, "ytbot.moderate") ? { n: queue.modq, label: "PG MANAGER chat moderation", href: "/dashboard/admin/ytbot/moderation" } : null,
        can(u, "rewards.manage") ? { n: queue.claims, label: "Reward claims", href: "/dashboard/admin/rewards" } : null,
        can(u, "submissions.review") ? { n: queue.inbox, label: "Support inbox", href: "/dashboard/admin/inbox" } : null,
      ].filter((x): x is { n: number; label: string; href: string } => !!x)
    : [];

  const totalPending = todo.reduce((acc, t) => acc + t.n, 0);
  const lv = fanEligible ? levelFor(u.xp, levels) : null;

  return (
    <div className="space-y-8">
      <DashHeader
        eyebrow={`${topRole} workspace`}
        title={u.display_name}
        desc={
          admin
            ? "Executive command workspace for PAVANI GAMING YouTube Studio, community growth, guild operations and PG MANAGER."
            : guildmate
              ? "Your verified TEAM PG esports stats, squads, announcements and guild activity."
              : "Your PAVANI GAMING fan home — level progression, achievements, saved content and community updates."
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {badgesDisplay.map((b) => (
            <span
              key={b.key}
              className={
                b.tone === "owner"
                  ? "chip chip-fire"
                  : b.tone === "admin"
                    ? "chip chip-warn"
                    : "chip"
              }
            >
              {b.label}
            </span>
          ))}
          <Link href="/" className="btn btn-ghost btn-sm">Open website</Link>
        </div>
      </DashHeader>

      {sp.fan_excluded ? (
        <div className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-xs text-warn">
          Administrative accounts do not participate in Fan XP, levels or rewards. Showing your authorized workspace instead.
        </div>
      ) : null}
      {sp.denied ? (
        <div className="rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-xs text-bad">
          You don&apos;t have permission to open that section.
        </div>
      ) : null}

      {live && live.status !== "offline" ? (
        <Link href="/live" className="card group relative flex items-center gap-4 overflow-hidden p-4 sm:p-5">
          <div className="absolute inset-0 bg-gradient-to-r from-blaze/12 to-transparent" />
          <Radio className={live.status === "live" ? "relative size-8 text-blaze" : "relative size-8 text-ember-2"} />
          <div className="relative min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className={live.status === "live" ? "chip chip-live" : "chip chip-fire"}>
                {live.status === "live" ? "Live now" : "Upcoming"}
              </span>
              {live.status === "live" && live.viewers ? <span className="text-xs text-muted">{compact(live.viewers)} watching</span> : null}
            </div>
            <div className="mt-1 truncate font-semibold">{live.title}</div>
            {live.status === "upcoming" && live.scheduledStart ? <Countdown to={live.scheduledStart} className="text-sm text-muted" /> : null}
          </div>
          <ArrowRight className="relative size-5 transition group-hover:translate-x-1" />
        </Link>
      ) : null}

      {/* Role-specific top dashboard module */}
      {admin ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat
              label="YouTube Subscribers"
              value={channel?.subscribers != null ? compact(channel.subscribers) : "—"}
              sub={channel?.views != null ? `${compact(channel.views)} lifetime views` : "YouTube Studio synced"}
              tone="fire"
            />
            <Stat
              label="Eligible Registered Fans"
              value={compact(fanMetrics?.fans ?? 0)}
              sub={<Link href="/dashboard/admin/fans" className="text-ember-2">Inspect Fan Management →</Link>}
              tone="ok"
            />
            <Stat
              label="Active Guild Roster"
              value={compact(fanMetrics?.guild_active ?? 0)}
              sub={<Link href="/dashboard/manage/members" className="text-ember-2">Manage Guild →</Link>}
            />
            <Stat
              label="Pending Actions"
              value={totalPending}
              sub={<Link href="/dashboard/actions" className="text-ember-2">Open queue →</Link>}
              tone={totalPending > 0 ? "warn" : undefined}
            />
          </div>

          <Panel title="Studio & Platform Shortcuts" desc={`Signed in as ${badgesDisplay.map((b) => b.label).join(" · ")}`}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {can(u, "youtube.analytics") ? (
                <Link href="/dashboard/admin/analytics" className="rounded-xl border border-line bg-void/40 p-4 transition hover:border-ember/60">
                  <div className="font-semibold">Channel Analytics</div>
                  <div className="mt-1 text-xs text-muted">Overview, Content, Audience & Live tabs</div>
                </Link>
              ) : null}
              {can(u, "revenue.view") || can(u, "revenue.manage") ? (
                <Link href="/dashboard/admin/revenue" className="rounded-xl border border-line bg-void/40 p-4 transition hover:border-ember/60">
                  <div className="font-semibold">Revenue & Monetization</div>
                  <div className="mt-1 text-xs text-muted">Estimated Ad & Premium revenue + Fan funding</div>
                </Link>
              ) : null}
              {can(u, "xp.manage") ? (
                <Link href="/dashboard/admin/fan-levels" className="rounded-xl border border-line bg-void/40 p-4 transition hover:border-ember/60">
                  <div className="font-semibold">Custom Fan Levels</div>
                  <div className="mt-1 text-xs text-muted">Levels, icons, colors, XP & achievements</div>
                </Link>
              ) : null}
              {can(u, "ytbot.view") ? (
                <Link href="/dashboard/admin/ytbot" className="rounded-xl border border-line bg-void/40 p-4 transition hover:border-ember/60">
                  <div className="font-semibold">PG MANAGER Live Bot</div>
                  <div className="mt-1 text-xs text-muted">Live chat AI, moderation, commands & timers</div>
                </Link>
              ) : null}
            </div>
          </Panel>
        </div>
      ) : fanEligible && lv ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="card relative overflow-hidden p-6 lg:col-span-2">
            <div className="relative flex flex-wrap items-end justify-between gap-4">
              <div className="flex items-center gap-4">
                {lv.current ? (
                  <div
                    className="grid size-14 shrink-0 place-items-center rounded-2xl border border-line"
                    style={{ background: `${lv.current.color ?? "#a855f7"}22`, borderColor: `${lv.current.color ?? "#a855f7"}55` }}
                  >
                    <LevelGlyph icon={lv.current.icon ?? "star"} iconUrl={lv.current.icon_url} color={lv.current.color ?? "#a855f7"} className="size-7" />
                  </div>
                ) : null}
                <div>
                  <div className="eyebrow">Fan level</div>
                  <div className="h-display mt-1 text-4xl" style={{ color: lv.current?.color }}>{lv.current?.name ?? "Fan"}</div>
                  <div className="mt-1 text-sm text-muted">
                    {compact(u.xp)} XP {lv.next ? <>· {compact(lv.next.xp - u.xp)} XP to {lv.next.name}</> : "· max level"}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-full border border-ember/40 bg-ember/10 px-3.5 py-1.5 text-sm">
                <Flame className="size-4 text-ember-2" /> {u.login_streak}-day streak
              </div>
            </div>
            <div className="relative mt-5 h-2.5 overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.round(lv.progress * 100)}%`, background: lv.current?.color ?? "var(--color-ember)" }}
              />
            </div>
            <p className="relative mt-3 text-xs text-dim">
              Earn Fan XP via daily website check-ins, streaks, poll votes, approved posts, fan art and community events.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Unread" value={counts.unread} sub={<Link href="/dashboard/notifications" className="text-ember-2">Open</Link>} />
            <Stat label="Badges / Ach." value={`${counts.badges} / ${counts.achs}`} sub={<Link href="/dashboard/rewards" className="text-ember-2">View</Link>} />
            <Stat label="Saved" value={counts.saved} sub={<Link href="/dashboard/saved" className="text-ember-2">Saved</Link>} />
            <Stat label="Polls voted" value={counts.votes} sub={<Link href="/polls" className="text-ember-2">Polls</Link>} />
          </div>
        </div>
      ) : guildmate ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Verified Matches" value={myStats ? num(myStats.matches) : "0"} tone="fire" />
            <Stat label="Total Kills" value={myStats ? num(myStats.kills) : "0"} />
            <Stat label="K/D Ratio" value={myStats ? myStats.kd.toFixed(2) : "—"} />
            <Stat label="Booyahs" value={myStats ? num(myStats.wins) : "0"} sub={myStats ? `${myStats.win_rate}% win rate` : "Submit matches to rank"} tone="ok" />
          </div>
        </div>
      ) : null}

      {todo.length ? (
        <Panel title="Needs your attention">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {todo.map((t) => (
              <Link
                key={t.href + t.label}
                href={t.href}
                className="flex items-center justify-between rounded-xl border border-line bg-void/40 px-4 py-3 transition hover:border-ember/60"
              >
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
            <EmptyNote>No notifications yet.</EmptyNote>
          )}
        </Panel>
        <Panel title="Account & Security">
          <ul className="space-y-3 text-sm">
            <li className="flex items-center justify-between">
              <span className="text-muted">Role Classification</span>
              <span className="flex flex-wrap gap-1 justify-end">
                {badgesDisplay.map((b) => (
                  <span key={b.key} className="chip text-xs">{b.label}</span>
                ))}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-muted">Email</span>
              <span>
                {u.email ?? "—"}{" "}
                {u.email && u.email_verified_at ? (
                  <span className="chip chip-ok ml-1 inline-flex items-center gap-1">
                    <CheckCircle2 className="size-3" /> verified
                  </span>
                ) : null}
              </span>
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
        <Panel title="Official PAVANI GAMING Channels" desc="Verified links across website, Discord and YouTube chat bot.">
          <SocialLinks variant="cards" links={socialEntries(social)} handles={{ instagram: social.instagram_handle }} className="sm:grid-cols-2 lg:grid-cols-4" />
        </Panel>
      ) : null}
    </div>
  );
}
