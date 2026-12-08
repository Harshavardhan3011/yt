import { sql } from "@/lib/db";
import { safeEqual } from "@/lib/auth/crypto";
import { getSettings, setKv } from "@/lib/settings";
import { getChannel, getLiveState, listVideos, upcomingStreams } from "@/lib/youtube";
import { GUILD_ROLE_KEYS, guildCounts, playerStats, pollsFor, teamStats, comingSoon } from "@/lib/data";
import { PREF_KEYS } from "@/lib/notify";
import { siteUrl } from "@/lib/utils";
import { normalizeSocial } from "@/lib/social";
import { staffDiscordIds, userIdForDiscord } from "@/lib/auth/access";
import { audit, rateLimit } from "@/lib/audit";
import { createYtLinkCodeFor, getYoutubeIdentity } from "@/lib/yt-membership";

export const dynamic = "force-dynamic";

/**
 * Private API for the Bujjiiiii Discord bot. Every call needs `Authorization: Bearer <BOT_API_SECRET>`.
 * The bot polls the outbox (claim → post → ack), so nothing is lost while it is offline and
 * nothing is posted twice: claimed rows are only re-offered if no ack arrives within 2 minutes.
 */
function authorized(req: Request) {
  const secret = process.env.BOT_API_SECRET;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!secret && !!got && safeEqual(got, secret);
}
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });

