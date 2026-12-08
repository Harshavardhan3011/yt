export const SITE_ADMIN_ROLES = ["owner", "super_admin", "admin"] as const;
export const GUILD_ROLE_KEYS = [
  "guild_member",
  "squad_leader",
  "team_manager",
  "co_leader",
  "guild_leader",
] as const;

export const FAN_EXCLUDED_ROLES = new Set<string>(SITE_ADMIN_ROLES);

export type RoleDisplayMeta = {
  label: string;
  tone: "owner" | "admin" | "mod" | "guild" | "fan";
};

export const ROLE_DISPLAY: Record<string, RoleDisplayMeta> = {
  owner: { label: "Owner", tone: "owner" },
  super_admin: { label: "Super Admin", tone: "admin" },
  admin: { label: "Admin / Creator", tone: "admin" },
  guild_leader: { label: "Guild Leader", tone: "guild" },
  co_leader: { label: "Guild Co-Leader", tone: "guild" },
  moderator: { label: "Moderator", tone: "mod" },
  team_manager: { label: "Guild Manager", tone: "guild" },
  squad_leader: { label: "Squad Leader", tone: "guild" },
  guild_member: { label: "Guild Member", tone: "guild" },
  fan: { label: "Fan", tone: "fan" },
};

const PRIORITY_ORDER = [
  "owner",
  "super_admin",
  "admin",
  "guild_leader",
  "co_leader",
  "moderator",
  "team_manager",
  "squad_leader",
  "guild_member",
  "fan",
];

export function isAdminUser(user: { roles: string[]; rank?: number } | null | undefined): boolean {
  if (!user) return false;
  if (user.roles.some((r) => FAN_EXCLUDED_ROLES.has(r))) return true;
  return (user.rank ?? 0) >= 80;
}

export function isFanEligible(
  user: { roles: string[]; fan_active?: boolean; rank?: number } | null | undefined,
): boolean {
  if (!user) return false;
  if (isAdminUser(user)) return false;
  if (user.fan_active === false) return false;
  return user.roles.includes("fan");
}

export function hasGuildRole(user: { roles: string[] } | null | undefined): boolean {
  if (!user) return false;
  return user.roles.some((r) => (GUILD_ROLE_KEYS as readonly string[]).includes(r));
}

export function topRoleKey(roles: string[]): string {
  const sorted = [...roles].sort((a, b) => {
    const ia = PRIORITY_ORDER.indexOf(a);
    const ib = PRIORITY_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  return sorted[0] ?? "fan";
}

export function roleBadgesFor(roles: string[]): { key: string; label: string; tone: RoleDisplayMeta["tone"] }[] {
  const sorted = [...new Set(roles)].sort((a, b) => {
    const ia = PRIORITY_ORDER.indexOf(a);
    const ib = PRIORITY_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  return sorted.map((key) => {
    const meta = ROLE_DISPLAY[key];
    return {
      key,
      label: meta?.label ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      tone: meta?.tone ?? "fan",
    };
  });
}

/**
 * Authorized default landing route after sign-in per role classification.
 * Administrative accounts never land on the fan rewards/onboarding view.
 */
export function defaultDashboardPath(roles: string[]): string {
  const top = topRoleKey(roles);
  if (top === "owner" || top === "super_admin" || top === "admin") return "/dashboard";
  if (top === "moderator") return "/dashboard/admin/community";
  if (top === "guild_leader" || top === "co_leader" || top === "team_manager") return "/dashboard/guild";
  if (top === "squad_leader" || top === "guild_member") return "/dashboard/guild";
  return "/dashboard";
}

const ADMIN_BLOCKED_FAN_PATHS = ["/dashboard/rewards", "/dashboard/favorites"];

export function resolvePostLoginRedirect(next: string | null | undefined, roles: string[]): string {
  const clean = next && next.startsWith("/") && !next.startsWith("//") ? next : "";
  const isAdmin = roles.some((r) => FAN_EXCLUDED_ROLES.has(r));
  if (!clean || clean === "/dashboard") return defaultDashboardPath(roles);
  if (isAdmin && ADMIN_BLOCKED_FAN_PATHS.some((p) => clean === p || clean.startsWith(p + "/"))) {
    return defaultDashboardPath(roles);
  }
  return clean;
}
