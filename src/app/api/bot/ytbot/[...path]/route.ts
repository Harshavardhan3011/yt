import { sql } from "@/lib/db";
import { safeEqual } from "@/lib/auth/crypto";
import { audit } from "@/lib/audit";
import { awardFor } from "@/lib/xp";
import { getSettings } from "@/lib/settings";
import { getChannel, listVideos, upcomingStreams } from "@/lib/youtube";
import { siteUrl } from "@/lib/utils";
import { normalizeSocial } from "@/lib/social";
import { REPLY_MODES, getYtConfig, saveYtConfig, setYtState, getYtState, ytConfigVersion } from "@/lib/ytbot";
import { botStreams } from "@/lib/ytowner";

export const dynamic = "force-dynamic";

/**
 * Private API for the Bujjiii YouTube chat bot (Bearer BOT_API_SECRET, same as /api/bot/*).
 *   GET  config | knowledge | poll | streams
 *   POST sync | actions/claim | actions/ack | config | link | vote
 * Only PUBLIC website data is exposed in `knowledge`. Viewer messages can never change settings:
 * POST config is only used by staff-gated Discord /ytbot and only accepts enabled/mode.
 */
function authorized(req: Request) {
  const secret = process.env.BOT_API_SECRET;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!secret && !!got && safeEqual(got, secret);
}
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
const ist = (d: Date | string | null) => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST" : "");
const str = (v: unknown, n = 500) => (v == null ? null : String(v).slice(0, n));
const ts = (v: unknown) => {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
const int = (v: unknown) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!authorized(req)) return json({ error: "unauthorized" }, 401);
  const [route] = (await ctx.params).path;

  if (route === "config") {
    const [config, commands, timers, version] = await Promise.all([
      getYtConfig(),
      sql<{ name: string; aliases: string[]; type: string; builtin: string | null; response: string; description: string; permission: string; user_cooldown: number; global_cooldown: number; cost: number; enabled: boolean }[]>`
        select name, aliases, type, builtin, response, description, permission, user_cooldown, global_cooldown, cost, enabled from ytbot_commands order by name`,
      sql<{ id: string; name: string; messages: string[]; interval_minutes: number; min_chat_lines: number; enabled: boolean }[]>`
        select id, name, messages, interval_minutes, min_chat_lines, enabled from ytbot_timers order by sort, name`,
      ytConfigVersion(),
    ]);
    return json({
      version, // the bot echoes the version it applied → dashboard shows "applied" only after the bot confirms
      config,
      commands: commands.map((c) => ({ name: c.name, aliases: c.aliases, type: c.type, builtin: c.builtin, response: c.response, description: c.description, permission: c.permission, userCooldown: c.user_cooldown, globalCooldown: c.global_cooldown, cost: c.cost, enabled: c.enabled })),
      timers: timers.map((t) => ({ id: t.id, name: t.name, messages: t.messages, intervalMinutes: t.interval_minutes, minChatLines: t.min_chat_lines, enabled: t.enabled })),
    });
  }

  if (route === "knowledge") {
    const [{ social, guild, features }, upcoming, latest, ch, facts] = await Promise.all([
      getSettings(["social", "guild", "features"]),
      upcomingStreams().catch(() => []),
      listVideos({ kind: ["video", "replay"], limit: 1 }).catch(() => []),
      getChannel().catch(() => null),
      sql<{ topic: string; keywords: string[]; text: string }[]>`select topic, keywords, text from ytbot_knowledge where enabled order by topic`,
    ]);
    const uid = facts.find((f) => f.topic.toLowerCase() === "uid")?.text.match(/\d{6,}/)?.[0] ?? null;
    const scheduleFact = facts.find((f) => f.topic.toLowerCase() === "schedule");
    const links = normalizeSocial(social as Record<string, unknown>);
    const official = { ...links, website: links.website || siteUrl() };
    return json({
      site: official.website,
      discord: links.discord || guild?.discord_url || "",
      // `social` keeps its old shape (no discord) for older bot builds; `links` is the full official set.
      social: Object.fromEntries(Object.entries(official).filter(([k, v]) => v && k !== "discord" && k !== "discord_server_id" && k !== "instagram_handle")),
      links: official,
      guild: guild ? { name: guild.name, guild_id: guild.guild_id, recruitment_open: guild.recruitment_open && features.recruitment, apply: siteUrl("/guild/apply") } : null,
      schedule: upcoming.slice(0, 3).map((v) => ({ title: v.title, when: ist(v.scheduled_start) })),
      scheduleNote: scheduleFact?.text ?? null,
      latest: latest[0] ? { id: latest[0].id, title: latest[0].title } : null,
      channel: ch ? { title: ch.title, subscribers: ch.subscribers } : null,
      uid,
      facts,
    });
  }

  if (route === "streams") {
    // bot-only: includes the owner's unlisted / scheduled broadcasts. Never exposed on public pages.
    return json(await botStreams());
  }

  if (route === "poll") {
    const p = (await sql<{ id: string; question: string; options: { id: string; label: string }[] }[]>`
      select id, question, options from polls
      where status = 'open' and visibility = 'public' and starts_at <= now() and (ends_at is null or ends_at > now())
      order by created_at desc limit 1`)[0];
    return json(p ?? {});
  }
  return json({ error: "not found" }, 404);
}

