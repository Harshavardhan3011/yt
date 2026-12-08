import "server-only";
import { sql } from "@/lib/db";
import { getKv, setKv } from "@/lib/settings";

/**
 * Bujjiii YouTube live-chat bot — website side.
 * The bot (Bujjiii repo, SQLite) merges this config over its own defaults, so every key is optional.
 * Keep these defaults in sync with Bujjiii/src/youtube/defaults.js.
 */
export const REPLY_MODES = [
  { key: "smart", label: "Smart", hint: "Commands + replies only when a message is clearly for the bot (mentions, stream questions, first-time greetings)." },
  { key: "mention", label: "Mention only", hint: "Commands + AI replies only when someone mentions PG MANAGER." },
  { key: "commands", label: "Commands only", hint: "Only !commands and games. No AI, no event messages." },
  { key: "moderation", label: "Moderation only", hint: "Silent: moderates chat and counts coins, never talks (except moderation warnings)." },
  { key: "silent", label: "Silent", hint: "Reads chat, moderates and logs. Never posts." },
  { key: "disabled", label: "Disabled", hint: "Does nothing at all." },
] as const;
export type ReplyMode = (typeof REPLY_MODES)[number]["key"];

export type YtBotConfig = {
  enabled: boolean;
  mode: ReplyMode;
  prefix: string;
  botName: string;
  mentionNames: string[];
  manualVideoId: string;
  admins: string[];
  retentionDays: number;
  ai: {
    enabled: boolean; model: string; persona: string; extraRules: string; languages?: string[]; replyToGreetings: boolean; welcomeFirstTimers: boolean;
    answerQuestions: boolean; maxRepliesPerMinute: number; perUserCooldownSeconds: number; minGapSeconds: number; maxLength: number;
  };
  send: { minGapSeconds: number; maxPerMinute: number; maxPerStream: number; queueMax: number; staleSeconds: number };
  quota: {
    dailyBudget: number; reserveUnits: number; expectedStreamHours: number; minPollSeconds: number; maxPollSeconds: number; searchFallback: boolean;
    costs: Record<"list" | "insert" | "delete" | "ban" | "unban" | "videos" | "channels" | "search", number>;
  };
  coins: {
    enabled: boolean; name: string; short: string; perMessage: number; messageCooldownSeconds: number; firstMessageBonus: number; daily: number;
    memberMultiplier: number; superChatBonus: number; newMemberBonus: number; giveEnabled: boolean; giveMax: number; chanceGamesEnabled: boolean; maxBet: number;
  };
  games: { enabled: boolean; disabled: string[]; autoStartMinutes: number; roundSeconds: number; reward: number; funCommands: boolean; userCooldownSeconds: number };
  moderation: {
    enabled: boolean; exemptMembers: boolean; blockLinks: boolean; allowLinksForMembers: boolean; allowedDomains: string[]; capsPercent: number; capsMinLength: number;
    maxRepeatChars: number; maxEmojis: number; maxMessageLength: number; spamRepeatCount: number; spamWindowSeconds: number; floodMessages: number;
    floodWindowSeconds: number; bannedWords: string[]; bannedPatterns: string[]; deleteViolations: boolean; autoTimeout: boolean; timeoutSeconds: number;
    aiAssist: boolean; reviewUncertain: boolean; warnInChat: boolean;
  };
  events: { superChat: string; superSticker: string; newMember: string; milestone: string; gifting: string; streamStart: string };
  bridge: { enabled: boolean; discordChannelId: string; includeBot: boolean };
};

