"use server";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { can, getSession, isStaff } from "@/lib/auth/session";
import { awardFor } from "@/lib/xp";
import { getSetting } from "@/lib/settings";
import { GUILD_ROLE_KEYS, userTeams } from "@/lib/data";
import { rateLimit } from "@/lib/audit";
import { uploadFile } from "@/lib/storage";
import { createBroadcast } from "@/lib/notify";
import { siteUrl } from "@/lib/utils";

type Result = { ok: boolean; error?: string; message?: string };

async function viewerScope(userId: string, roles: string[]) {
  const vis = ["public"];
  const isGuild = roles.some((r) => GUILD_ROLE_KEYS.includes(r)) || roles.some((r) => ["owner", "super_admin", "admin"].includes(r));
  if (isGuild) vis.push("guild");
  const teams = (await userTeams(userId)).map((t) => t.id);
  return { vis, teams, isGuild };
}

export async function votePoll(pollId: string, optionIds: string[]): Promise<Result> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login to vote." };
  if (!rateLimit(`vote:${s.user.id}`, 20, 60_000)) return { ok: false, error: "Slow down a little." };
  const poll = (await sql<{ id: string; options: { id: string }[]; multi: boolean; visibility: string; team_id: string | null; status: string; ends_at: Date | null; starts_at: Date }[]>`
    select id, options, multi, visibility, team_id, status, ends_at, starts_at from polls where id = ${pollId}`)[0];
  if (!poll || poll.status !== "open" || new Date(poll.starts_at) > new Date() || (poll.ends_at && new Date(poll.ends_at) < new Date()))
    return { ok: false, error: "This poll is closed." };
  const scope = await viewerScope(s.user.id, s.user.roles);
  const allowed = poll.visibility === "public" || (poll.visibility === "guild" && scope.isGuild) || (poll.visibility === "team" && poll.team_id && scope.teams.includes(poll.team_id));
  if (!allowed) return { ok: false, error: "You can't vote in this poll." };
  const valid = new Set(poll.options.map((o) => o.id));
  const picks = [...new Set(optionIds)].filter((o) => valid.has(o));
  if (!picks.length) return { ok: false, error: "Pick an option." };
  if (!poll.multi && picks.length > 1) return { ok: false, error: "Only one option allowed." };
  const existing = await sql`select 1 from poll_votes where poll_id = ${pollId} and user_id = ${s.user.id} limit 1`;
  if (existing.length) return { ok: false, error: "You already voted." };
  await sql.begin(async (tx) => {
    for (const o of picks) await tx`insert into poll_votes (poll_id, user_id, option_id) values (${pollId}, ${s.user.id}, ${o}) on conflict do nothing`;
  });
  await awardFor(s.user.id, "poll_vote", pollId);
  revalidatePath("/polls");
  return { ok: true, message: "Vote counted!" };
}

export async function toggleReaction(postId: string): Promise<Result & { on?: boolean }> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login to react." };
  const del = await sql`delete from post_reactions where post_id = ${postId} and user_id = ${s.user.id} returning post_id`;
  if (del.length) return { ok: true, on: false };
  await sql`insert into post_reactions (post_id, user_id) values (${postId}, ${s.user.id}) on conflict do nothing`;
  return { ok: true, on: true };
}

export async function addComment(postId: string, body: string, parentId?: string | null): Promise<Result> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login to comment." };
  const text = body.trim();
  if (!text || text.length > 1000) return { ok: false, error: "Comment must be 1–1000 characters." };
  if (!rateLimit(`comment:${s.user.id}`, 8, 60_000)) return { ok: false, error: "You're commenting too fast." };
  const post = (await sql<{ status: string }[]>`select status from posts where id = ${postId}`)[0];
  if (!post || post.status !== "published") return { ok: false, error: "Post not found." };
  await sql`insert into comments (post_id, parent_id, author_id, body) values (${postId}, ${parentId ?? null}, ${s.user.id}, ${text})`;
  revalidatePath("/community");
  return { ok: true };
}

