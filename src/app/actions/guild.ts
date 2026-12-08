"use server";
import { sql } from "@/lib/db";
import { actor, DENIED, fail, ok, type R } from "@/lib/action";
import { can, revokeUserSessions, type SessionUser } from "@/lib/auth/session";
import { hashPassword, tempPassword } from "@/lib/auth/crypto";
import { audit } from "@/lib/audit";
import { createBroadcast, notifyUsers } from "@/lib/notify";
import { maybeUpload, uploadFile } from "@/lib/storage";
import { invalidate } from "@/lib/cache";
import { GUILD_ROLE_KEYS } from "@/lib/data";
import { getSetting, setSetting, type GuildInfo } from "@/lib/settings";
import { intOrNull, str } from "@/lib/utils";

const MEMBER_PERMS = ["guild.manage", "guild.members"];

async function rankOfUser(id: string) {
  const r = await sql<{ rank: number }[]>`
    select coalesce(max(r.rank), 0)::int as rank from user_roles ur join roles r on r.key = ur.role_key where ur.user_id = ${id}`;
  return r[0]?.rank ?? 0;
}
/** Lower ranks can never act on equal or higher ranks (so nobody below the owner can touch the owner). */
async function canTouch(a: SessionUser, targetId: string) {
  if (a.id === targetId) return false;
  return (await rankOfUser(targetId)) < a.rank;
}
async function assignableGuildRoles(a: SessionUser) {
  const rows = await sql<{ key: string; rank: number }[]>`select key, rank from roles where key = any(${GUILD_ROLE_KEYS})`;
  return rows.filter((r) => r.rank < a.rank).map((r) => r.key);
}
function profileRoleFor(roleKey: string) {
  return roleKey === "guild_leader" ? "leader" : roleKey === "co_leader" ? "co_leader" : roleKey === "team_manager" ? "manager" : "member";
}

// ───────────────────────── members ─────────────────────────

export async function createGuildAccount(_: R, form: FormData): Promise<R> {
  const a = await actor(MEMBER_PERMS);
  if (!a) return DENIED;
  const uid = str(form.get("ff_uid")).replace(/\s/g, "");
  const ign = str(form.get("ign")).slice(0, 32);
  const role = str(form.get("role")) || "guild_member";
  const email = str(form.get("email")).toLowerCase() || null;
  if (!/^\d{5,14}$/.test(uid)) return fail("Free Fire UID must be 5–14 digits.");
  if (!ign) return fail("In-game name is required.");
  if (!(await assignableGuildRoles(a)).includes(role)) return fail("You can't assign that role.");
  if ((await sql`select 1 from users where ff_uid = ${uid}`).length) return fail("An account with this UID already exists.");
  if (email && (await sql`select 1 from users where email = ${email}`).length) return fail("That email is already used.");
  const pw = tempPassword();
  const [row] = await sql<{ id: string }[]>`
    insert into users (ff_uid, email, display_name, password_hash, must_change_password, notification_prefs)
    values (${uid}, ${email}, ${str(form.get("display_name")) || ign}, ${await hashPassword(pw)}, true, '{}'::jsonb) returning id`;
  await sql`insert into user_roles (user_id, role_key, granted_by) values (${row.id}, ${role}, ${a.id}), (${row.id}, 'fan', ${a.id}) on conflict do nothing`;
  await sql`insert into player_profiles (user_id, ign, guild_role) values (${row.id}, ${ign}, ${profileRoleFor(role)}) on conflict do nothing`;
  await sql`insert into user_badges (user_id, badge_id, granted_by) select ${row.id}, id, ${a.id} from badges where key = 'guild_member' on conflict do nothing`;
  await audit(a.id, "guild.account_created", row.id, { uid, role });
  invalidate("data:");
  return ok("Guildmate account created. Share these login details privately — the password is shown only once.", { uid, password: pw });
}

