import "server-only";
import { sql } from "./db";
import { getSetting } from "./settings";

export const FREEFIRE_REGIONS = [
  { code: "ind", label: "India (IND)" },
  { code: "sg", label: "Singapore (SG)" },
  { code: "id", label: "Indonesia (ID)" },
  { code: "bd", label: "Bangladesh (BD)" },
  { code: "pk", label: "Pakistan (PK)" },
  { code: "me", label: "Middle East (ME)" },
  { code: "eu", label: "Europe (EU)" },
  { code: "na", label: "North America (NA)" },
  { code: "br", label: "Brazil (BR)" },
  { code: "sac", label: "South America (SAC)" },
  { code: "th", label: "Thailand (TH)" },
  { code: "vn", label: "Vietnam (VN)" },
  { code: "tw", label: "Taiwan (TW)" },
] as const;

export type FreeFireRegion = (typeof FREEFIRE_REGIONS)[number]["code"];

export type GuildUidMatch = {
  verifiedMember: boolean;
  guildName: string;
  applicationPending: boolean;
  member: {
    ign: string;
    ffUid: string;
    avatarUrl: string | null;
    guildRole: string;
    currentRank: string | null;
    highestRank: string | null;
    level: number | null;
    gameRoles: string[];
    featured: boolean;
    teams: { id: string; name: string; teamType: string; roster: string; gameRole: string | null }[];
  } | null;
};

export type ExternalFreeFirePlayer = {
  uid: string;
  nickname: string | null;
  level: number | null;
  region: string | null;
  likes: number | null;
  rank: string | null;
  guildName: string | null;
  guildLevel: number | null;
  bio: string | null;
};

export type ExternalUidLookup = {
  hasKey: boolean;
  configured: boolean;
  ok: boolean;
  error: string | null;
  player: ExternalFreeFirePlayer | null;
};

export type UidVerificationResult = {
  uid: string;
  region: string;
  checkedAt: string;
  guild: GuildUidMatch;
  external: ExternalUidLookup;
};

export function normalizeUid(raw: string): string {
  return raw.replace(/\s+/g, "").trim();
}

export function isValidUid(uid: string): boolean {
  return /^\d{6,13}$/.test(uid);
}

export function normalizeRegion(raw: string | null | undefined): FreeFireRegion {
  const code = (raw ?? "ind").trim().toLowerCase();
  return FREEFIRE_REGIONS.some((r) => r.code === code) ? (code as FreeFireRegion) : "ind";
}

export function externalFreeFireStatus() {
  return {
    hasKey: Boolean(process.env.FREEFIRE_API_KEY?.trim()),
    hasEndpoint: Boolean(process.env.FREEFIRE_API_URL?.trim()),
  };
}

/** Verifies whether a Free Fire UID belongs to an active PAVANI GAMING guild member. */
export async function lookupGuildUid(uid: string): Promise<GuildUidMatch> {
  const guildSetting = await getSetting("guild").catch(() => null);
  const guildName = guildSetting?.name || "PAVANI GAMING";

  const rows = await sql<{
    id: string;
    display_name: string;
    avatar_url: string | null;
    ff_uid: string;
    ign: string | null;
    ff_level: number | null;
    current_rank: string | null;
    highest_rank: string | null;
    guild_role: string | null;
    game_roles: string[] | null;
    featured: boolean | null;
  }[]>`
    select u.id, u.display_name, u.avatar_url, u.ff_uid,
           p.ign, p.ff_level, p.current_rank, p.highest_rank,
           p.guild_role, p.game_roles, p.featured
    from users u
    left join player_profiles p on p.user_id = u.id
    where u.ff_uid = ${uid} and u.status = 'active'
    limit 1`;

  const row = rows[0];
  if (!row) {
    const pending = await sql<{ id: string }[]>`
      select id from applications
      where ff_uid = ${uid} and status in ('submitted', 'pending', 'trial', 'info_requested')
      limit 1`;
    return {
      verifiedMember: false,
      guildName,
      applicationPending: pending.length > 0,
      member: null,
    };
  }

  const teams = await sql<{ id: string; name: string; team_type: string; roster: string; game_role: string | null }[]>`
    select t.id, t.name, t.team_type, tm.roster, tm.game_role
    from team_members tm
    join teams t on t.id = tm.team_id
    where tm.user_id = ${row.id} and t.active and t.visibility = 'public'
    order by t.name`;

  return {
    verifiedMember: true,
    guildName,
    applicationPending: false,
    member: {
      ign: row.ign || row.display_name,
      ffUid: row.ff_uid,
      avatarUrl: row.avatar_url,
      guildRole: row.guild_role || "member",
      currentRank: row.current_rank,
      highestRank: row.highest_rank,
      level: row.ff_level,
      gameRoles: row.game_roles ?? [],
      featured: Boolean(row.featured),
      teams: teams.map((t) => ({
        id: t.id,
        name: t.name,
        teamType: t.team_type,
        roster: t.roster,
        gameRole: t.game_role,
      })),
    },
  };
}

function asStr(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

function asNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function pick(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== "") return obj[k];
  }
  return undefined;
}