export async function deleteComment(commentId: string): Promise<Result> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login first." };
  const c = (await sql<{ author_id: string | null }[]>`select author_id from comments where id = ${commentId}`)[0];
  if (!c) return { ok: false, error: "Not found." };
  if (c.author_id !== s.user.id && !can(s.user, "community.moderate")) return { ok: false, error: "Not allowed." };
  await sql`update comments set status = 'removed' where id = ${commentId}`;
  revalidatePath("/community");
  return { ok: true };
}

export async function report(targetType: string, targetId: string, reason: string): Promise<Result> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login to report." };
  if (!reason.trim()) return { ok: false, error: "Tell us what's wrong." };
  if (!rateLimit(`report:${s.user.id}`, 5, 600_000)) return { ok: false, error: "Too many reports." };
  await sql`insert into reports (reporter_id, target_type, target_id, reason) values (${s.user.id}, ${targetType}, ${targetId}, ${reason.trim().slice(0, 500)})`;
  return { ok: true, message: "Thanks — moderators will review this." };
}

export async function toggleFavourite(videoId: string): Promise<Result & { on?: boolean }> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login to save videos." };
  const del = await sql`delete from favourites where user_id = ${s.user.id} and video_id = ${videoId} returning video_id`;
  if (del.length) return { ok: true, on: false };
  await sql`insert into favourites (user_id, video_id) values (${s.user.id}, ${videoId}) on conflict do nothing`;
  return { ok: true, on: true };
}

/** Fans & members post to the feed. Staff can post announcements, schedule, target guild/team. */
export async function createPost(_: Result | null, form: FormData): Promise<Result> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login to post." };
  const features = await getSetting("features");
  if (!features.community) return { ok: false, error: "The community feed is currently off." };
  if (!rateLimit(`post:${s.user.id}`, 5, 600_000)) return { ok: false, error: "You're posting too fast." };
  const body = String(form.get("body") ?? "").trim();
  let kind = String(form.get("kind") ?? "post");
  let visibility = String(form.get("visibility") ?? "public");
  const teamId = String(form.get("team_id") ?? "") || null;
  const scheduleAt = String(form.get("publish_at") ?? "");
  const link = String(form.get("link_url") ?? "").trim() || null;
  if (!body && !form.getAll("media").some((f) => f instanceof File && f.size)) return { ok: false, error: "Write something or add an image." };
  if (body.length > 4000) return { ok: false, error: "Post is too long." };

  const staff = can(s.user, "content.manage") || can(s.user, "community.moderate");
  const leader = can(s.user, "guild.announce") || can(s.user, "guild.manage");
  const scope = await viewerScope(s.user.id, s.user.roles);
  if (!["post", "fanart", "clip", "announcement", "update"].includes(kind)) kind = "post";
  if ((kind === "announcement" || kind === "update") && !staff && !leader) kind = "post";
  if (visibility === "guild" && !scope.isGuild) visibility = "public";
  if (visibility === "team" && (!teamId || (!scope.teams.includes(teamId) && !staff && !leader))) visibility = "public";
  if (kind === "announcement" && leader && !staff && visibility === "public") visibility = "guild";

  const media: string[] = [];
  for (const f of form.getAll("media")) {
    if (f instanceof File && f.size) {
      if (media.length >= 4) break;
      const url = await uploadFile(f, `posts/${s.user.id}`, { maxMB: kind === "clip" ? 50 : 8, kinds: kind === "clip" ? ["image", "video"] : ["image"] });
      media.push(url);
    }
  }
  const needsApproval = !staff && !leader && features.fan_posts_need_approval;
  const scheduled = (staff || leader) && scheduleAt ? new Date(scheduleAt) : null;
  const status = needsApproval ? "pending" : scheduled && scheduled > new Date() ? "scheduled" : "published";
  const [row] = await sql<{ id: string }[]>`
    insert into posts (author_id, kind, body, media_urls, link_url, visibility, team_id, status, publish_at)
    values (${s.user.id}, ${kind}, ${body}, ${media}, ${link}, ${visibility}, ${visibility === "team" ? teamId : null}, ${status}, ${scheduled})
    returning id`;
  if (status === "published" && kind === "announcement") {
    await createBroadcast({
      category: visibility === "public" ? "announcement" : visibility === "guild" ? "guild" : "squad",
      title: visibility === "team" ? "Squad announcement" : visibility === "guild" ? "Guild announcement" : "New announcement",
      body: body.slice(0, 180),
      url: siteUrl(visibility === "public" ? `/community#${row.id}` : `/dashboard/announcements`),
      audience: visibility === "public" ? { type: "all" } : visibility === "guild" ? { type: "guild" } : { type: "teams", teamIds: teamId ? [teamId] : [] },
      dedupeKey: `post:${row.id}`,
      createdBy: s.user.id,
    });
  }
  revalidatePath("/community");
  return {
    ok: true,
    message: status === "pending" ? "Submitted! It will appear after a moderator approves it." : status === "scheduled" ? "Scheduled." : "Posted!",
  };
}

