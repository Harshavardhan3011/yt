import { can, type SessionUser } from "@/lib/auth/session";
import { GUILD_ROLE_KEYS } from "@/lib/data";

export type NavItem = { href: string; label: string; icon: string };
export type NavGroup = { title: string; items: NavItem[] };

export function isGuildmate(u: SessionUser) {
  return u.roles.some((r) => GUILD_ROLE_KEYS.includes(r));
}

/**
 * Guildmates must link a verified email and their Discord before using the dashboard.
 * Owner / super admin / admin accounts are exempt so the site can never lock out its operators.
 */
export function missingLinks(u: SessionUser): { email: boolean; discord: boolean } | null {
  if (!isGuildmate(u) || u.roles.some((r) => ["owner", "super_admin", "admin"].includes(r))) return null;
  const email = !(u.email && u.email_verified_at);
  const discord = !u.discord_id;
  return email || discord ? { email, discord } : null;
}

/** Sidebar for the signed-in user. Every section is gated by role / permission. */
export function navFor(u: SessionUser, opts: { managesTeams: boolean; hasApplication: boolean }): NavGroup[] {
  const groups: NavGroup[] = [];
  const me: NavItem[] = [
    { href: "/dashboard", label: "Overview", icon: "layout-dashboard" },
    { href: "/dashboard/notifications", label: "Notifications", icon: "bell" },
    { href: "/dashboard/rewards", label: "XP & Rewards", icon: "trophy" },
    { href: "/dashboard/saved", label: "Saved videos", icon: "bookmark" },
  ];
  if (opts.hasApplication || !isGuildmate(u)) me.push({ href: "/dashboard/application", label: "Guild application", icon: "file-text" });
  me.push({ href: "/dashboard/profile", label: "Profile", icon: "user" }, { href: "/dashboard/security", label: "Security", icon: "shield" });
  groups.push({ title: "My account", items: me });

  if (isGuildmate(u)) {
    groups.push({
      title: "Guild",
      items: [
        { href: "/dashboard/guild", label: "Guild hub", icon: "castle" },
        { href: "/dashboard/guild/performance", label: "My performance", icon: "crosshair" },
      ],
    });
  }
  if (opts.managesTeams || can(u, "teams.assigned")) {
    groups.push({ title: "Team management", items: [{ href: "/dashboard/teams", label: "My teams", icon: "users" }] });
  }

  const lead: NavItem[] = [];
  if (can(u, "guild.manage") || can(u, "guild.members")) {
    lead.push({ href: "/dashboard/manage/members", label: "Members", icon: "contact" });
    lead.push({ href: "/dashboard/manage/applications", label: "Applications", icon: "inbox" });
  }
  if (can(u, "teams.manage")) lead.push({ href: "/dashboard/manage/teams", label: "Squads & teams", icon: "swords" });
  if (can(u, "stats.update")) lead.push({ href: "/dashboard/manage/matches", label: "Match review", icon: "clipboard-check" });
  if (can(u, "guild.rules") || can(u, "guild.announce") || can(u, "guild.manage")) lead.push({ href: "/dashboard/manage/guild", label: "Rules, docs & news", icon: "scroll" });
  if (lead.length) groups.push({ title: "Guild leadership", items: lead });

  const admin: NavItem[] = [];
  if (can(u, "youtube.analytics")) admin.push({ href: "/dashboard/admin/analytics", label: "YouTube analytics", icon: "chart" });
  if (can(u, "youtube.analytics") || can(u, "content.manage")) {
    admin.push({ href: "/dashboard/admin/researcher", label: "AI Researcher", icon: "lightbulb" });
    admin.push({ href: "/dashboard/admin/planner", label: "Idea Planner", icon: "calendar-clock" });
  }
  if (["ytbot.view", "ytbot.manage", "ytbot.send", "ytbot.moderate", "ytbot.coins", "ytbot.security"].some((p) => can(u, p)))
    admin.push({ href: "/dashboard/admin/ytbot", label: "YouTube Bot Manager", icon: "bot" });
  if (can(u, "content.manage")) {
    admin.push({ href: "/dashboard/admin/content", label: "Website content", icon: "file-pen" });
    admin.push({ href: "/dashboard/admin/videos", label: "Videos", icon: "youtube" });
  }
  if (can(u, "users.manage")) admin.push({ href: "/dashboard/admin/users", label: "Users", icon: "users-round" });
  if (can(u, "roles.manage")) admin.push({ href: "/dashboard/admin/roles", label: "Roles & permissions", icon: "key" });
  if (can(u, "community.moderate")) admin.push({ href: "/dashboard/admin/community", label: "Community", icon: "message-square" });
  if (can(u, "polls.manage")) admin.push({ href: "/dashboard/admin/polls", label: "Polls", icon: "vote" });
  if (can(u, "xp.manage")) admin.push({ href: "/dashboard/admin/xp", label: "XP & badges", icon: "sparkles" });
  if (can(u, "rewards.manage")) admin.push({ href: "/dashboard/admin/rewards", label: "Rewards", icon: "gift" });
  if (can(u, "events.manage")) admin.push({ href: "/dashboard/admin/events", label: "Giveaways & events", icon: "calendar" });
  if (can(u, "notifications.send")) admin.push({ href: "/dashboard/admin/notifications", label: "Notifications", icon: "megaphone" });
  if (can(u, "submissions.review")) admin.push({ href: "/dashboard/admin/inbox", label: "Inbox", icon: "mail" });
  if (can(u, "integrations.view")) admin.push({ href: "/dashboard/admin/integrations", label: "Integrations", icon: "plug" });
  if (can(u, "security.view")) admin.push({ href: "/dashboard/admin/security", label: "Security log", icon: "scan" });
  if (can(u, "site.settings")) admin.push({ href: "/dashboard/admin/socials", label: "Social links", icon: "share" });
  if (can(u, "site.settings")) admin.push({ href: "/dashboard/admin/settings", label: "Site settings", icon: "settings" });
  if (admin.length) groups.push({ title: "Owner & admin", items: admin });
  return groups;
}