export const DEFAULT_YTBOT: YtBotConfig = {
  enabled: false,
  mode: "smart",
  prefix: "!",
  botName: "PG MANAGER",
  mentionNames: ["pg manager", "pgmanager", "manager"],
  manualVideoId: "",
  admins: [],
  retentionDays: 14,
  ai: {
    enabled: true,
    model: "",
    persona: "You are PG MANAGER (Pavani Gaming Manager), the helpful, concise live-chat manager for PAVANI GAMING (a Telugu Free Fire streamer). You assist viewers, keep chat welcoming, and stay strictly on stream topics.",
    extraRules: "",
    languages: ["telugu", "tenglish", "english", "hindi"],
    replyToGreetings: true,
    welcomeFirstTimers: true,
    answerQuestions: true,
    maxRepliesPerMinute: 4,
    perUserCooldownSeconds: 60,
    minGapSeconds: 12,
    maxLength: 150,
  },
  send: { minGapSeconds: 4, maxPerMinute: 8, maxPerStream: 600, queueMax: 25, staleSeconds: 90 },
  quota: {
    dailyBudget: 10000, reserveUnits: 1500, expectedStreamHours: 4, minPollSeconds: 6, maxPollSeconds: 30, searchFallback: false,
    costs: { list: 5, insert: 50, delete: 50, ban: 50, unban: 50, videos: 1, channels: 1, search: 100 },
  },
  coins: {
    enabled: true, name: "PG Coins", short: "PGC", perMessage: 2, messageCooldownSeconds: 60, firstMessageBonus: 10, daily: 50, memberMultiplier: 2,
    superChatBonus: 200, newMemberBonus: 300, giveEnabled: true, giveMax: 500, chanceGamesEnabled: false, maxBet: 100,
  },
  games: { enabled: true, disabled: [], autoStartMinutes: 0, roundSeconds: 45, reward: 25, funCommands: true, userCooldownSeconds: 20 },
  moderation: {
    enabled: true, exemptMembers: false, blockLinks: true, allowLinksForMembers: false, allowedDomains: ["youtube.com", "youtu.be", "payxa.in"],
    capsPercent: 75, capsMinLength: 12, maxRepeatChars: 12, maxEmojis: 15, maxMessageLength: 200, spamRepeatCount: 3, spamWindowSeconds: 30,
    floodMessages: 6, floodWindowSeconds: 10, bannedWords: [], bannedPatterns: [], deleteViolations: true, autoTimeout: false, timeoutSeconds: 300,
    aiAssist: false, reviewUncertain: true, warnInChat: true,
  },
  events: {
    superChat: "Awww tq soooo much {user} for the {amount} Super Chat 🥹💖 PAVANI loves you 🫶✨",
    superSticker: "Tq {user} for the {amount} Super Sticker 🥰💜 So cute ✨",
    newMember: "Welcome to the PG family {user} 🥳💖 Member ayyinanduku chala chala thanks 🫶✨",
    milestone: "{user} {months} months member ga unnaru 🥹🏆 Mee love ki thanks 💜✨",
    gifting: "{user} {count} memberships gift chesaru 🎁🥹 Absolute legend 💖✨",
    streamStart: "PG MANAGER vachesindi 🥳💜 PAVANI is LIVE! Commands: !help · Links: !socials · Website: !site ✨ Enjoy cheyandi 🫶",
  },
  bridge: { enabled: false, discordChannelId: "", includeBot: false },
};

export const ROUND_GAMES: { key: string; label: string }[] = [
  { key: "trivia", label: "Trivia" }, { key: "math", label: "Quick math" }, { key: "scramble", label: "Unscramble" }, { key: "guess", label: "Guess the number" },
  { key: "emoji", label: "Emoji riddle" }, { key: "fasttype", label: "Fast type" }, { key: "reverse", label: "Reverse word" }, { key: "sequence", label: "Number sequence" },
  { key: "truefalse", label: "True or false" }, { key: "oddone", label: "Odd one out" }, { key: "capital", label: "Capital city" }, { key: "count", label: "Letter count" },
  { key: "weapon", label: "Guess the weapon" },
];
export const FUN_COMMANDS = ["8ball", "rate", "ship", "hug", "roast", "compliment", "fact", "joke", "dice", "flip", "rps"];
export const CHANCE_COMMANDS = ["gamble", "slots", "betflip"];
export const BUILTINS = ["help", "socials", "guild", "uid", "schedule", "uptime", "coins", "daily", "top", "give", "games", "ask", "link", "poll", "vote", "startgame", "endgame", "pause", "resume", "addcoins"];

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isObj(patch)) return structuredClone(base);
  const out = structuredClone(base) as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : structuredClone(v);
  }
  return out as T;
}

