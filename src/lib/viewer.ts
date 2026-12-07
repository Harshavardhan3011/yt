import "server-only";
import { can, getSession, type Session } from "./auth/session";
import { GUILD_ROLE_KEYS, userTeams } from "./data";

export async function viewerFor(session: Session | null) {
  if (!session) return null;
  const u = session.user;
  const teams = await userTeams(u.id);
  return {
    id: u.id,
    name: u.display_name,
    staff: can(u, "community.moderate") || can(u, "content.manage"),
    canAnnounce: can(u, "guild.announce") || can(u, "guild.manage"),
    guild: u.roles.some((r) => GUILD_ROLE_KEYS.includes(r)) || can(u, "guild.manage") || u.rank >= 80,
    teams: teams.map((t) => ({ id: t.id, name: t.name })),
  };
}

export async function currentViewer() {
  return viewerFor(await getSession());
}
