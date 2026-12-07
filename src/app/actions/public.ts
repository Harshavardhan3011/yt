"use server";
import { headers } from "next/headers";
import { sql } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/audit";
import { getSettings } from "@/lib/settings";
import { uploadFile } from "@/lib/storage";
import { applicationToken } from "@/lib/auth/crypto";
import { createBroadcast } from "@/lib/notify";
import { siteUrl, str, intOrNull } from "@/lib/utils";

type R = { ok: boolean; error?: string; message?: string; statusUrl?: string };

async function ip() {
  const h = await headers();
  return (h.get("x-forwarded-for") || "local").split(",")[0].trim();
}

export async function submitContact(_: R | null, form: FormData): Promise<R> {
  if (str(form.get("website"))) return { ok: true }; // honeypot
  if (!rateLimit(`contact:${await ip()}`, 3, 3600_000)) return { ok: false, error: "Too many messages. Please try later." };
  const name = str(form.get("name")).slice(0, 80);
  const email = str(form.get("email")).slice(0, 160);
  const message = str(form.get("message")).slice(0, 4000);
  const kind = ["general", "collaboration", "sponsorship"].includes(str(form.get("kind"))) ? str(form.get("kind")) : "general";
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || message.length < 10) return { ok: false, error: "Please fill in your name, a valid email and a message." };
  await sql`insert into contact_messages (name, email, kind, subject, message) values (${name}, ${email}, ${kind}, ${str(form.get("subject")).slice(0, 140)}, ${message})`;
  await createBroadcast({ category: "announcement", title: `New ${kind} enquiry`, body: `${name}: ${str(form.get("subject")) || message.slice(0, 80)}`, url: siteUrl("/dashboard/admin/submissions?tab=contact"), audience: { type: "roles", roles: ["owner", "super_admin", "admin"] }, channels: ["site", "push"] });
  return { ok: true };
}

export async function submitApplication(_: R | null, form: FormData): Promise<R> {
  const { features, guild, recruitment } = await getSettings(["features", "guild", "recruitment"]);
  if (!features.recruitment || guild?.recruitment_open === false) return { ok: false, error: "Recruitment is closed right now." };
  if (!rateLimit(`apply:${await ip()}`, 3, 3600_000)) return { ok: false, error: "Too many applications from this connection. Try again later." };
  const s = await getSession();

  const v = {
    player_name: str(form.get("player_name")).slice(0, 80),
    ign: str(form.get("ign")).slice(0, 40),
    ff_uid: str(form.get("ff_uid")).replace(/\s/g, ""),
    ff_level: intOrNull(form.get("ff_level")),
    current_rank: str(form.get("current_rank")).slice(0, 40),
    highest_rank: str(form.get("highest_rank")).slice(0, 40) || null,
    game_roles: form.getAll("game_roles").map(String).filter((r) => recruitment.roles.includes(r)).slice(0, 8),
    play_style: str(form.get("play_style")).slice(0, 60),
    experience: str(form.get("experience")).slice(0, 1000) || null,
    discord_username: str(form.get("discord_username")).slice(0, 60) || null,
    reason: str(form.get("reason")).slice(0, 2000),
    contact_email: str(form.get("contact_email")).slice(0, 160) || s?.user.email || null,
    rules_accepted: form.get("rules_accepted") === "on",
  };
  if (!v.player_name || !v.ign || !v.current_rank || !v.play_style || !v.reason) return { ok: false, error: "Please fill in all required fields." };
  if (!/^\d{6,13}$/.test(v.ff_uid)) return { ok: false, error: "Free Fire UID should be 6–13 digits." };
  if (v.ff_level === null || v.ff_level < 1 || v.ff_level > 100) return { ok: false, error: "Enter a valid player level (1–100)." };
  if (recruitment.min_level && v.ff_level < recruitment.min_level) return { ok: false, error: `Minimum level for this guild is ${recruitment.min_level}.` };
  if (!v.game_roles.length) return { ok: false, error: "Pick at least one role." };
  if (!v.rules_accepted) return { ok: false, error: "You must accept the guild rules." };

  const existingMember = await sql`select 1 from users where ff_uid = ${v.ff_uid}`;
  if (existingMember.length) return { ok: false, error: "This UID already has a guild account. Use Guildmate login." };
  const open = await sql`select 1 from applications where ff_uid = ${v.ff_uid} and status in ('submitted','pending','trial','info_requested')`;
  if (open.length) return { ok: false, error: "An application for this UID is already being reviewed." };

  let screenshot: string | null = null;
  const file = form.get("screenshot");
  if (file instanceof File && file.size) {
    try {
      screenshot = await uploadFile(file, "applications", { maxMB: 6 });
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  } else if (features.application_screenshot === "required") return { ok: false, error: "A profile screenshot is required." };

  const [row] = await sql<{ id: string }[]>`
    insert into applications (user_id, player_name, ign, ff_uid, ff_level, current_rank, highest_rank, game_roles, play_style, experience,
      discord_username, screenshot_url, reason, contact_email, rules_accepted, status)
    values (${s?.user.id ?? null}, ${v.player_name}, ${v.ign}, ${v.ff_uid}, ${v.ff_level}, ${v.current_rank}, ${v.highest_rank}, ${v.game_roles},
      ${v.play_style}, ${v.experience}, ${v.discord_username}, ${screenshot}, ${v.reason}, ${v.contact_email}, true, 'submitted')
    returning id`;
  await createBroadcast({
    category: "guild",
    title: "New guild application",
    body: `${v.ign} (${v.current_rank}, Lv ${v.ff_level}) — ${v.game_roles.join(", ")}`,
    url: siteUrl("/dashboard/leader/applications"),
    audience: { type: "roles", roles: ["owner", "super_admin", "admin", "guild_leader", "co_leader"] },
    channels: ["site", "push"],
  });
  return { ok: true, statusUrl: `/guild/apply/status?id=${row.id}&t=${applicationToken(row.id)}` };
}