export async function resetMemberPassword(_: R, form: FormData): Promise<R> {
  const a = await actor(MEMBER_PERMS);
  if (!a) return DENIED;
  const id = str(form.get("user_id"));
  if (!(await canTouch(a, id))) return DENIED;
  const pw = tempPassword();
  const r = await sql<{ ff_uid: string | null; display_name: string }[]>`
    update users set password_hash = ${await hashPassword(pw)}, must_change_password = true, updated_at = now() where id = ${id} returning ff_uid, display_name`;
  if (!r[0]) return fail("Member not found.");
  await revokeUserSessions(id, "guild_password_reset");
  await audit(a.id, "guild.password_reset", id);
  return ok(`Temporary password for ${r[0].display_name}. They must change it on next login.`, { uid: r[0].ff_uid, password: pw });
}

export async function setMemberStatus(_: R, form: FormData): Promise<R> {
  const a = await actor(MEMBER_PERMS);
  if (!a) return DENIED;
  const id = str(form.get("user_id"));
  const status = str(form.get("status"));
  if (!["active", "suspended", "deactivated"].includes(status)) return fail("Bad status.");
  if (!(await canTouch(a, id))) return DENIED;
  await sql`update users set status = ${status}, updated_at = now() where id = ${id}`;
  if (status !== "active") await revokeUserSessions(id, `account_${status}`);
  await audit(a.id, "guild.member_status", id, { status });
  invalidate("data:");
  return ok(status === "active" ? "Member activated." : `Member ${status}.`);
}

export async function updateMember(_: R, form: FormData): Promise<R> {
  const a = await actor(MEMBER_PERMS);
  if (!a) return DENIED;
  const id = str(form.get("user_id"));
  if (!(await canTouch(a, id))) return DENIED;
  const role = str(form.get("role"));
  const allowed = await assignableGuildRoles(a);
  if (role && !allowed.includes(role)) return fail("You can't assign that role.");
  if (role) {
    await sql`delete from user_roles where user_id = ${id} and role_key = any(${allowed})`;
    await sql`insert into user_roles (user_id, role_key, granted_by) values (${id}, ${role}, ${a.id}) on conflict do nothing`;
  }
  const ign = str(form.get("ign")).slice(0, 32);
  await sql`
    insert into player_profiles (user_id, ign, guild_role, featured)
    values (${id}, ${ign || "Player"}, ${role ? profileRoleFor(role) : "member"}, ${form.get("featured") === "on"})
    on conflict (user_id) do update set
      ign = coalesce(nullif(${ign}, ''), player_profiles.ign),
      guild_role = ${role ? profileRoleFor(role) : sql`player_profiles.guild_role`},
      featured = ${form.get("featured") === "on"}, updated_at = now()`;
  if (str(form.get("ff_uid"))) {
    const uid = str(form.get("ff_uid")).replace(/\s/g, "");
    if (!/^\d{5,14}$/.test(uid)) return fail("UID must be 5–14 digits.");
    const clash = await sql`select 1 from users where ff_uid = ${uid} and id <> ${id}`;
    if (clash.length) return fail("Another account already uses that UID.");
    await sql`update users set ff_uid = ${uid} where id = ${id}`;
  }
  await audit(a.id, "guild.member_updated", id, { role });
  invalidate("data:");
  return ok("Member updated.");
}

export async function removeFromGuild(_: R, form: FormData): Promise<R> {
  const a = await actor(MEMBER_PERMS);
  if (!a) return DENIED;
  const id = str(form.get("user_id"));
  if (!(await canTouch(a, id))) return DENIED;
  await sql`delete from user_roles where user_id = ${id} and role_key = any(${GUILD_ROLE_KEYS})`;
  await sql`insert into user_roles (user_id, role_key) values (${id}, 'fan') on conflict do nothing`;
  await sql`delete from team_members where user_id = ${id}`;
  await sql`update teams set manager_id = null where manager_id = ${id}`;
  await sql`update teams set captain_id = null where captain_id = ${id}`;
  await audit(a.id, "guild.member_removed", id);
  invalidate("data:");
  return ok("Removed from the guild. Their fan account stays.");
}

// ───────────────────────── applications ─────────────────────────