export async function editPost(postId: string, body: string): Promise<Result> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login first." };
  const p = (await sql<{ author_id: string | null }[]>`select author_id from posts where id = ${postId}`)[0];
  if (!p) return { ok: false, error: "Not found." };
  if (p.author_id !== s.user.id && !can(s.user, "community.moderate")) return { ok: false, error: "Not allowed." };
  await sql`update posts set body = ${body.trim().slice(0, 4000)}, edited_at = now() where id = ${postId}`;
  revalidatePath("/community");
  return { ok: true };
}

export async function deletePost(postId: string): Promise<Result> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login first." };
  const p = (await sql<{ author_id: string | null }[]>`select author_id from posts where id = ${postId}`)[0];
  if (!p) return { ok: false, error: "Not found." };
  if (p.author_id !== s.user.id && !can(s.user, "community.moderate")) return { ok: false, error: "Not allowed." };
  await sql`update posts set status = 'removed' where id = ${postId}`;
  revalidatePath("/community");
  return { ok: true };
}

export async function moderatePost(postId: string, action: "approve" | "reject" | "pin" | "unpin" | "feature" | "remove"): Promise<Result> {
  const s = await getSession();
  if (!s || !(can(s.user, "community.moderate") || can(s.user, "content.manage"))) return { ok: false, error: "Not allowed." };
  const p = (await sql<{ author_id: string | null; kind: string; xp_awarded: boolean }[]>`select author_id, kind, xp_awarded from posts where id = ${postId}`)[0];
  if (!p) return { ok: false, error: "Not found." };
  if (action === "approve") {
    await sql`update posts set status = 'published', created_at = now() where id = ${postId}`;
    if (p.author_id && !p.xp_awarded) {
      await awardFor(p.author_id, p.kind === "fanart" ? "approved_fanart" : "approved_post", postId);
      await sql`update posts set xp_awarded = true where id = ${postId}`;
    }
  }
  if (action === "reject") await sql`update posts set status = 'rejected' where id = ${postId}`;
  if (action === "remove") await sql`update posts set status = 'removed' where id = ${postId}`;
  if (action === "pin") await sql`update posts set pinned = true where id = ${postId}`;
  if (action === "unpin") await sql`update posts set pinned = false where id = ${postId}`;
  if (action === "feature") await sql`update posts set featured = not featured where id = ${postId}`;
  revalidatePath("/community");
  revalidatePath("/dashboard/admin/submissions");
  return { ok: true };
}

export async function loadComments(postId: string) {
  const s = await getSession();
  const rows = await sql<{ id: string; parent_id: string | null; body: string; created_at: Date; author_id: string | null; author_name: string | null; author_avatar: string | null }[]>`
    select c.id, c.parent_id, c.body, c.created_at, c.author_id, u.display_name as author_name, u.avatar_url as author_avatar
    from comments c left join users u on u.id = c.author_id
    where c.post_id = ${postId} and c.status = 'published' order by c.created_at asc limit 300`;
  return rows.map((r) => ({ ...r, created_at: r.created_at.toISOString(), canDelete: !!s && (r.author_id === s.user.id || isStaff(s.user)) }));
}