type Body = Record<string, any>;

export async function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!authorized(req)) return json({ error: "unauthorized" }, 401);
  const [route, sub] = (await ctx.params).path;
  const body = (await req.json().catch(() => ({}))) as Body;

  if (route === "sync") return json(await ingest(body));

  if (route === "actions" && sub === "claim") {
    // stale claims (bot crashed mid-action) are failed rather than re-run, so nothing is ever executed twice
    await sql`update ytbot_actions set status = 'failed', error = 'Bot did not confirm in time.', done_at = now()
              where status = 'claimed' and claimed_at < now() - interval '10 minutes'`;
    const limit = Math.min(20, Math.max(1, int(body.limit) || 10));
    const rows = await sql<{ id: string; type: string; payload: unknown; created_by: string | null }[]>`
      update ytbot_actions set status = 'claimed', claimed_at = now()
      where id in (select id from ytbot_actions where status = 'pending' and run_after <= now() order by id limit ${limit} for update skip locked)
      returning id, type, payload, created_by`;
    return json(rows.sort((a, b) => Number(a.id) - Number(b.id)).map((r) => ({ id: Number(r.id), type: r.type, payload: r.payload, by: r.created_by })));
  }

  if (route === "actions" && sub === "ack") {
    const ok = !!body.ok;
    await sql`update ytbot_actions set status = ${ok ? "done" : "failed"}, done_at = now(),
              result = ${ok ? sql.json((body.result ?? null) as never) : null}, error = ${ok ? null : str(body.result, 300)}
              where id = ${int(body.id)} and status = 'claimed'`;
    return json({ ok: true });
  }

  if (route === "config") {
    // only enabled / mode, from Discord /ytbot (staff-gated in the bot)
    const patch: Record<string, unknown> = {};
    if (typeof body.patch?.enabled === "boolean") patch.enabled = body.patch.enabled;
    if (typeof body.patch?.mode === "string" && REPLY_MODES.some((m) => m.key === body.patch.mode)) patch.mode = body.patch.mode;
    if (!Object.keys(patch).length) return json({ error: "nothing to change" }, 400);
    const config = await saveYtConfig(patch);
    await audit(null, "ytbot.config", "discord", { actor: str(body.actor, 60), patch });
    return json({ config });
  }

  if (route === "link") {
    const code = String(body.code ?? "").toUpperCase();
    const channelId = String(body.channel_id ?? "");
    if (!/^[A-Z0-9]{6}$/.test(code) || !/^UC[\w-]{20,24}$/.test(channelId)) return json({ ok: false, error: "Invalid code." });
    const row = (await sql<{ user_id: string; name: string }[]>`
      delete from ytbot_link_codes c using users u
      where c.code = ${code} and c.expires_at > now() and u.id = c.user_id and u.status = 'active'
      returning c.user_id, u.display_name as name`)[0];
    if (!row) return json({ ok: false, error: "Code expired or wrong — make a new one on the website." });
    await sql.begin(async (tx) => {
      await tx`delete from ytbot_links where user_id = ${row.user_id} or channel_id = ${channelId}`;
      await tx`insert into ytbot_links (channel_id, user_id, display_name) values (${channelId}, ${row.user_id}, ${str(body.display_name, 80)})`;
    });
    // isChatSponsor from the very message that carried the code (set by YouTube, not by the viewer)
    if (typeof body.is_member === "boolean") {
      await sql`insert into ytbot_viewers (channel_id, display_name, is_member, first_seen, last_seen, updated_at)
                values (${channelId}, ${str(body.display_name, 100) ?? "viewer"}, ${body.is_member}, now(), now(), now())
                on conflict (channel_id) do update set is_member = excluded.is_member, last_seen = now(), updated_at = now()`.catch(() => {});
    }
    await audit(row.user_id, "ytbot.link", channelId, {});
    return json({ ok: true, user_id: row.user_id, name: row.name, member: body.is_member === true });
  }

  if (route === "vote") {
    const channelId = String(body.channel_id ?? "");
    const link = (await sql<{ user_id: string }[]>`select l.user_id from ytbot_links l join users u on u.id = l.user_id where l.channel_id = ${channelId} and u.status = 'active'`)[0];
    if (!link) return json({ ok: false, error: "Link your website account first: !link CODE" });
    const poll = (await sql<{ id: string; options: { id: string; label: string }[] }[]>`
      select id, options from polls where status = 'open' and visibility = 'public' and starts_at <= now() and (ends_at is null or ends_at > now())
      order by created_at desc limit 1`)[0];
    if (!poll) return json({ ok: false, error: "No open poll right now." });
    const opt = poll.options[int(body.option) - 1];
    if (!opt) return json({ ok: false, error: `Pick 1-${poll.options.length}.` });
    const existing = await sql`select 1 from poll_votes where poll_id = ${poll.id} and user_id = ${link.user_id} limit 1`;
    if (existing.length) return json({ ok: false, error: "You already voted in this poll." });
    await sql`insert into poll_votes (poll_id, user_id, option_id) values (${poll.id}, ${link.user_id}, ${opt.id}) on conflict do nothing`;
    await awardFor(link.user_id, "poll_vote", poll.id).catch(() => {});
    return json({ ok: true, label: opt.label });
  }

  return json({ error: "not found" }, 404);
}