export async function reviewApplication(_: R, form: FormData): Promise<R> {
  const a = await actor(MEMBER_PERMS);
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const status = str(form.get("status"));
  const note = str(form.get("note")).slice(0, 1000) || null;
  if (!["pending", "trial", "info_requested", "accepted", "rejected"].includes(status)) return fail("Bad status.");
  const app = (await sql<{ id: string; user_id: string | null; ff_uid: string; ign: string; player_name: string; contact_email: string | null; discord_username: string | null; status: string }[]>`
    select id, user_id, ff_uid, ign, player_name, contact_email, discord_username, status from applications where id = ${id}`)[0];
  if (!app) return fail("Application not found.");

  let creds: { uid: string; password: string } | null = null;
  let memberId: string | null = app.user_id;
  if (status === "accepted") {
    const byUid = (await sql<{ id: string }[]>`select id from users where ff_uid = ${app.ff_uid}`)[0];
    if (app.user_id) {
      if (byUid && byUid.id !== app.user_id) return fail("That UID already belongs to another account.");
      await sql`update users set ff_uid = ${app.ff_uid} where id = ${app.user_id} and ff_uid is null`;
    } else if (byUid) {
      memberId = byUid.id;
    } else if (!form.has("create_account") || form.getAll("create_account").includes("on")) {
      const pw = tempPassword();
      const email = app.contact_email && !(await sql`select 1 from users where email = ${app.contact_email}`).length ? app.contact_email : null;
      const [row] = await sql<{ id: string }[]>`
        insert into users (ff_uid, email, display_name, password_hash, must_change_password, email_verified_at, notification_prefs)
        values (${app.ff_uid}, ${email}, ${app.ign}, ${await hashPassword(pw)}, true, null, '{}'::jsonb) returning id`;
      memberId = row.id;
      creds = { uid: app.ff_uid, password: pw };
    }
    if (memberId) {
      await sql`insert into user_roles (user_id, role_key, granted_by) values (${memberId}, 'guild_member', ${a.id}) on conflict do nothing`;
      await sql`insert into player_profiles (user_id, ign) values (${memberId}, ${app.ign}) on conflict do nothing`;
      await sql`insert into user_badges (user_id, badge_id, granted_by) select ${memberId}, id, ${a.id} from badges where key = 'guild_member' on conflict do nothing`;
      if (!app.user_id && !byUid) {
        await sql`update users set fan_active = false, fan_deactivated_reason = 'Guild member account' where id = ${memberId}`;
      }
    }
  }
  await sql`update applications set status = ${status}, decision_note = ${note}, reviewed_by = ${a.id}, created_user_id = coalesce(${creds ? memberId : null}, created_user_id), updated_at = now() where id = ${id}`;
  await audit(a.id, "guild.application_" + status, id);
  if (app.user_id) {
    const label = { pending: "is being reviewed", trial: "moved to trial", info_requested: "needs more information", accepted: "was accepted — welcome to the guild!", rejected: "was not accepted this time" }[status];
    await notifyUsers([app.user_id], "application", "Guild application update", `Your application ${label}.${note ? " " + note : ""}`, "/dashboard/application");
  }
  invalidate("data:");
  return ok(creds ? "Accepted and guildmate account created. Share the login privately — shown once." : "Application updated.", creds ?? undefined);
}

// ───────────────────────── teams ─────────────────────────

async function canManageTeam(a: SessionUser, teamId: string) {
  if (can(a, "teams.manage")) return true;
  const t = await sql`select 1 from teams where id = ${teamId} and (manager_id = ${a.id} or captain_id = ${a.id})`;
  return t.length > 0;
}