/** Website account for a Discord ID — the staff map (access.discord) wins over a stale link. */
async function rolesForDiscord(discordId: string) {
  if (!/^\d{17,22}$/.test(discordId)) return null;
  const id = await userIdForDiscord(discordId);
  if (!id) return null;
  const u = (await sql<{ id: string; display_name: string; status: string; roles: string[] }[]>`
    select u.id, u.display_name, u.status, coalesce(array_agg(ur.role_key) filter (where ur.role_key is not null), '{}') as roles
    from users u left join user_roles ur on ur.user_id = u.id where u.id = ${id} group by u.id`)[0];
  return u ?? null;
}

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!authorized(req)) return json({ error: "unauthorized" }, 401);
  const [route, sub] = (await ctx.params).path;
  const url = new URL(req.url);

  switch (route) {
    case "config": {
      const { features, discord, social, guild } = await getSettings(["features", "discord", "social", "guild"]);
      const links = normalizeSocial(social as Record<string, unknown>);
      // `staff`: Discord IDs allowed to use the bot's admin tools (IDs + staff role keys only — no emails)
      const staff = await staffDiscordIds().catch(() => null);
      return json({ enabled: features.discord, site: siteUrl(), discord, social: { ...links, website: links.website || siteUrl() }, guildName: guild.name, features: { polls: features.polls, giveaways: features.giveaways, tournaments: features.tournaments, scrims: features.scrims, recruitment: features.recruitment }, ...(staff ? { staff } : {}) });
    }
    case "stats": {
      const [ch, live, counts] = await Promise.all([getChannel(), getLiveState(), guildCounts()]);
      return json({ subscribers: ch?.subscribers ?? null, views: ch?.views ?? null, videos: ch?.videos ?? null, live: live.status, viewers: live.viewers, guildMembers: counts.active });
    }
    case "youtube": {
      const what = sub ?? url.searchParams.get("what") ?? "stats";
      if (what === "live") return json(await getLiveState());
      if (what === "stats") {
        const ch = await getChannel();
        return json(ch ? { title: ch.title, avatar: ch.avatar, subscribers: ch.subscribers, views: ch.views, videos: ch.videos, url: `https://www.youtube.com/${ch.customUrl ?? "channel/" + ch.id}` } : null);
      }
      if (what === "latest") {
        const videos = await listVideos({ kind: "video", limit: 3 });
        // a streaming channel may have no regular uploads yet → show latest stream replays instead
        return json(videos.length ? videos : await listVideos({ kind: ["video", "replay"], limit: 3 }));
      }
      if (what === "shorts") return json(await listVideos({ kind: "short", limit: 5 }));
      if (what === "replay") return json(await listVideos({ kind: "replay", limit: 3 }));
      if (what === "schedule") return json(await upcomingStreams());
      if (what === "me") {
        // Discord /youtube member — only the caller's own linked account, never anyone else's
        const u = await rolesForDiscord(url.searchParams.get("discord_id") ?? "");
        if (!u) return json({ linked: false, verify: siteUrl("/dashboard/security#yt-member") });
        const id = await getYoutubeIdentity(u.id);
        return json({
          linked: true,
          name: u.display_name,
          channels: id.channels.map((c) => ({ title: c.title, via: c.via })),
          membership: id.membership,
          checkedAt: id.checkedAt,
          verify: siteUrl("/dashboard/security#yt-member"),
        });
      }
      return json({ error: "unknown" }, 404);
    }
    case "guild": {
      const what = sub ?? "info";
      if (what === "info") {
        const [{ guild, features }, counts] = await Promise.all([getSettings(["guild", "features"]), guildCounts()]);
        return json({ ...guild, recruitment_open: guild.recruitment_open && features.recruitment, members: counts.active, teams: counts.teams, apply: siteUrl("/guild/apply"), page: siteUrl("/guild") });
      }
      if (what === "teams") return json((await teamStats({ publicOnly: true })).map((t) => ({ name: t.name, type: t.team_type, members: t.members, matches: t.matches, wins: t.wins, kills: t.kills, points: t.points })));
      if (what === "leaderboard") return json(await playerStats({ limit: 10 }));
      if (what === "profile") {
        const discordId = url.searchParams.get("discord_id") ?? "";
        const u = await rolesForDiscord(discordId);
        if (!u) return json({ linked: false });
        const [p] = await sql<{ ign: string; current_rank: string | null; game_roles: string[]; guild_role: string }[]>`select ign, current_rank, game_roles, guild_role from player_profiles where user_id = ${u.id}`;
        const [stats] = await playerStats({ userIds: [u.id] });
        const teams = await sql<{ name: string; roster: string; game_role: string | null }[]>`select t.name, tm.roster, tm.game_role from team_members tm join teams t on t.id = tm.team_id where tm.user_id = ${u.id}`;
        const xp = (await sql<{ xp: number }[]>`select xp from users where id = ${u.id}`)[0]?.xp ?? 0;
        return json({ linked: true, name: u.display_name, roles: u.roles, guildmate: u.roles.some((r) => GUILD_ROLE_KEYS.includes(r)), profile: p ?? null, stats: stats ?? null, teams, xp });
      }
      return json({ error: "unknown" }, 404);
    }
    case "polls":
      return json((await pollsFor({ visibility: ["public"], limit: 5 })).map((p) => ({ id: p.id, question: p.question, options: p.options.map((o) => ({ label: o.label, votes: p.counts[o.id] ?? 0 })), voters: p.voters, ends_at: p.ends_at, url: siteUrl("/polls") })));
    case "giveaways": {
      const { features } = await getSettings(["features"]);
      return json({ live: features.giveaways, items: features.giveaways ? await comingSoon("giveaway") : [], url: siteUrl("/giveaways") });
    }
    case "roles": {
      // all linked users with their website roles → bot syncs Discord roles
      const rows = await sql<{ discord_id: string; status: string; roles: string[] }[]>`
        select u.discord_id, u.status, coalesce(array_agg(ur.role_key) filter (where ur.role_key is not null), '{}') as roles
        from users u left join user_roles ur on ur.user_id = u.id where u.discord_id is not null group by u.id`;
      return json(rows);
    }
  }
  return json({ error: "not found" }, 404);
}