export async function getYtConfig(): Promise<YtBotConfig> {
  return deepMerge(DEFAULT_YTBOT, (await getKv("ytbot.config")) ?? {});
}

/** Store only the patch over defaults' shape (full object is fine; bot clamps every number again). */
export async function saveYtConfig(patch: Partial<YtBotConfig> | Record<string, unknown>) {
  const current = (await getKv<Record<string, unknown>>("ytbot.config")) ?? {};
  const next = deepMerge(current, patch);
  await setKv("ytbot.config", next);
  return deepMerge(DEFAULT_YTBOT, next);
}

export async function getYtState<T = any>(key: string): Promise<T | null> {
  const rows = await sql<{ value: T }[]>`select value from ytbot_state where key = ${key}`;
  return rows[0]?.value ?? null;
}

export async function setYtState(key: string, value: unknown) {
  await sql`insert into ytbot_state (key, value, updated_at) values (${key}, ${sql.json(value as never)}, now())
            on conflict (key) do update set value = excluded.value, updated_at = now()`;
}

export type YtStatus = {
  version: string; state: string; enabled: boolean; mode: string; paused: boolean; dryRun: boolean;
  live: { videoId: string; title: string; startedAt: string; joinedAt: string } | null;
  identity: {
    id?: string | null;
    title: string | null;
    expectedId?: string | null;
    ok: boolean;
    checkedAt?: string | null;
    reason?: string | null;
  } | null;
  credentials: Record<string, boolean>;
  ai: { provider: string; model: string; hasKey: boolean; usable: boolean };
  quota: { day: string; used: number; calls: number; budget: number; reserve: number; exhausted: boolean; breakdown: Record<string, number> };
  pollMs: number | null; lastPollAt: string | null; queue: number; lastError: string | null; lastErrorAt: string | null;
  lastConfigAt: string | null; knowledgeAt: string | null; uptimeSec: number;
  counters: { processed: number; replies: number; commands: number; aiReplies: number; moderated: number };
  games: { rounds: { key: string; label: string; enabled: boolean }[]; active: { game: string; prompt: string; endsAt: string } | null };
  coins: { viewers: number; circulating: number; earned: number };
};

/** Last status pushed by the bot + how old it is. Older than 90 s = bot offline. */
export async function botStatus() {
  const rows = await sql<{ value: YtStatus; updated_at: Date }[]>`select value, updated_at from ytbot_state where key = 'status'`;
  const r = rows[0];
  if (!r) return { status: null, ageSec: null as number | null, online: false };
  const ageSec = Math.round((Date.now() - new Date(r.updated_at).getTime()) / 1000);
  return { status: r.value, ageSec, online: ageSec < 90 };
}

/** Queue an admin action for the bot. */
export async function queueAction(type: string, payload: Record<string, unknown>, userId: string | null, runAfter?: Date) {
  const [row] = await sql<{ id: string }[]>`
    insert into ytbot_actions (type, payload, created_by, run_after)
    values (${type}, ${sql.json(payload as never)}, ${userId}, ${runAfter ?? new Date()}) returning id`;
  return row.id;
}

export const STATE_LABELS: Record<string, { label: string; tone: "ok" | "bad" | "warn" | "fire" }> = {
  live: { label: "Connected to live chat", tone: "ok" },
  offline: { label: "Waiting for a live stream", tone: "warn" },
  disabled: { label: "Disabled", tone: "warn" },
  stopped: { label: "Stopped", tone: "bad" },
  missing_credentials: { label: "Missing YouTube chat credentials", tone: "bad" },
  auth_error: { label: "YouTube auth error", tone: "bad" },
  identity_mismatch: { label: "Token belongs to the wrong channel", tone: "bad" },
  quota_exhausted: { label: "Daily quota budget used", tone: "bad" },
  error: { label: "Error — retrying", tone: "bad" },
};