function parseExternalPlayer(uid: string, region: string, raw: unknown): ExternalFreeFirePlayer | null {
  if (!raw || typeof raw !== "object") return null;
  const root = raw as Record<string, unknown>;
  const data = (root.data && typeof root.data === "object" ? root.data : root) as Record<string, unknown>;
  const basic = (data.basicInfo && typeof data.basicInfo === "object"
    ? data.basicInfo
    : data.playerInfo && typeof data.playerInfo === "object"
      ? data.playerInfo
      : data.accountInfo && typeof data.accountInfo === "object"
        ? data.accountInfo
        : data) as Record<string, unknown>;
  const clan = (data.clanBasicInfo && typeof data.clanBasicInfo === "object"
    ? data.clanBasicInfo
    : data.guild && typeof data.guild === "object"
      ? data.guild
      : {}) as Record<string, unknown>;
  const social = (data.socialInfo && typeof data.socialInfo === "object" ? data.socialInfo : {}) as Record<string, unknown>;

  const nickname = asStr(pick(basic, ["nickname", "ign", "name", "playerName", "AccountName"]));
  const level = asNum(pick(basic, ["level", "AccountLevel", "playerLevel"]));
  const likes = asNum(pick(basic, ["liked", "likes", "AccountLikes"]));
  const parsedRegion = asStr(pick(basic, ["region", "AccountRegion"])) ?? region.toUpperCase();
  const rank = asStr(pick(basic, ["rank", "brRank", "csRank", "rankingPoints", "AccountRank"]));
  const guildName = asStr(pick(clan, ["clanName", "name", "guildName"])) ?? asStr(pick(basic, ["clanName", "guildName"]));
  const guildLevel = asNum(pick(clan, ["clanLevel", "level", "guildLevel"]));
  const bio = asStr(pick(social, ["signature", "bio"])) ?? asStr(pick(basic, ["signature", "bio"]));

  if (!nickname && level === null && !guildName) return null;
  return {
    uid: asStr(pick(basic, ["accountId", "uid", "id"])) ?? uid,
    nickname,
    level,
    region: parsedRegion,
    likes,
    rank,
    guildName,
    guildLevel,
    bio,
  };
}

function buildExternalUrl(baseTemplate: string, uid: string, region: string, apiKey: string): URL {
  const hasUidPlaceholder = baseTemplate.includes("{uid}");
  const hasRegionPlaceholder = baseTemplate.includes("{region}");
  const replaced = baseTemplate
    .replaceAll("{uid}", encodeURIComponent(uid))
    .replaceAll("{region}", encodeURIComponent(region))
    .replaceAll("{key}", encodeURIComponent(apiKey));
  const url = new URL(replaced);
  if (!hasUidPlaceholder && !url.searchParams.has("uid") && !url.searchParams.has("id")) {
    url.searchParams.set("uid", uid);
  }
  if (!hasRegionPlaceholder && !url.searchParams.has("region")) {
    url.searchParams.set("region", region);
  }
  const queryParam = process.env.FREEFIRE_API_KEY_QUERY?.trim();
  if (queryParam && !url.searchParams.has(queryParam)) {
    url.searchParams.set(queryParam, apiKey);
  }
  return url;
}

/** Looks up a Free Fire UID via the configured FREEFIRE_API_URL & FREEFIRE_API_KEY. */
export async function lookupExternalFreeFireUid(uid: string, region: FreeFireRegion): Promise<ExternalUidLookup> {
  const apiKey = process.env.FREEFIRE_API_KEY?.trim() ?? "";
  const apiUrl = process.env.FREEFIRE_API_URL?.trim() ?? "";

  if (!apiKey || !apiUrl) {
    return {
      hasKey: Boolean(apiKey),
      configured: false,
      ok: false,
      error: !apiKey
        ? "FREEFIRE_API_KEY is not set."
        : "Set FREEFIRE_API_URL in .env to enable live Free Fire server lookups.",
      player: null,
    };
  }

  let target: URL;
  try {
    target = buildExternalUrl(apiUrl, uid, region, apiKey);
  } catch {
    return {
      hasKey: true,
      configured: true,
      ok: false,
      error: "FREEFIRE_API_URL is not a valid URL.",
      player: null,
    };
  }

  const headers: Record<string, string> = {
    accept: "application/json",
  };
  const customHeader = process.env.FREEFIRE_API_KEY_HEADER?.trim();
  if (customHeader) {
    headers[customHeader] = apiKey;
  } else {
    headers["x-api-key"] = apiKey;
    headers["authorization"] = `Bearer ${apiKey}`;
  }

  try {
    const res = await fetch(target, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      const msg = body && typeof body.error === "string" ? body.error : body && typeof body.message === "string" ? body.message : `HTTP ${res.status}`;
      return {
        hasKey: true,
        configured: true,
        ok: false,
        error: res.status === 404 ? "Player UID was not found on this region." : `Free Fire lookup failed (${msg}).`,
        player: null,
      };
    }
    const player = parseExternalPlayer(uid, region, body);
    if (!player) {
      return {
        hasKey: true,
        configured: true,
        ok: false,
        error: "No player record was returned for this UID and region.",
        player: null,
      };
    }
    return {
      hasKey: true,
      configured: true,
      ok: true,
      error: null,
      player,
    };
  } catch (e) {
    const msg = e instanceof Error && e.name === "TimeoutError" ? "Free Fire API timed out." : "Could not reach Free Fire lookup service.";
    return {
      hasKey: true,
      configured: true,
      ok: false,
      error: msg,
      player: null,
    };
  }
}

export async function verifyPlayerUid(rawUid: string, rawRegion?: string | null): Promise<UidVerificationResult> {
  const uid = normalizeUid(rawUid);
  const region = normalizeRegion(rawRegion);
  const [guild, external] = await Promise.all([lookupGuildUid(uid), lookupExternalFreeFireUid(uid, region)]);
  return {
    uid,
    region,
    checkedAt: new Date().toISOString(),
    guild,
    external,
  };
}