export async function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!authorized(req)) return json({ error: "unauthorized" }, 401);
  const [route, sub] = (await ctx.params).path;
  const body = (await req.json().catch(() => ({}))) as Record<string, any>;

  switch (route) {
    case "heartbeat": {
      await setKv("health:bot", { ok: true, at: new Date().toISOString(), guilds: Number(body.guilds) || 0, version: String(body.version ?? "").slice(0, 20), uptime: Number(body.uptime) || 0, tag: String(body.tag ?? "").slice(0, 60) });
      return json({ ok: true });
    }
    case "outbox": {
      if (sub === "claim") {
        const { discord } = await getSettings(["discord"]);
        const rows = await sql<{ id: string; kind: string; target: string | null; payload: Record<string, any>; attempts: number }[]>`
          update discord_outbox set status = 'claimed', claimed_at = now(), attempts = attempts + 1
          where id in (
            select id from discord_outbox
            where (status = 'pending' or (status = 'claimed' and claimed_at < now() - interval '2 minutes')) and attempts < 6
            order by created_at limit ${Math.min(Number(body.limit) || 10, 25)} for update skip locked)
          returning id, kind, target, payload, attempts`;
        const site = siteUrl();
        return json(
          rows.map((r) => {
            const cat = String(r.payload.category ?? "");
            const channelId = r.kind === "channel" ? discord.channels?.[r.target ?? ""] || null : null;
            const ping = cat === "live" ? discord.roles?.live_ping : ["new_video", "new_short", "upcoming", "reminder"].includes(cat) ? discord.roles?.notify : null;
            const link = r.payload.url ? (String(r.payload.url).startsWith("/") ? site + r.payload.url : String(r.payload.url)) : site;
            return { id: r.id, kind: r.kind, channelId, userId: r.kind === "dm" ? r.target : null, ping: ping || null, attempts: r.attempts, ...r.payload, url: link };
          }),
        );
      }
      if (sub === "ack") {
        const id = String(body.id ?? "");
        if (body.ok) await sql`update discord_outbox set status = 'sent', sent_at = now(), last_error = null where id = ${id}`;
        else
          await sql`update discord_outbox set status = case when ${!!body.permanent} or attempts >= 5 then 'failed' else 'pending' end,
                    last_error = ${String(body.error ?? "").slice(0, 300)} where id = ${id}`;
        return json({ ok: true });
      }
      break;
    }
    case "ytcode": {
      // Discord /youtube verify → live-chat code for the caller's OWN linked website account
      const u = await rolesForDiscord(String(body.discord_id ?? ""));
      if (!u || u.status !== "active") return json({ ok: false, linked: false, error: "Link your Discord to the website first (/link)." });
      if (!rateLimit(`ytlink:${u.id}`, 5, 10 * 60_000)) return json({ ok: false, linked: true, error: "Too many codes — wait a few minutes." });
      const code = await createYtLinkCodeFor(u.id);
      await audit(u.id, "ytbot.link_code", "discord", {});
      return json({ ok: true, linked: true, code, minutes: 15 });
    }
    case "link": {
      const code = String(body.code ?? "").trim().toUpperCase();
      const discordId = String(body.discord_id ?? "");
      if (!/^\d{15,22}$/.test(discordId) || !/^[A-Z0-9]{6}$/.test(code)) return json({ ok: false, error: "Invalid code." });
      const row = (await sql<{ user_id: string }[]>`delete from discord_link_codes where code = ${code} and expires_at > now() returning user_id`)[0];
      if (!row) return json({ ok: false, error: "That code is invalid or expired. Get a new one from the website (Dashboard → Security)." });
      const taken = (await sql<{ id: string }[]>`select id from users where discord_id = ${discordId} and id <> ${row.user_id}`)[0];
      if (taken) return json({ ok: false, error: "This Discord account is already linked to another website account." });
      await sql`
        update users
        set discord_id = ${discordId},
            discord_username = ${String(body.discord_username ?? "").slice(0, 60)},
            discord_linked_at = coalesce(discord_linked_at, now()),
            onboarding_progress = onboarding_progress || jsonb_build_object('discord', true, 'discord_id', ${discordId}, 'last_step', 'discord'),
            updated_at = now()
        where id = ${row.user_id}`;
      await sql`insert into audit_log (actor_id, action, target) values (${row.user_id}, 'auth.link_discord', 'bot')`;
      const u = await rolesForDiscord(discordId);
      return json({ ok: true, name: u?.display_name, roles: u?.roles ?? [] });
    }
    case "notifications": {
      const discordId = String(body.discord_id ?? "");
      const u = await rolesForDiscord(discordId);
      if (!u) return json({ ok: false, linked: false });
      const cat = String(body.category ?? "all");
      const keys = cat === "all" ? PREF_KEYS.map((p) => p.key) : PREF_KEYS.some((p) => p.key === cat) ? [cat] : [];
      if (!keys.length) return json({ ok: false, error: "Unknown category." });
      const on = body.action === "subscribe";
      const patch = Object.fromEntries(keys.map((k) => [k, on]));
      await sql`update users set notification_prefs = notification_prefs || ${sql.json(patch)} where id = ${u.id}`;
      return json({ ok: true, linked: true, keys, on });
    }
  }
  return json({ error: "not found" }, 404);
}