export async function saveTeam(_: R, form: FormData): Promise<R> {
  const a = await actor("teams.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const name = str(form.get("name")).slice(0, 60);
  if (!name) return fail("Team name is required.");
  const prev = id ? (await sql<{ logo_url: string | null }[]>`select logo_url from teams where id = ${id}`)[0] : null;
  let logo: string | null = prev?.logo_url ?? null;
  try {
    logo = await maybeUpload(form, "logo", "teams", logo, { maxMB: 3, kinds: ["image"] });
  } catch (e: any) {
    return fail(e.message);
  }
  const achievements = str(form.get("achievements")).split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 30);
  const fields = {
    name,
    team_type: str(form.get("team_type")) || "Regular Guild Squad",
    description: str(form.get("description")).slice(0, 600),
    manager_id: str(form.get("manager_id")) || null,
    captain_id: str(form.get("captain_id")) || null,
    visibility: str(form.get("visibility")) === "private" ? "private" : "public",
    active: form.get("active") !== "off",
    achievements,
    logo_url: logo,
  };
  if (id) {
    await sql`update teams set ${sql(fields)} where id = ${id}`;
  } else {
    const [t] = await sql<{ id: string }[]>`insert into teams ${sql(fields)} returning id`;
    await audit(a.id, "teams.created", t.id);
  }
  // Guard guild leadership grants so actors cannot touch higher/equal-rank users or mix roles inadvertently.
  const canGrant = async (targetId: string) => {
    if (a.roles.includes("owner") || targetId === a.id) return true;
    const [r] = await sql<{ rank: number }[]>`
      select coalesce(max(r.rank), 0)::int as rank from user_roles ur join roles r on r.key = ur.role_key where ur.user_id = ${targetId}`;
    return (r?.rank ?? 0) < a.rank;
  };
  if (fields.manager_id && (await canGrant(fields.manager_id))) {
    await sql`insert into user_roles (user_id, role_key, granted_by) values (${fields.manager_id}, 'team_manager', ${a.id}) on conflict do nothing`;
  }
  if (fields.captain_id && (await canGrant(fields.captain_id))) {
    await sql`insert into user_roles (user_id, role_key, granted_by) values (${fields.captain_id}, 'squad_leader', ${a.id}) on conflict do nothing`;
  }
  invalidate("data:");
  return ok(id ? "Team saved." : "Team created.");
}

export async function deleteTeam(_: R, form: FormData): Promise<R> {
  const a = await actor("teams.manage");
  if (!a) return DENIED;
  await sql`delete from teams where id = ${str(form.get("id"))}`;
  await audit(a.id, "teams.deleted", str(form.get("id")));
  invalidate("data:");
  return ok("Team deleted.");
}

export async function setTeamMember(_: R, form: FormData): Promise<R> {
  const a = await actor("teams.manage");
  if (!a) return DENIED;
  const teamId = str(form.get("team_id"));
  const userId = str(form.get("user_id"));
  if (!teamId || !userId) return fail("Pick a member.");
  const roster = str(form.get("roster")) === "sub" ? "sub" : "main";
  await sql`insert into team_members (team_id, user_id, roster, game_role) values (${teamId}, ${userId}, ${roster}, ${str(form.get("game_role")) || null})
            on conflict (team_id, user_id) do update set roster = excluded.roster, game_role = excluded.game_role`;
  await audit(a.id, "teams.member_set", teamId, { userId, roster });
  invalidate("data:");
  return ok("Roster updated.");
}

export async function removeTeamMember(_: R, form: FormData): Promise<R> {
  const a = await actor("teams.manage");
  if (!a) return DENIED;
  await sql`delete from team_members where team_id = ${str(form.get("team_id"))} and user_id = ${str(form.get("user_id"))}`;
  invalidate("data:");
  return ok("Removed from roster.");
}

/** Managers can set in-game roles on their own teams directly. */
export async function setTeamRole(_: R, form: FormData): Promise<R> {
  const a = await actor();
  const teamId = str(form.get("team_id"));
  if (!a || !(await canManageTeam(a, teamId))) return DENIED;
  await sql`update team_members set game_role = ${str(form.get("game_role")) || null} where team_id = ${teamId} and user_id = ${str(form.get("user_id"))}`;
  invalidate("data:");
  return ok("Role updated.");
}

