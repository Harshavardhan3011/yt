"use server";
import { randomInt } from "node:crypto";
import { sql } from "@/lib/db";
import { actor, DENIED, fail, ok, type R } from "@/lib/action";
import { audit, rateLimit } from "@/lib/audit";
import { can, getSession } from "@/lib/auth/session";
import { BUILTINS, CHANCE_COMMANDS, FUN_COMMANDS, REPLY_MODES, ROUND_GAMES, botStatus, getYtConfig, queueAction, saveYtConfig } from "@/lib/ytbot";
import { clearOwnerToken } from "@/lib/ytowner";

/* ───────── form helpers ───────── */
const s = (f: FormData, k: string, max = 500) => String(f.get(k) ?? "").trim().slice(0, max);
const on = (f: FormData, k: string) => ["on", "true", "1"].includes(String(f.get(k) ?? ""));
const n = (f: FormData, k: string, lo: number, hi: number, d: number) => {
  const v = Number(f.get(k));
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 100) / 100)) : d;
};
const lines = (f: FormData, k: string, max = 200, each = 120) =>
  String(f.get(k) ?? "").split(/[\n,]/).map((x) => x.trim().slice(0, each)).filter(Boolean).slice(0, max);
const CHANNEL = /^UC[\w-]{20,24}$/;

