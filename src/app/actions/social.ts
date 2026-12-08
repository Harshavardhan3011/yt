"use server";
import { actor, DENIED, fail, ok, type R } from "@/lib/action";
import { audit } from "@/lib/audit";
import { getSetting, setSetting } from "@/lib/settings";
import { PLATFORMS, validLink, normalizeSocial } from "@/lib/social";
import { queueAction } from "@/lib/ytbot";
import { str } from "@/lib/utils";

/**
 * Social Links Manager (owner / admins with site.settings). Saves the official links that the
 * website, the Discord bot and the YouTube chat bot all read. Every field is validated for its
 * platform; empty means "not used". Audited with before/after, and the YouTube bot is told to reload
 * immediately (the Discord bot picks the change up on its next 60 s config refresh).
 */
export async function saveSocialLinks(_: R, form: FormData): Promise<R> {
  const a = await actor(["site.settings", "content.manage"]);
  if (!a) return DENIED;
  const next: Record<string, string> = {};
  for (const p of PLATFORMS) {
    const v = str(form.get(p.key)).trim();
    if (!v) continue;
    if (!/^https:\/\//i.test(v)) return fail(`${p.label}: use a full https:// link.`);
    if (!validLink(p.key, v)) return fail(`${p.label}: that doesn't look like a ${p.label} link (${p.hint || p.placeholder}).`);
    next[p.key] = v;
  }
  const serverId = str(form.get("discord_server_id")).trim();
  if (serverId && !/^\d{17,20}$/.test(serverId)) return fail("Discord server ID: 17–20 digits (Server Settings → Widget, or right-click the server → Copy Server ID).");
  if (serverId) next.discord_server_id = serverId;

  const before = normalizeSocial((await getSetting("social")) as Record<string, unknown> | null);
  await setSetting("social", next);
  const after = normalizeSocial(next);
  const changed = Object.keys({ ...before, ...after }).filter((k) => before[k as keyof typeof before] !== after[k as keyof typeof after]);
  await audit(a.id, "settings.social", null, { changed, before, after });
  if (changed.length) await queueAction("reload", { reason: "social links changed" }, a.id).catch(() => null);
  return ok(changed.length ? `Saved — ${changed.length} link${changed.length === 1 ? "" : "s"} updated. Website now; YouTube bot within seconds; Discord bot within a minute.` : "Saved — nothing changed.");
}
