import { can, type SessionUser } from "@/lib/auth/session";
import { GUILD_ROLE_KEYS, isAdminUser, isFanEligible } from "@/lib/auth/roles";

export type NavItem = { href: string; label: string; icon: string };
export type NavGroup = { id: string; title: string; defaultOpen?: boolean; items: NavItem[] };

export function isGuildmate(u: SessionUser) {
  return u.roles.some((r) => (GUILD_ROLE_KEYS as readonly string[]).includes(r));
}

/**
 * Guildmates must link a verified email and their Discord before using the dashboard.
 * Owner / super admin / admin accounts are exempt so the site can never lock out its operators.
 */
export function missingLinks(u: SessionUser): { email: boolean; discord: boolean } | null {
  if (!isGuildmate(u) || isAdminUser(u)) return null;
  const email = !(u.email && u.email_verified_at);
  const discord = !u.discord_id;
  return email || discord ? { email, discord } : null;
}

/** Sidebar categorized per role classification and enforced by server permissions. */
export function navFor(u: SessionUser, opts: { managesTeams: boolean; hasApplication: boolean }): NavGroup[] {
  const groups: NavGroup[] = [];
  const isOwner = u.roles.includes("owner");
  const isAdmin = isAdminUser(u);
  const hasAnyBotPerm = ["ytbot.view", "ytbot.manage", "ytbot.send", "ytbot.moderate", "ytbot.coins", "ytbot.security"].some((p) => can(u, p));

  // ── 1. OWNER & SUPER ADMIN / ADMIN CREATOR DASHBOARD ──
  if (isAdmin) {
    groups.push({
      id: "workspace",
      title: isOwner || u.roles.includes("super_admin") ? "Workspace" : "Creator Workspace",
      defaultOpen: true,
      items: [
        { href: "/dashboard", label: "Overview", icon: "layout-dashboard" },
        { href: "/dashboard/actions", label: "Activity & Pending", icon: "inbox" },
        { href: "/dashboard/notifications", label: "Notifications", icon: "bell" },
        { href: "/dashboard/security", label: "My Security", icon: "shield" },
      ],
    });

    const ytStudio: NavItem[] = [];
    if (can(u, "youtube.analytics")) {
      ytStudio.push({ href: "/dashboard/admin/analytics?tab=overview", label: "Channel Analytics", icon: "chart" });
    }
    if (can(u, "revenue.view") || can(u, "revenue.manage")) {
      ytStudio.push({ href: "/dashboard/admin/revenue", label: "Revenue & Monetization", icon: "dollar" });
    }
    if (can(u, "youtube.analytics")) {
      ytStudio.push(
        { href: "/dashboard/admin/analytics?tab=content", label: "Content Performance", icon: "youtube" },
        { href: "/dashboard/admin/analytics?tab=audience", label: "Audience Analytics", icon: "users-round" },
        { href: "/dashboard/admin/analytics?tab=live", label: "Live Streams", icon: "radio" },
      );
    }
    if (can(u, "content.manage")) {
      ytStudio.push({ href: "/dashboard/admin/videos", label: "Videos & Shorts", icon: "youtube" });
    }
    if (can(u, "youtube.analytics") || can(u, "content.manage")) {
      ytStudio.push(
        { href: "/dashboard/admin/planner", label: "Stream Schedule", icon: "calendar-clock" },
        { href: "/dashboard/admin/researcher", label: "AI Researcher", icon: "lightbulb" },
      );
    }
    if (ytStudio.length) {
      groups.push({ id: "ytstudio", title: "YouTube Studio", defaultOpen: true, items: ytStudio });
    }

    const community: NavItem[] = [];
    if (can(u, "xp.manage") || can(u, "users.manage")) {
      community.push({ href: "/dashboard/admin/fans", label: "Fan Management", icon: "users" });
    }
    if (can(u, "xp.manage")) {
      community.push(
        { href: "/dashboard/admin/fan-levels", label: "Fan Levels", icon: "trophy" },
        { href: "/dashboard/admin/xp", label: "XP Configuration", icon: "sparkles" },
        { href: "/dashboard/admin/fan-levels?tab=achievements", label: "Achievements", icon: "award" },
      );
    }
    if (can(u, "rewards.manage")) community.push({ href: "/dashboard/admin/rewards", label: "Rewards", icon: "gift" });
    if (can(u, "community.moderate")) community.push({ href: "/dashboard/admin/community", label: "Community Posts", icon: "message-square" });
    if (can(u, "polls.manage")) community.push({ href: "/dashboard/admin/polls", label: "Polls", icon: "vote" });
    if (can(u, "events.manage")) community.push({ href: "/dashboard/admin/events", label: "Events & Giveaways", icon: "calendar" });
    if (can(u, "notifications.send")) community.push({ href: "/dashboard/admin/notifications", label: "Broadcasts", icon: "megaphone" });
    if (community.length) {
      groups.push({ id: "community", title: "Community Management", defaultOpen: true, items: community });
    }

    const guildItems: NavItem[] = [];
    if (can(u, "guild.manage") || can(u, "guild.members")) {
      guildItems.push(
        { href: "/dashboard/manage/members", label: "Guild Members", icon: "contact" },
        { href: "/dashboard/manage/applications", label: "Applications", icon: "inbox" },
      );
    }
    if (can(u, "teams.manage")) guildItems.push({ href: "/dashboard/manage/teams", label: "Teams & Squads", icon: "swords" });
    if (can(u, "stats.update")) guildItems.push({ href: "/dashboard/manage/matches", label: "Tournaments & Scrims", icon: "clipboard-check" });
    if (can(u, "guild.rules") || can(u, "guild.announce") || can(u, "guild.manage")) {
      guildItems.push(
        { href: "/dashboard/manage/guild", label: "Guild News & Rules", icon: "scroll" },
        { href: "/dashboard/manage/reports", label: "Guild Reports", icon: "file-text" },
      );
    }
    if (guildItems.length) {
      groups.push({ id: "guild", title: "Guild & Esports", defaultOpen: false, items: guildItems });
    }

    if (hasAnyBotPerm) {
      const botItems: NavItem[] = [
        { href: "/dashboard/admin/ytbot", label: "PG MANAGER Live", icon: "bot" },
        { href: "/dashboard/admin/ytbot/moderation", label: "Chat Moderation", icon: "shield" },
        { href: "/dashboard/admin/ytbot/commands", label: "Commands", icon: "file-text" },
        { href: "/dashboard/admin/ytbot/timers", label: "Timers", icon: "calendar-clock" },
        { href: "/dashboard/admin/ytbot/ai", label: "AI & Knowledge", icon: "lightbulb" },
        { href: "/dashboard/admin/ytbot/usage", label: "AI Usage & Quota", icon: "chart" },
        { href: "/dashboard/admin/ytbot/analytics", label: "Bot Chat Stats", icon: "vote" },
      ];
      if (can(u, "ytbot.send")) botItems.push({ href: "/dashboard/admin/ytbot/sender", label: "Live Chat Sender", icon: "megaphone" });
      if (can(u, "ytbot.coins")) {
        botItems.push(
          { href: "/dashboard/admin/ytbot/coins", label: "Chat Coins", icon: "gift" },
          { href: "/dashboard/admin/ytbot/games", label: "Chat Games", icon: "swords" },
        );
      }
      if (can(u, "ytbot.security")) botItems.push({ href: "/dashboard/admin/ytbot/settings", label: "Bot Security & Keys", icon: "key" });
      groups.push({ id: "bot", title: "Bot Management", defaultOpen: false, items: botItems });
    }

    const webItems: NavItem[] = [];
    if (can(u, "content.manage")) webItems.push({ href: "/dashboard/admin/content", label: "Website Content", icon: "file-pen" });
    if (can(u, "site.settings") || can(u, "content.manage")) webItems.push({ href: "/dashboard/admin/socials", label: "Social Links", icon: "share" });
    if (can(u, "submissions.review")) webItems.push({ href: "/dashboard/admin/inbox", label: "Support Inbox", icon: "mail" });
    if (webItems.length) {
      groups.push({ id: "website", title: "Website Management", defaultOpen: false, items: webItems });
    }

    const adminSys: NavItem[] = [];
    if (can(u, "users.manage")) adminSys.push({ href: "/dashboard/admin/users", label: "Users & Roles", icon: "users-round" });
    if (can(u, "roles.manage")) adminSys.push({ href: "/dashboard/admin/roles", label: "Permissions", icon: "key" });
    if (can(u, "integrations.view")) adminSys.push({ href: "/dashboard/admin/integrations", label: "Integrations", icon: "plug" });
    if (can(u, "security.view")) adminSys.push({ href: "/dashboard/admin/security", label: "Security Audit Log", icon: "scan" });
    if (adminSys.length) {
      groups.push({ id: "administration", title: "Administration", defaultOpen: false, items: adminSys });
    }

    if (can(u, "site.settings") || isOwner) {
      const sys: NavItem[] = [{ href: "/dashboard/admin/settings", label: "Site Settings", icon: "settings" }];
      if (isOwner) sys.push({ href: "/dashboard/admin/system", label: "System Controls", icon: "scan" });
      groups.push({ id: "system", title: "System", defaultOpen: false, items: sys });
    }

    return groups;
  }

  // ── 2. NON-ADMIN ROLES (Moderator, Guild Leader, Guild Member, Fan) ──
  const fanEligible = isFanEligible(u);
  const guildmate = isGuildmate(u);
  const isGuildLeader = ["guild_leader", "co_leader", "team_manager"].some((r) => u.roles.includes(r)) || can(u, "guild.manage") || can(u, "guild.members");

  if (can(u, "community.moderate") || hasAnyBotPerm) {
    const mod: NavItem[] = [{ href: "/dashboard", label: "Overview", icon: "layout-dashboard" }];
    if (can(u, "community.moderate")) mod.push({ href: "/dashboard/admin/community", label: "Community Moderation", icon: "message-square" });
    if (hasAnyBotPerm) {
      mod.push(
        { href: "/dashboard/admin/ytbot", label: "PG MANAGER Live", icon: "bot" },
        { href: "/dashboard/admin/ytbot/moderation", label: "YT Chat Moderation", icon: "shield" },
      );
    }
    groups.push({ id: "moderation", title: "Moderation", defaultOpen: true, items: mod });
  }

  if (isGuildLeader) {
    const lead: NavItem[] = [
      { href: "/dashboard/guild", label: "Guild Overview", icon: "castle" },
    ];
    if (can(u, "guild.manage") || can(u, "guild.members")) {
      lead.push(
        { href: "/dashboard/manage/members", label: "Members & Profiles", icon: "contact" },
        { href: "/dashboard/manage/applications", label: "Applications", icon: "inbox" },
      );
    }
    if (can(u, "teams.manage")) lead.push({ href: "/dashboard/manage/teams", label: "Teams & Squads", icon: "swords" });
    if (can(u, "stats.update")) lead.push({ href: "/dashboard/manage/matches", label: "Tournaments & Scrims", icon: "clipboard-check" });
    if (can(u, "guild.rules") || can(u, "guild.announce") || can(u, "guild.manage")) {
      lead.push(
        { href: "/dashboard/manage/guild", label: "Announcements & Rules", icon: "scroll" },
        { href: "/dashboard/manage/reports", label: "Guild Reports", icon: "file-text" },
      );
    }
    groups.push({ id: "guild-lead", title: "Guild Leadership", defaultOpen: true, items: lead });
  }

  if (guildmate) {
    const gmItems: NavItem[] = [
      { href: "/dashboard", label: "Overview", icon: "layout-dashboard" },
      { href: "/dashboard/profile", label: "My Gaming Profile", icon: "user" },
      { href: "/dashboard/guild", label: "My Team & Guild Hub", icon: "castle" },
      { href: "/dashboard/guild/performance", label: "Player Performance", icon: "crosshair" },
    ];
    if (opts.managesTeams || can(u, "teams.assigned")) {
      gmItems.push({ href: "/dashboard/teams", label: "Managed Squads", icon: "users" });
    }
    gmItems.push(
      { href: "/dashboard/guild#announcements", label: "Guild Announcements", icon: "megaphone" },
      { href: "/tournaments", label: "Tournaments", icon: "trophy" },
      { href: "/scrims", label: "Scrims", icon: "swords" },
      { href: "/dashboard/guild#rules", label: "Guild Rules", icon: "scroll" },
    );
    groups.push({ id: "guild-member", title: "Guild Member", defaultOpen: !isGuildLeader, items: gmItems });
  }

  if (fanEligible || !guildmate) {
    const fanItems: NavItem[] = [];
    if (!guildmate && !isGuildLeader) fanItems.push({ href: "/dashboard", label: "Home", icon: "layout-dashboard" });
    fanItems.push({ href: "/dashboard/profile", label: "My Fan Profile", icon: "user" });
    if (fanEligible) {
      fanItems.push(
        { href: "/dashboard/rewards", label: "My Level & XP", icon: "sparkles" },
        { href: "/dashboard/rewards#achievements", label: "Achievements & Badges", icon: "trophy" },
        { href: "/leaderboard?tab=fans", label: "Leaderboard", icon: "award" },
      );
    }
    fanItems.push(
      { href: "/videos", label: "Videos & Shorts", icon: "youtube" },
      { href: "/live", label: "Live Streams", icon: "radio" },
      { href: "/community", label: "Community Feed", icon: "message-square" },
      { href: "/polls", label: "Polls", icon: "vote" },
      { href: "/dashboard/saved", label: "Saved Content", icon: "bookmark" },
    );
    if (opts.hasApplication || !guildmate) {
      fanItems.push({ href: "/dashboard/application", label: "Guild Application", icon: "file-text" });
    }
    groups.push({ id: "fan", title: "Fan Hub", defaultOpen: !guildmate, items: fanItems });
  }

  groups.push({
    id: "account",
    title: "Account & Alerts",
    defaultOpen: false,
    items: [
      { href: "/dashboard/notifications", label: "Notifications", icon: "bell" },
      { href: "/dashboard/security", label: "Account Settings", icon: "shield" },
    ],
  });

  return groups;
}