/* ───────── general / security ───────── */
export async function saveGeneral(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.security");
  if (!u) return DENIED;
  const mode = s(f, "mode");
  if (!REPLY_MODES.some((m) => m.key === mode)) return fail("Pick a reply mode.");
  const prefix = s(f, "prefix", 1) || "!";
  if (!/^[!#$?.~]$/.test(prefix)) return fail("Prefix must be one of ! # $ ? . ~");
  const rawVideo = s(f, "manualVideoId", 300);
  const manualVideoId = rawVideo ? await parseVideoId(rawVideo) : "";
  if (manualVideoId === null) return fail("Forced live video must be a YouTube live link or the 11-character video ID.");
  const admins = lines(f, "admins", 30, 30);
  const bad = admins.find((a) => !CHANNEL.test(a));
  if (bad) return fail(`"${bad}" is not a YouTube channel ID (UC…).`);
  const patch = {
    enabled: on(f, "enabled"), mode, prefix, botName: s(f, "botName", 30) || "PG MANAGER", manualVideoId, admins,
    retentionDays: n(f, "retentionDays", 1, 90, 14),
  };
  await saveYtConfig(patch);
  await audit(u.id, "ytbot.settings", "general", { enabled: patch.enabled, mode, admins: admins.length });
  return ok("Saved. The bot picks this up within 30 seconds.");
}

export async function setMode(_: R, f: FormData): Promise<R> {
  const u = await actor(["ytbot.security", "ytbot.manage"]);
  if (!u) return DENIED;
  const mode = s(f, "mode");
  if (!REPLY_MODES.some((m) => m.key === mode)) return fail("Unknown mode.");
  await saveYtConfig({ mode });
  await audit(u.id, "ytbot.mode", mode);
  // Choosing a talking mode is an explicit "go": also lift a MANUAL pause (an emergency stop stays until lifted on purpose).
  const { status } = await botStatus();
  if (["smart", "mention", "commands"].includes(mode) && status?.paused && status.pause?.kind !== "emergency") {
    await queueAction("resume", {}, u.id);
    await audit(u.id, "ytbot.resume", "bot", { via: "mode" });
    return ok(`Mode: ${mode}. Replies were paused — resumed too.`);
  }
  return ok(status?.pause?.kind === "emergency" ? `Mode: ${mode}. Emergency stop is still active.` : `Mode: ${mode}.`);
}

export async function setEnabled(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.security");
  if (!u) return DENIED;
  const enabled = s(f, "enabled") === "true";
  await saveYtConfig({ enabled });
  await audit(u.id, enabled ? "ytbot.enable" : "ytbot.disable", "module");
  return ok(enabled ? "Bot enabled." : "Bot disabled.");
}

export async function saveLimits(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.security");
  if (!u) return DENIED;
  const budget = n(f, "dailyBudget", 100, 1_000_000, 10000);
  const patch = {
    send: {
      minGapSeconds: n(f, "minGapSeconds", 1, 120, 4), maxPerMinute: n(f, "maxPerMinute", 1, 30, 8), maxPerStream: n(f, "maxPerStream", 1, 5000, 600),
      queueMax: n(f, "queueMax", 1, 200, 25), staleSeconds: n(f, "staleSeconds", 10, 3600, 90),
    },
    quota: {
      dailyBudget: budget, reserveUnits: n(f, "reserveUnits", 0, budget, 1500), expectedStreamHours: n(f, "expectedStreamHours", 0.5, 24, 4),
      minPollSeconds: n(f, "minPollSeconds", 2, 120, 6), maxPollSeconds: n(f, "maxPollSeconds", 2, 600, 30), searchFallback: on(f, "searchFallback"),
      costs: {
        list: n(f, "cost_list", 0, 1000, 5), insert: n(f, "cost_insert", 0, 1000, 50), delete: n(f, "cost_delete", 0, 1000, 50), ban: n(f, "cost_ban", 0, 1000, 50),
        unban: n(f, "cost_unban", 0, 1000, 50), videos: n(f, "cost_videos", 0, 1000, 1), channels: n(f, "cost_channels", 0, 1000, 1), search: n(f, "cost_search", 0, 1000, 100),
      },
    },
  };
  await saveYtConfig(patch);
  await audit(u.id, "ytbot.settings", "limits", { budget });
  return ok("Limits saved.");
}

export async function saveBridge(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.security");
  if (!u) return DENIED;
  const channel = s(f, "discordChannelId", 25);
  if (channel && !/^\d{17,22}$/.test(channel)) return fail("Discord channel ID must be a number (17–22 digits).");
  if (on(f, "enabled") && !channel) return fail("Set the Discord channel ID before enabling the bridge.");
  await saveYtConfig({ bridge: { enabled: on(f, "enabled"), discordChannelId: channel, includeBot: on(f, "includeBot") } });
  await audit(u.id, "ytbot.settings", "bridge", { enabled: on(f, "enabled") });
  return ok("Bridge saved.");
}

export async function botControl(_: R, f: FormData): Promise<R> {
  const op = s(f, "op");
  const perm = op === "test" ? ["ytbot.view", "ytbot.manage"] : ["pause", "resume", "refresh_live"].includes(op) ? ["ytbot.security", "ytbot.moderate"] : "ytbot.security";
  const u = await actor(perm);
  if (!u) return DENIED;
  if (!["reconnect", "reload", "pause", "resume", "set_video", "test", "prune", "verify_identity", "emergency_stop", "dry_run_on", "dry_run_off", "refresh_live"].includes(op)) return fail("Unknown action.");
  if (op === "resume") {
    // only Owner/security staff may lift an emergency stop
    const { status } = await botStatus();
    if (status?.pause?.kind === "emergency" && !can(u, "ytbot.security")) return fail("Only the Owner can lift an emergency stop.");
  }
  if (op === "dry_run_on" || op === "dry_run_off") {
    const id = await queueAction("dry_run", { on: op === "dry_run_on" }, u.id);
    await audit(u.id, "ytbot.dry_run", op === "dry_run_on" ? "on" : "off");
    return ok(op === "dry_run_on" ? "Dry run ON — the bot simulates sends, deletes and bans." : "Dry run OFF — the bot posts for real.", { actionId: id });
  }
  const payload: Record<string, unknown> = {};
  if (op === "set_video") {
    const id = s(f, "videoId", 20);
    if (id && !/^[\w-]{11}$/.test(id)) return fail("Video ID must be 11 characters.");
    payload.videoId = id;
  }
  if (op === "test") {
    payload.text = s(f, "text", 200);
    payload.level = ["everyone", "member", "moderator", "owner"].includes(s(f, "level")) ? s(f, "level") : "everyone";
    if (!payload.text) return fail("Type a message to test.");
  }
  const id = await queueAction(op, payload, u.id);
  if (op !== "test") await audit(u.id, `ytbot.${op}`, "bot", payload);
  return ok(
    op === "test"
      ? "Test queued — the result appears below within a few seconds."
      : op === "verify_identity"
        ? "Identity check queued — refresh in a few seconds."
        : op === "emergency_stop"
          ? "Emergency stop sent — nothing will be posted, deleted or banned until you resume."
          : "Sent to the bot — the status updates once the bot confirms.",
    { actionId: id },
  );
}

/** Accepts a YouTube watch / live / youtu.be / Studio link or a bare 11-character video ID. */
export async function parseVideoId(input: string): Promise<string | null> {
  const v = input.trim();
  if (/^[\w-]{11}$/.test(v)) return v;
  try {
    const u = new URL(v.startsWith("http") ? v : `https://${v}`);
    if (!/(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname)) return null;
    const q = u.searchParams.get("v");
    if (q && /^[\w-]{11}$/.test(q)) return q;
    const m = u.pathname.match(/(?:^\/|\/(?:live|shorts|embed|video|v)\/)([\w-]{11})(?:\/|$)/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/** Join a specific stream now (unlisted, scheduled or anything detection missed). Empty = back to auto-detect. */
export async function joinStream(_: R, f: FormData): Promise<R> {
  const u = await actor(["ytbot.security", "ytbot.moderate"]);
  if (!u) return DENIED;
  const raw = s(f, "link", 300);
  const videoId = raw ? await parseVideoId(raw) : "";
  if (raw && !videoId) return fail("Paste a YouTube live link (youtube.com/live/…, youtu.be/…, watch?v=…) or the 11-character video ID.");
  await queueAction("set_video", { videoId }, u.id);
  await audit(u.id, "ytbot.set_video", "bot", { videoId });
  return ok(videoId ? "Sent — the bot joins that live chat within a few seconds (works for unlisted and scheduled streams too)." : "Back to automatic stream detection.");
}

export async function disconnectOwner(_: R): Promise<R> {
  const u = await actor("ytbot.security");
  if (!u) return DENIED;
  await clearOwnerToken();
  await audit(u.id, "ytbot.owner_disconnect", "youtube");
  return ok("YouTube channel disconnected and the token revoked.");
}

/* ───────── AI + knowledge ───────── */
export async function saveAi(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const persona = s(f, "persona", 1200);
  if (persona.length < 20) return fail("Persona is too short.");
  await saveYtConfig({
    mentionNames: lines(f, "mentionNames", 20, 30).map((x) => x.toLowerCase()),
    ai: {
      enabled: on(f, "enabled"), model: s(f, "model", 80), persona, extraRules: s(f, "extraRules", 600),
      replyToGreetings: on(f, "replyToGreetings"), welcomeFirstTimers: on(f, "welcomeFirstTimers"), answerQuestions: on(f, "answerQuestions"),
      maxRepliesPerMinute: n(f, "maxRepliesPerMinute", 0, 20, 4), perUserCooldownSeconds: n(f, "perUserCooldownSeconds", 60, 3600, 60),
      minGapSeconds: n(f, "minGapSeconds", 0, 600, 12), maxLength: n(f, "maxLength", 40, 150, 150),
      aiPerMinute: n(f, "aiPerMinute", 0, 10, 2), aiPerHour: n(f, "aiPerHour", 0, 300, 30), aiPerDay: n(f, "aiPerDay", 0, 2000, 200),
      dailyTokenBudget: n(f, "dailyTokenBudget", 0, 1_000_000, 30000), contextMessages: n(f, "contextMessages", 0, 2, 2),
    },
  });
  await audit(u.id, "ytbot.settings", "ai");
  return ok("AI settings saved.");
}

export async function saveKnowledge(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const id = s(f, "id", 40);
  const topic = s(f, "topic", 60);
  const text = s(f, "text", 400);
  if (!topic || !text) return fail("Topic and answer are required.");
  const keywords = lines(f, "keywords", 20, 30).map((k) => k.toLowerCase());
  if (id) await sql`update ytbot_knowledge set topic = ${topic}, text = ${text}, keywords = ${keywords}, updated_at = now() where id = ${id}`;
  else await sql`insert into ytbot_knowledge (topic, text, keywords) values (${topic}, ${text}, ${keywords})`;
  await audit(u.id, "ytbot.knowledge", topic);
  return ok("Knowledge saved. The bot refreshes it within 10 minutes (or press Reload).");
}

export async function knowledgeAction(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const id = s(f, "id", 40);
  const op = s(f, "op");
  if (op === "delete") await sql`delete from ytbot_knowledge where id = ${id}`;
  else if (op === "toggle") await sql`update ytbot_knowledge set enabled = not enabled, updated_at = now() where id = ${id}`;
  else return fail("Unknown action.");
  await audit(u.id, `ytbot.knowledge.${op}`, id);
  return ok("Done.");
}

/* ───────── commands ───────── */
export async function saveCommand(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const id = s(f, "id", 40);
  const name = s(f, "name", 32).toLowerCase().replace(/^!/, "");
  if (!/^[\p{L}\p{N}_-]{1,32}$/u.test(name)) return fail("Command name: letters, numbers, - or _ (no spaces).");
  const aliases = [...new Set(lines(f, "aliases", 10, 32).map((a) => a.toLowerCase().replace(/^!/, "")))].filter((a) => /^[\p{L}\p{N}_-]{1,32}$/u.test(a) && a !== name);
  const type = s(f, "type") === "builtin" ? "builtin" : "text";
  const builtin = type === "builtin" ? s(f, "builtin", 30) : null;
  if (type === "builtin" && !BUILTINS.includes(builtin!)) return fail("Pick a built-in action.");
  const response = s(f, "response", 200);
  if (type === "text" && !response) return fail("Text commands need a response.");
  const permission = ["everyone", "member", "moderator", "admin", "owner"].includes(s(f, "permission")) ? s(f, "permission") : "everyone";
  const vals = {
    name, aliases, type, builtin, response, description: s(f, "description", 100), permission,
    user_cooldown: n(f, "userCooldown", 0, 86400, 5), global_cooldown: n(f, "globalCooldown", 0, 86400, 3), cost: n(f, "cost", 0, 1_000_000, 0),
  };
  const clash = await sql<{ name: string }[]>`
    select name from ytbot_commands where (${id ? sql`id <> ${id}` : sql`true`})
      and (name = ${name} or name = any(${aliases}) or ${name} = any(aliases) or aliases && ${aliases}::text[])`;
  if (clash.length) return fail(`Name or alias already used by !${clash[0].name}.`);
  if (id) {
    await sql`update ytbot_commands set name = ${vals.name}, aliases = ${vals.aliases}, type = ${vals.type}, builtin = ${vals.builtin}, response = ${vals.response},
      description = ${vals.description}, permission = ${vals.permission}, user_cooldown = ${vals.user_cooldown}, global_cooldown = ${vals.global_cooldown},
      cost = ${vals.cost}, updated_at = now() where id = ${id}`;
  } else {
    await sql`insert into ytbot_commands ${sql(vals)}`;
  }
  await audit(u.id, "ytbot.command", name, { type, permission });
  return ok(`!${name} saved.`);
}

export async function commandAction(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const id = s(f, "id", 40);
  const op = s(f, "op");
  if (op === "toggle") await sql`update ytbot_commands set enabled = not enabled, updated_at = now() where id = ${id}`;
  else if (op === "delete") await sql`delete from ytbot_commands where id = ${id}`;
  else return fail("Unknown action.");
  await audit(u.id, `ytbot.command.${op}`, id);
  return ok("Done.");
}

/* ───────── timers + events ───────── */
export async function saveTimer(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const id = s(f, "id", 40);
  const name = s(f, "name", 60);
  const messages = String(f.get("messages") ?? "").split("\n").map((m) => m.trim().slice(0, 200)).filter(Boolean).slice(0, 10);
  if (!name || !messages.length) return fail("Name and at least one message are required.");
  const interval = n(f, "intervalMinutes", 2, 720, 20);
  const minLines = n(f, "minChatLines", 0, 1000, 10);
  if (id) await sql`update ytbot_timers set name = ${name}, messages = ${messages}, interval_minutes = ${interval}, min_chat_lines = ${minLines}, updated_at = now() where id = ${id}`;
  else await sql`insert into ytbot_timers (name, messages, interval_minutes, min_chat_lines, sort) values (${name}, ${messages}, ${interval}, ${minLines}, (select coalesce(max(sort), 0) + 1 from ytbot_timers))`;
  await audit(u.id, "ytbot.timer", name);
  return ok("Timer saved.");
}

export async function timerAction(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const id = s(f, "id", 40);
  const op = s(f, "op");
  if (op === "toggle") await sql`update ytbot_timers set enabled = not enabled, updated_at = now() where id = ${id}`;
  else if (op === "delete") await sql`delete from ytbot_timers where id = ${id}`;
  else return fail("Unknown action.");
  await audit(u.id, `ytbot.timer.${op}`, id);
  return ok("Done.");
}

export async function saveEvents(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const keys = ["superChat", "superSticker", "newMember", "milestone", "gifting", "streamStart"] as const;
  await saveYtConfig({ events: Object.fromEntries(keys.map((k) => [k, s(f, k, 200)])) });
  await audit(u.id, "ytbot.settings", "events");
  return ok("Event messages saved. Leave a field empty to stay silent for that event.");
}

/* ───────── games + coins ───────── */
export async function saveGames(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const all = [...ROUND_GAMES.map((g) => g.key), ...FUN_COMMANDS, ...CHANCE_COMMANDS];
  const disabled = all.filter((k) => !on(f, `game_${k}`));
  await saveYtConfig({
    games: {
      enabled: on(f, "enabled"), disabled, funCommands: on(f, "funCommands"), roundSeconds: n(f, "roundSeconds", 10, 600, 45), reward: n(f, "reward", 0, 10000, 25),
      autoStartMinutes: n(f, "autoStartMinutes", 0, 240, 0), userCooldownSeconds: n(f, "userCooldownSeconds", 0, 3600, 20),
    },
  });
  await audit(u.id, "ytbot.settings", "games", { disabled: disabled.length });
  return ok("Games saved.");
}

export async function gameAction(_: R, f: FormData): Promise<R> {
  const u = await actor(["ytbot.manage", "ytbot.moderate"]);
  if (!u) return DENIED;
  const op = s(f, "op");
  const game = s(f, "game", 20) || "random";
  if (op === "start" && game !== "random" && !ROUND_GAMES.some((g) => g.key === game)) return fail("Unknown game.");
  await queueAction(op === "stop" ? "game_stop" : "game_start", { game }, u.id);
  await audit(u.id, `ytbot.game.${op}`, game);
  return ok(op === "stop" ? "Stopping the round…" : "Starting a round… (needs the bot connected to a live chat)");
}

export async function saveCoins(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const cfg = await getYtConfig();
  const wantChance = on(f, "chanceGamesEnabled");
  // turning chance-based games ON needs the security permission (Super Admin / Owner)
  if (wantChance && !cfg.coins.chanceGamesEnabled && !can(u, "ytbot.security")) return fail("Only Super Admin / Owner can enable chance games.");
  await saveYtConfig({
    coins: {
      enabled: on(f, "enabled"), name: s(f, "name", 30) || "PG Coins", short: s(f, "short", 6) || "PGC",
      perMessage: n(f, "perMessage", 0, 1000, 2), messageCooldownSeconds: n(f, "messageCooldownSeconds", 0, 3600, 60), firstMessageBonus: n(f, "firstMessageBonus", 0, 10000, 10),
      daily: n(f, "daily", 0, 100000, 50), memberMultiplier: n(f, "memberMultiplier", 1, 10, 2), superChatBonus: n(f, "superChatBonus", 0, 100000, 200),
      newMemberBonus: n(f, "newMemberBonus", 0, 100000, 300), giveEnabled: on(f, "giveEnabled"), giveMax: n(f, "giveMax", 1, 1_000_000, 500),
      chanceGamesEnabled: wantChance, maxBet: n(f, "maxBet", 1, 100000, 100),
    },
  });
  await audit(u.id, "ytbot.settings", "coins", { chance: wantChance });
  return ok("Currency settings saved.");
}

export async function adjustCoins(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.coins");
  if (!u) return DENIED;
  const channelId = s(f, "channelId", 30);
  if (!CHANNEL.test(channelId)) return fail("Pick a viewer.");
  const delta = Math.trunc(Number(f.get("delta")));
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) return fail("Amount must be a non-zero whole number.");
  const reason = s(f, "reason", 60) || "admin adjust";
  await queueAction("coins_adjust", { channelId, delta, reason }, u.id);
  await audit(u.id, "ytbot.coins", channelId, { delta, reason });
  return ok("Sent to the bot — balance updates within a few seconds.");
}

/* ───────── moderation ───────── */
export async function saveModeration(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.manage");
  if (!u) return DENIED;
  const patterns = lines(f, "bannedPatterns", 100, 200).filter((p) => p.length <= 200);
  for (const p of patterns) {
    try { new RegExp(p, "iu"); } catch { return fail(`Invalid pattern: ${p}`); }
  }
  const domains = lines(f, "allowedDomains", 50, 80).map((d) => d.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0]);
  await saveYtConfig({
    moderation: {
      enabled: on(f, "enabled"), exemptMembers: on(f, "exemptMembers"), blockLinks: on(f, "blockLinks"), allowLinksForMembers: on(f, "allowLinksForMembers"),
      allowedDomains: domains, capsPercent: n(f, "capsPercent", 30, 100, 75), capsMinLength: n(f, "capsMinLength", 4, 200, 12), maxRepeatChars: n(f, "maxRepeatChars", 4, 50, 12),
      maxEmojis: n(f, "maxEmojis", 1, 200, 15), maxMessageLength: n(f, "maxMessageLength", 20, 500, 200), spamRepeatCount: n(f, "spamRepeatCount", 2, 20, 3),
      spamWindowSeconds: n(f, "spamWindowSeconds", 5, 600, 30), floodMessages: n(f, "floodMessages", 2, 50, 6), floodWindowSeconds: n(f, "floodWindowSeconds", 2, 120, 10),
      bannedWords: lines(f, "bannedWords", 500, 60), bannedPatterns: patterns, deleteViolations: on(f, "deleteViolations"), autoTimeout: on(f, "autoTimeout"),
      timeoutSeconds: n(f, "timeoutSeconds", 10, 86400, 300), aiAssist: on(f, "aiAssist"), reviewUncertain: on(f, "reviewUncertain"), warnInChat: on(f, "warnInChat"),
    },
  });
  await audit(u.id, "ytbot.settings", "moderation");
  return ok("Moderation settings saved.");
}

export async function modDecide(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.moderate");
  if (!u) return DENIED;
  const id = Math.trunc(Number(f.get("id")));
  const approve = s(f, "op") === "approve";
  const item = (await sql<{ suggested: string; status: string; decision_requested: boolean }[]>`select suggested, status, decision_requested from ytbot_mod_queue where bot_id = ${id}`)[0];
  if (!item) return fail("Not found.");
  if (item.status !== "pending") return fail(`Already ${item.status}.`);
  if (item.decision_requested) return fail("A decision is already on its way to the bot.");
  const action = approve ? (s(f, "action") || item.suggested) : undefined;
  // permanent bans always need the higher permission
  if (approve && action === "ban" && !can(u, "ytbot.security")) return fail("Permanent bans need Super Admin / Owner approval.");
  await sql`update ytbot_mod_queue set decision_requested = true where bot_id = ${id}`;
  await queueAction("mod_decide", { queueId: id, approve, action }, u.id);
  await audit(u.id, approve ? "ytbot.mod.approve" : "ytbot.mod.reject", String(id), { action });
  return ok(approve ? "Approved — the bot will act within a few seconds." : "Rejected.");
}

export async function modAction(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.moderate");
  if (!u) return DENIED;
  const action = s(f, "action");
  if (!["delete", "timeout", "ban"].includes(action)) return fail("Unknown action.");
  const channelId = s(f, "channelId", 30);
  if (!CHANNEL.test(channelId)) return fail("Missing viewer.");
  const payload = {
    action, channelId, messageId: s(f, "messageId", 120) || undefined, displayName: s(f, "displayName", 100), text: s(f, "text", 300),
    seconds: n(f, "seconds", 10, 86400, 300), reason: s(f, "reason", 120) || "manual",
  };
  if (action === "delete" && !payload.messageId) return fail("No message to delete.");
  await queueAction("mod_action", payload, u.id);
  await audit(u.id, `ytbot.mod.${action}`, channelId, { seconds: action === "timeout" ? payload.seconds : undefined });
  return ok(action === "ban" ? "Ban request added to the review queue — a Super Admin must approve it." : "Sent to the bot.");
}

/* ───────── message sender ───────── */
export async function sendChat(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.send");
  if (!u) return DENIED;
  if (!rateLimit(`ytbot-send:${u.id}`, 10, 60_000)) return fail("Slow down — max 10 messages a minute.");
  const text = s(f, "text", 200);
  if (!text) return fail("Type a message.");
  const at = s(f, "at", 20);
  let runAfter: Date | undefined;
  if (at) {
    // datetime-local is entered in IST
    runAfter = new Date(`${at}:00+05:30`);
    if (Number.isNaN(runAfter.getTime())) return fail("Invalid schedule time.");
    if (runAfter.getTime() < Date.now() - 60_000) return fail("Schedule time is in the past.");
  }
  await queueAction("send_message", { text, allowLinks: on(f, "allowLinks") }, u.id, runAfter);
  await audit(u.id, "ytbot.send", runAfter ? "scheduled" : "now", { length: text.length, at: runAfter?.toISOString() });
  return ok(runAfter ? "Scheduled." : "Queued — it goes out within a few seconds if the bot is connected to a live chat.");
}

export async function cancelAction(_: R, f: FormData): Promise<R> {
  const u = await actor("ytbot.send");
  if (!u) return DENIED;
  const id = Math.trunc(Number(f.get("id")));
  const r = await sql`update ytbot_actions set status = 'cancelled', done_at = now() where id = ${id} and status = 'pending' returning id`;
  if (!r.length) return fail("Already sent or not found.");
  await audit(u.id, "ytbot.send.cancel", String(id));
  return ok("Cancelled.");
}

/* ───────── viewer account linking (any signed-in user) ───────── */
export async function createYtLinkCode(_: R): Promise<R> {
  const sess = await getSession();
  if (!sess) return fail("Sign in first.");
  if (!rateLimit(`ytlink:${sess.user.id}`, 5, 10 * 60_000)) return fail("Too many codes — wait a few minutes.");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("");
  await sql`delete from ytbot_link_codes where user_id = ${sess.user.id}`;
  await sql`insert into ytbot_link_codes (code, user_id, expires_at) values (${code}, ${sess.user.id}, now() + interval '15 minutes')`;
  return { ok: true, message: `Type !link ${code} in PAVANI's YouTube live chat within 15 minutes.`, data: { code } };
}

export async function unlinkYoutube(_: R): Promise<R> {
  const sess = await getSession();
  if (!sess) return fail("Sign in first.");
  await sql`delete from ytbot_links where user_id = ${sess.user.id}`;
  await audit(sess.user.id, "ytbot.unlink", sess.user.id);
  return ok("YouTube channel unlinked.");
}