/** Store a snapshot pushed by the bot. Idempotent: every row has the bot's own id. */
async function ingest(b: Body) {
  const arr = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);
  if (b.status && typeof b.status === "object") {
    // never store anything secret: the bot only sends booleans for credentials, and sanitize identity fields
    const rawId = b.status.identity;
    const identity =
      rawId && typeof rawId === "object"
        ? {
            id: str(rawId.id, 40),
            title: str(rawId.title, 120),
            expectedId: str(rawId.expectedId, 40),
            ok: Boolean(rawId.ok),
            checkedAt: str(rawId.checkedAt, 40),
            reason: str(rawId.reason, 400),
          }
        : null;
    await setYtState("status", { ...b.status, identity });
  }
  await setYtState("analytics", {
    commandStats: arr(b.commandStats, 200),
    quotaHistory: arr(b.quotaHistory, 30),
    daily: arr(b.daily, 2000),
  });

  const messages = arr(b.messages, 500).map((m: Body) => ({
    id: String(m.id).slice(0, 120), video_id: str(m.video_id, 20), channel_id: str(m.channel_id, 40), display_name: str(m.display_name, 100),
    text: str(m.text, 500), type: String(m.type ?? "unknown").slice(0, 40), roles: String(m.roles ?? "").slice(0, 60), route: str(m.route, 60),
    published_at: ts(m.published_at), created_at: ts(m.created_at) ?? new Date(),
  }));
  if (messages.length) {
    await sql`insert into ytbot_messages ${sql(messages)} on conflict (id) do update set route = excluded.route`;
  }

  const outgoing = arr(b.outgoing, 500).map((o: Body) => ({
    bot_id: int(o.id), video_id: str(o.video_id, 20), text: String(o.text ?? "").slice(0, 300), source: String(o.source ?? "").slice(0, 20),
    priority: int(o.priority), status: String(o.status ?? "").slice(0, 20), error: str(o.error, 300), created_at: ts(o.created_at) ?? new Date(), sent_at: ts(o.sent_at),
  }));
  if (outgoing.length) await sql`insert into ytbot_outgoing ${sql(outgoing)} on conflict (bot_id) do update set status = excluded.status, error = excluded.error, sent_at = excluded.sent_at`;

  const viewers = arr(b.viewers, 1000).filter((v: Body) => /^UC[\w-]{20,24}$/.test(String(v.channel_id))).map((v: Body) => ({
    channel_id: String(v.channel_id), display_name: String(v.display_name ?? "viewer").slice(0, 100), coins: int(v.coins), lifetime_earned: int(v.lifetime_earned),
    messages: int(v.messages), streams: int(v.streams), is_member: !!v.is_member, is_moderator: !!v.is_moderator, first_seen: ts(v.first_seen), last_seen: ts(v.last_seen), updated_at: new Date(),
  }));
  if (viewers.length) {
    await sql`insert into ytbot_viewers ${sql(viewers)} on conflict (channel_id) do update set
      display_name = excluded.display_name, coins = excluded.coins, lifetime_earned = excluded.lifetime_earned, messages = excluded.messages, streams = excluded.streams,
      is_member = excluded.is_member, is_moderator = excluded.is_moderator, first_seen = coalesce(ytbot_viewers.first_seen, excluded.first_seen), last_seen = excluded.last_seen, updated_at = now()`;
  }

  const ledger = arr(b.ledger, 1000).map((l: Body) => ({
    bot_id: int(l.id), channel_id: String(l.channel_id), display_name: str(l.display_name, 100), delta: int(l.delta), balance_after: int(l.balance_after),
    reason: String(l.reason ?? "").slice(0, 60), ref: str(l.ref, 80), actor: str(l.actor, 80), created_at: ts(l.created_at) ?? new Date(),
  }));
  if (ledger.length) await sql`insert into ytbot_ledger ${sql(ledger)} on conflict (bot_id) do nothing`;

  const modQueue = arr(b.modQueue, 500).map((q: Body) => ({
    bot_id: int(q.id), message_id: str(q.message_id, 120), video_id: str(q.video_id, 20), channel_id: String(q.channel_id ?? ""), display_name: str(q.display_name, 100),
    text: str(q.text, 500), reason: String(q.reason ?? "").slice(0, 200), score: Number(q.score) || 0, suggested: String(q.suggested ?? "delete").slice(0, 20),
    status: String(q.status ?? "pending").slice(0, 20), decided_by: str(q.decided_by, 80), created_at: ts(q.created_at) ?? new Date(), decided_at: ts(q.decided_at),
  }));
  if (modQueue.length) await sql`insert into ytbot_mod_queue ${sql(modQueue)} on conflict (bot_id) do nothing`;
  for (const d of arr(b.modDecided, 500) as Body[]) {
    await sql`update ytbot_mod_queue set status = ${String(d.status).slice(0, 20)}, decided_by = ${str(d.decided_by, 80)}, decided_at = ${ts(d.decided_at)}, decision_requested = false
              where bot_id = ${int(d.id)}`;
  }

  const modLog = arr(b.modLog, 500).map((m: Body) => ({
    bot_id: int(m.id), action: String(m.action ?? "").slice(0, 40), channel_id: str(m.channel_id, 40), display_name: str(m.display_name, 100), reason: str(m.reason, 200),
    actor: String(m.actor ?? "").slice(0, 80), message_id: str(m.message_id, 120), ok: m.ok !== 0 && m.ok !== false, error: str(m.error, 300), created_at: ts(m.created_at) ?? new Date(),
  }));
  if (modLog.length) await sql`insert into ytbot_mod_log ${sql(modLog)} on conflict (bot_id) do nothing`;

  const games = arr(b.games, 500).map((g: Body) => ({
    bot_id: int(g.id), game: String(g.game ?? "").slice(0, 30), video_id: str(g.video_id, 20), prompt: str(g.prompt, 300), answer: str(g.answer, 100), reward: int(g.reward),
    status: String(g.status ?? "").slice(0, 20), winner_channel_id: str(g.winner_channel_id, 40), winner_name: str(g.winner_name, 100), started_by: str(g.started_by, 80),
    started_at: ts(g.started_at) ?? new Date(), ended_at: ts(g.ended_at),
  }));
  if (games.length) await sql`insert into ytbot_games ${sql(games)} on conflict (bot_id) do update set status = excluded.status, winner_channel_id = excluded.winner_channel_id, winner_name = excluded.winner_name, ended_at = excluded.ended_at`;

  const streams = arr(b.streams, 20).map((s: Body) => ({
    video_id: String(s.video_id).slice(0, 20), title: str(s.title, 200), started_at: ts(s.started_at) ?? new Date(), ended_at: ts(s.ended_at),
    messages: int(s.messages), bot_messages: int(s.bot_messages), ai_replies: int(s.ai_replies), commands: int(s.commands), unique_chatters: int(s.unique_chatters),
    coins_awarded: int(s.coins_awarded), moderation_actions: int(s.moderation_actions), updated_at: new Date(),
  }));
  if (streams.length) {
    await sql`insert into ytbot_streams ${sql(streams)} on conflict (video_id) do update set title = excluded.title, ended_at = excluded.ended_at,
      messages = excluded.messages, bot_messages = excluded.bot_messages, ai_replies = excluded.ai_replies, commands = excluded.commands,
      unique_chatters = excluded.unique_chatters, coins_awarded = excluded.coins_awarded, moderation_actions = excluded.moderation_actions, updated_at = now()`;
  }

  for (const c of arr(b.commandStats, 200) as Body[]) {
    await sql`update ytbot_commands set uses = ${int(c.uses)}, last_used_at = ${ts(c.last_used_at)} where name = ${String(c.name)} and uses <> ${int(c.uses)}`;
  }

  // Ingest gross paid chat events (Super Chat / Super Sticker / Membership) idempotently into revenue_entries (private; never returned to bot or public)
  const mapSource = (k: unknown) => {
    const s = String(k ?? "").toLowerCase();
    if (s.includes("superchat") || s === "super_chat") return "superchat";
    if (s.includes("supersticker") || s === "super_sticker") return "supersticker";
    if (s.includes("gift")) return "gift";
    if (s.includes("member")) return "membership";
    return "other";
  };
  const revRows = arr(b.revenue, 250)
    .filter((r: Body) => r && r.id)
    .map((r: Body) => ({
      source: mapSource(r.kind ?? r.source),
      amount_micros: Math.max(0, Number(r.amount_micros) || 0),
      currency: String(r.currency ?? "INR").slice(0, 8),
      display: str(r.display, 40),
      payer: str(r.display_name ?? r.payer, 120),
      note: str(r.detail ?? r.note, 200),
      video_id: str(r.video_id, 20),
      ref: `ytchat:${String(r.id).slice(0, 100)}`,
      occurred_at: ts(r.published_at ?? r.created_at) ?? new Date(),
    }));
  if (revRows.length) {
    await sql`insert into revenue_entries ${sql(revRows)} on conflict (ref) do nothing`;
  }

  // Ingest PG MANAGER AI token telemetry (if sent by Bujjiii sync)
  for (const u of arr(b.aiUsage, 60) as Body[]) {
    const day = str(u.day, 10);
    const provider = String(u.provider ?? "gemini").slice(0, 40);
    const model = String(u.model ?? "unknown").slice(0, 80);
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    await sql`
      insert into ytbot_ai_usage (day, provider, model, input_tokens, output_tokens, cache_hits, calls, updated_at)
      values (${day}::date, ${provider}, ${model}, ${int(u.input_tokens)}, ${int(u.output_tokens)}, ${int(u.cache_hits)}, ${int(u.calls)}, now())
      on conflict (day, provider, model) do update set
        input_tokens = greatest(ytbot_ai_usage.input_tokens, excluded.input_tokens),
        output_tokens = greatest(ytbot_ai_usage.output_tokens, excluded.output_tokens),
        cache_hits = greatest(ytbot_ai_usage.cache_hits, excluded.cache_hits),
        calls = greatest(ytbot_ai_usage.calls, excluded.calls),
        updated_at = now()`;
  }

  // retention, at most every 6 h
  const pruned = await getYtState<{ at: string }>("pruned");
  if (!pruned || Date.now() - new Date(pruned.at).getTime() > 6 * 3600_000) {
    const days = (await getYtConfig()).retentionDays;
    await sql`delete from ytbot_messages where created_at < now() - make_interval(days => ${days})`;
    await sql`delete from ytbot_outgoing where created_at < now() - make_interval(days => ${days})`;
    await sql`delete from ytbot_mod_queue where status <> 'pending' and created_at < now() - make_interval(days => ${days})`;
    await sql`delete from ytbot_actions where status in ('done', 'failed', 'cancelled') and created_at < now() - interval '30 days'`;
    await sql`delete from ytbot_ledger where created_at < now() - interval '180 days'`;
    await sql`delete from ytbot_mod_log where created_at < now() - interval '180 days'`;
    await sql`delete from ytbot_link_codes where expires_at < now()`;
    await setYtState("pruned", { at: new Date().toISOString() });
  }
  return { ok: true };
}