/** Managers request roster additions / removals / swaps; leaders approve. */
export async function requestRosterChange(_: R, form: FormData): Promise<R> {
  const a = await actor();
  const teamId = str(form.get("team_id"));
  if (!a || !(await canManageTeam(a, teamId))) return DENIED;
  const action = str(form.get("action"));
  if (!["add", "remove", "move_sub", "move_main"].includes(action)) return fail("Pick a change.");
  const userId = str(form.get("user_id"));
  if (!userId) return fail("Pick a player.");
  await sql`insert into roster_requests (team_id, requested_by, action, user_id, payload)
            values (${teamId}, ${a.id}, ${action}, ${userId}, ${sql.json({ note: str(form.get("note")).slice(0, 300), game_role: str(form.get("game_role")) })})`;
  await createBroadcast({ category: "guild", title: "Roster change request", body: `${a.display_name} requested a roster change.`, url: "/dashboard/manage/teams", audience: { type: "roles", roles: ["guild_leader", "co_leader", "admin", "super_admin", "owner"] }, channels: ["site"] });
  return ok("Request sent to guild leadership.");
}

export async function reviewRosterRequest(_: R, form: FormData): Promise<R> {
  const a = await actor("teams.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const decision = str(form.get("decision")) === "approved" ? "approved" : "rejected";
  const rq = (await sql<{ team_id: string; action: string; user_id: string; payload: { game_role?: string }; requested_by: string | null; status: string }[]>`
    select team_id, action, user_id, payload, requested_by, status from roster_requests where id = ${id}`)[0];
  if (!rq || rq.status !== "pending") return fail("Request already handled.");
  if (decision === "approved") {
    if (rq.action === "add") await sql`insert into team_members (team_id, user_id, roster, game_role) values (${rq.team_id}, ${rq.user_id}, 'main', ${rq.payload.game_role || null}) on conflict do nothing`;
    if (rq.action === "remove") await sql`delete from team_members where team_id = ${rq.team_id} and user_id = ${rq.user_id}`;
    if (rq.action === "move_sub") await sql`update team_members set roster = 'sub' where team_id = ${rq.team_id} and user_id = ${rq.user_id}`;
    if (rq.action === "move_main") await sql`update team_members set roster = 'main' where team_id = ${rq.team_id} and user_id = ${rq.user_id}`;
  }
  await sql`update roster_requests set status = ${decision}, reviewed_by = ${a.id} where id = ${id}`;
  if (rq.requested_by) await notifyUsers([rq.requested_by], "squad", `Roster request ${decision}`, "Your roster change request was reviewed.", "/dashboard/teams");
  invalidate("data:");
  return ok(`Request ${decision}.`);
}

// ───────────────────────── matches ─────────────────────────

/**
 * Team match result with per-player stats. Leaders (stats.update) enter verified results directly;
 * manager submissions stay pending until verified.
 */
export async function submitTeamMatch(_: R, form: FormData): Promise<R> {
  const a = await actor();
  const teamId = str(form.get("team_id"));
  if (!a || !(await canManageTeam(a, teamId))) return DENIED;
  const players = form.getAll("player").map(String);
  if (!players.length) return fail("Add at least one player's stats.");
  let shot: string | null = null;
  const f = form.get("screenshot");
  if (f instanceof File && f.size) {
    try {
      shot = await uploadFile(f, "matches", { maxMB: 6, kinds: ["image"] });
    } catch (e: any) {
      return fail(e.message);
    }
  }
  const verified = can(a, "stats.update");
  if (!verified && !shot) return fail("Attach the result screenshot as proof.");
  const placement = intOrNull(form.get("placement"));
  const won = placement === 1 || form.get("won") === "on";
  const playedAt = str(form.get("played_at"));
  const [m] = await sql<{ id: string }[]>`
    insert into matches (team_id, title, mode, played_at, placement, won, points, screenshot_url, status, note, submitted_by, reviewed_by)
    values (${teamId}, ${str(form.get("title")).slice(0, 80)}, ${str(form.get("mode")) || "Battle Royale"}, ${playedAt ? new Date(playedAt + "+05:30") : new Date()},
            ${placement}, ${won}, ${Math.max(0, intOrNull(form.get("points")) ?? 0)}, ${shot}, ${verified ? "approved" : "pending"},
            ${str(form.get("note")).slice(0, 300) || null}, ${a.id}, ${verified ? a.id : null}) returning id`;
  for (const p of players) {
    const n = (k: string) => Math.max(0, intOrNull(form.get(`${k}_${p}`)) ?? 0);
    if (form.get(`played_${p}`) !== "on") continue;
    await sql`insert into match_players (match_id, user_id, kills, damage, headshots, assists, survival_s, points, died)
              values (${m.id}, ${p}, ${n("kills")}, ${n("damage")}, ${n("headshots")}, ${n("assists")}, ${n("survival") * 60}, ${n("pts")}, ${form.get(`alive_${p}`) !== "on"})`;
  }
  await audit(a.id, verified ? "stats.recorded" : "stats.submitted", m.id, { teamId });
  if (!verified)
    await createBroadcast({ category: "guild", title: "Team result submitted", body: `${a.display_name} submitted a team match for verification.`, url: "/dashboard/manage/matches", audience: { type: "roles", roles: ["guild_leader", "co_leader", "admin", "super_admin", "owner"] }, channels: ["site"] });
  invalidate("data:");
  return ok(verified ? "Verified result recorded." : "Submitted for verification.");
}

export async function reviewMatch(_: R, form: FormData): Promise<R> {
  const a = await actor("stats.update");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  const decision = str(form.get("decision")) === "approved" ? "approved" : "rejected";
  const m = (await sql<{ submitted_by: string | null }[]>`select submitted_by from matches where id = ${id}`)[0];
  if (!m) return fail("Match not found.");
  // corrections made while reviewing
  for (const [k, v] of form.entries()) {
    const hit = /^kills_(.+)$/.exec(k);
    if (hit && typeof v === "string" && v !== "") await sql`update match_players set kills = ${Math.max(0, parseInt(v, 10) || 0)} where match_id = ${id} and user_id = ${hit[1]}`;
  }
  await sql`update matches set status = ${decision}, reviewed_by = ${a.id}, note = coalesce(${str(form.get("note")) || null}, note) where id = ${id}`;
  await audit(a.id, `stats.${decision}`, id);
  if (m.submitted_by && m.submitted_by !== a.id)
    await notifyUsers([m.submitted_by], "guild", `Match result ${decision}`, decision === "approved" ? "Your result is verified and now counts in stats." : `Your result was rejected.${str(form.get("note")) ? " " + str(form.get("note")) : ""}`, "/dashboard/guild/performance");
  invalidate("data:");
  return ok(`Result ${decision}.`);
}

export async function deleteMatch(_: R, form: FormData): Promise<R> {
  const a = await actor("stats.update");
  if (!a) return DENIED;
  await sql`delete from matches where id = ${str(form.get("id"))}`;
  await audit(a.id, "stats.deleted", str(form.get("id")));
  invalidate("data:");
  return ok("Match deleted.");
}

// ───────────────────────── guild content: rules, resources, announcements ─────────────────────────

const GUILD_CONTENT_PERMS = ["guild.rules", "guild.announce", "guild.manage", "content.manage"];

export async function saveGuildContent(_: R, form: FormData): Promise<R> {
  const a = await actor(GUILD_CONTENT_PERMS);
  if (!a) return DENIED;
  const kind = str(form.get("kind"));
  if (!["rule", "resource", "announcement"].includes(kind)) return fail("Bad type.");
  if (kind === "rule" && !(can(a, "guild.rules") || can(a, "guild.manage") || can(a, "content.manage"))) return DENIED;
  if (kind === "announcement" && !(can(a, "guild.announce") || can(a, "guild.manage") || can(a, "content.manage"))) return DENIED;
  const id = str(form.get("id"));
  const title = str(form.get("title")).slice(0, 160);
  if (!title) return fail("Title is required.");
  const visibility = ["public", "guild", "team"].includes(str(form.get("visibility"))) ? str(form.get("visibility")) : "guild";
  const teamId = visibility === "team" ? str(form.get("team_id")) || null : null;
  if (visibility === "team" && !teamId) return fail("Pick a team.");
  const prev = id ? (await sql<{ media_url: string | null }[]>`select media_url from content_items where id = ${id}`)[0] : null;
  let media = prev?.media_url ?? null;
  try {
    media = await maybeUpload(form, "file", "guild-docs", media, { maxMB: 15, kinds: ["image", "pdf", "video"] });
  } catch (e: any) {
    return fail(e.message);
  }
  if (form.get("remove_file") === "on") media = null;
  const data = { url: str(form.get("url")) || undefined };
  const body = str(form.get("body")).slice(0, 20000);
  let itemId = id;
  if (id) {
    await sql`update content_items set title = ${title}, body = ${body}, media_url = ${media}, data = ${sql.json(data)}, visibility = ${visibility},
              team_id = ${teamId}, pinned = ${form.get("pinned") === "on"}, sort = ${intOrNull(form.get("sort")) ?? 0}, updated_at = now() where id = ${id} and kind = ${kind}`;
  } else {
    const [row] = await sql<{ id: string }[]>`
      insert into content_items (kind, title, body, media_url, data, status, visibility, team_id, pinned, sort, created_by)
      values (${kind}, ${title}, ${body}, ${media}, ${sql.json(data)}, 'published', ${visibility}, ${teamId}, ${form.get("pinned") === "on"}, ${intOrNull(form.get("sort")) ?? 0}, ${a.id}) returning id`;
    itemId = row.id;
  }
  if (form.get("notify") === "on") {
    await createBroadcast({
      category: kind === "announcement" ? (visibility === "team" ? "squad" : "guild") : "guild",
      title: kind === "rule" ? `Guild rule: ${title}` : kind === "resource" ? `New guild resource: ${title}` : title,
      body: body.replace(/[#*_>`[\]]/g, "").slice(0, 180),
      url: "/dashboard/guild",
      audience: visibility === "team" && teamId ? { type: "teams", teamIds: [teamId] } : visibility === "public" ? { type: "all" } : { type: "guild" },
      dedupeKey: id ? null : `guild-content:${itemId}`,
      createdBy: a.id,
    });
  }
  await audit(a.id, `guild.${kind}_saved`, itemId);
  invalidate("content:");
  return ok(id ? "Updated." : "Published.");
}

export async function deleteGuildContent(_: R, form: FormData): Promise<R> {
  const a = await actor(GUILD_CONTENT_PERMS);
  if (!a) return DENIED;
  await sql`delete from content_items where id = ${str(form.get("id"))} and kind in ('rule','resource','announcement')`;
  invalidate("content:");
  return ok("Deleted.");
}

export async function saveGuildInfo(_: R, form: FormData): Promise<R> {
  const a = await actor(["guild.manage", "site.settings"]);
  if (!a) return DENIED;
  const cur = await getSetting("guild");
  let logo = cur.logo_url || null;
  let banner = cur.banner_url || null;
  try {
    logo = await maybeUpload(form, "logo", "guild", logo, { maxMB: 3, kinds: ["image"] });
    banner = await maybeUpload(form, "banner", "guild", banner, { maxMB: 6, kinds: ["image"] });
  } catch (e: any) {
    return fail(e.message);
  }
  const next: GuildInfo = {
    name: str(form.get("name")).slice(0, 60),
    guild_id: str(form.get("guild_id")).slice(0, 20),
    description: str(form.get("description")).slice(0, 2000),
    level: intOrNull(form.get("level")),
    max_members: intOrNull(form.get("max_members")) ?? 50,
    logo_url: logo ?? "",
    banner_url: banner ?? "",
    recruitment_open: form.get("recruitment_open") === "on",
    requirements: str(form.get("requirements")).split("\n").map((s) => s.trim()).filter(Boolean),
    discord_url: str(form.get("discord_url")),
  };
  await setSetting("guild", next);
  await audit(a.id, "guild.info_updated");
  return ok("Guild info saved.");
}
