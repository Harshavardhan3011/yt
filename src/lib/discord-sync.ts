import "server-only";
import { getSetting } from "./settings";

const MANAGED_ROLE_KEYS = [
  "fan",
  "guild_member",
  "squad_leader",
  "team_manager",
  "co_leader",
  "guild_leader",
  "moderator",
] as const;

/**
 * Best-effort immediate Discord server role sync after a user links/unlinks Discord.
 * Failures (rate limits, user not yet in the guild, missing token) are logged and ignored
 * so Discord API glitches never break or revoke website authentication.
 */
export async function syncDiscordMemberRoles(
  discordId: string,
  siteRoles: string[],
  active = true,
): Promise<{ synced: boolean; reason?: string }> {
  const token = process.env.DISCORD_TOKEN?.trim();
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  if (!token || !guildId || !/^\d{15,22}$/.test(discordId)) {
    return { synced: false, reason: "not_configured" };
  }

  let roleMap: Record<string, string> = {};
  try {
    const discord = await getSetting("discord");
    roleMap = discord?.roles ?? {};
  } catch {
    return { synced: false, reason: "settings_unavailable" };
  }

  const configuredEntries = MANAGED_ROLE_KEYS.filter((k) => /^\d{15,22}$/.test(roleMap[k] ?? ""));
  if (!configuredEntries.length) {
    return { synced: false, reason: "no_role_mapping" };
  }

  const headers = { authorization: `Bot ${token}` };
  try {
    const memberRes = await fetch(
      `https://discord.com/api/v10/guilds/${guildId}/members/${discordId}`,
      { headers, cache: "no-store", signal: AbortSignal.timeout(4000) },
    );
    if (!memberRes.ok) {
      return { synced: false, reason: `member_fetch_${memberRes.status}` };
    }
    const member = (await memberRes.json()) as { roles?: string[] };
    const currentRoles = new Set(member.roles ?? []);

    for (const key of configuredEntries) {
      const roleId = roleMap[key]!;
      const shouldHave = active && siteRoles.includes(key);
      const hasRole = currentRoles.has(roleId);
      if (shouldHave === hasRole) continue;

      const method = shouldHave ? "PUT" : "DELETE";
      await fetch(
        `https://discord.com/api/v10/guilds/${guildId}/members/${discordId}/roles/${roleId}`,
        {
          method,
          headers: { ...headers, "x-audit-log-reason": "PAVANI website role sync" },
          cache: "no-store",
          signal: AbortSignal.timeout(3500),
        },
      ).catch(() => {});
    }
    return { synced: true };
  } catch (err) {
    console.warn("[discord-sync]", (err as Error).message);
    return { synced: false, reason: "network_error" };
  }
}
