import { getSetting } from "@/lib/settings";

/**
 * Official social links — the single source of truth for the website AND the Bujjiii bots.
 * Stored in settings["social"] (edited in Dashboard → Admin → Social links). Everything that shows
 * or sends a social link reads it through here, so a change applies everywhere within ~15 s
 * (settings cache) on the site and within a minute in Discord / YouTube chat — no rebuild, no restart.
 * Only links that pass validation are ever shown; placeholders and malformed links are dropped.
 */

export type SocialKey = "youtube" | "instagram" | "discord" | "website" | "x" | "facebook" | "whatsapp" | "telegram" | "threads";

type Platform = { key: SocialKey; label: string; placeholder: string; pattern: RegExp; hint: string; primary?: boolean };

export const PLATFORMS: Platform[] = [
  { key: "youtube", label: "YouTube", primary: true, placeholder: "https://www.youtube.com/@channel", hint: "Channel link (youtube.com/@handle)", pattern: /^https:\/\/(www\.|m\.)?youtube\.com\/(@[\w.-]{3,30}|channel\/UC[\w-]{22}|c\/[\w.-]{2,100})\/?$/i },
  { key: "instagram", label: "Instagram", primary: true, placeholder: "https://www.instagram.com/handle/", hint: "Profile link", pattern: /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9._]{1,30}\/?$/ },
  { key: "discord", label: "Discord", primary: true, placeholder: "https://discord.gg/invite", hint: "Permanent invite link (set it to never expire)", pattern: /^https:\/\/(discord\.gg|(www\.)?discord\.com\/invite)\/[A-Za-z0-9-]{2,32}\/?$/ },
  { key: "website", label: "Website", primary: true, placeholder: "https://example.com", hint: "Official website (used in bot replies)", pattern: /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[\w./-]*)?$/i },
  { key: "x", label: "X (Twitter)", placeholder: "https://x.com/handle", hint: "", pattern: /^https:\/\/(www\.)?(x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/?$/ },
  { key: "facebook", label: "Facebook", placeholder: "https://www.facebook.com/page", hint: "", pattern: /^https:\/\/(www\.|m\.)?facebook\.com\/[\w.-]{2,100}\/?$/ },
  { key: "whatsapp", label: "WhatsApp", placeholder: "https://whatsapp.com/channel/…", hint: "Channel or group invite", pattern: /^https:\/\/(wa\.me\/\d{6,15}|chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}|(www\.)?whatsapp\.com\/channel\/[A-Za-z0-9]{10,40})\/?$/ },
  { key: "telegram", label: "Telegram", placeholder: "https://t.me/channel", hint: "", pattern: /^https:\/\/t\.me\/[A-Za-z0-9_+]{3,64}\/?$/ },
  { key: "threads", label: "Threads", placeholder: "https://www.threads.net/@handle", hint: "", pattern: /^https:\/\/(www\.)?threads\.(net|com)\/@[A-Za-z0-9._]{1,30}\/?$/ },
];

export type SocialLinks = Partial<Record<SocialKey, string>> & {
  /** "@handle" derived from the Instagram URL */
  instagram_handle?: string;
  /** Discord server (guild) ID the invite belongs to — shown to admins, sent to the bot */
  discord_server_id?: string;
};

const PLACEHOLDER = /(example\.com|your[-_]?(handle|channel|server|link)|xxxx|changeme|placeholder|localhost|127\.0\.0\.1)/i;

/** Returns the cleaned link, or null when it is empty, a placeholder or not a link for that platform. */
export function validLink(key: SocialKey, raw: unknown): string | null {
  const v = String(raw ?? "").trim();
  if (!v || PLACEHOLDER.test(v)) return null;
  const p = PLATFORMS.find((x) => x.key === key);
  if (!p || !p.pattern.test(v)) return null;
  return v;
}

export function instagramHandle(url: string | null | undefined) {
  const m = /instagram\.com\/([A-Za-z0-9._]{1,30})/.exec(url ?? "");
  return m ? `@${m[1]}` : undefined;
}

/** Normalise whatever is stored: only valid links survive, derived fields are filled in. */
export function normalizeSocial(raw: Record<string, unknown> | null | undefined): SocialLinks {
  const out: SocialLinks = {};
  for (const p of PLATFORMS) {
    const v = validLink(p.key, raw?.[p.key]);
    if (v) out[p.key] = v;
  }
  if (out.instagram) out.instagram_handle = instagramHandle(out.instagram);
  const id = String(raw?.discord_server_id ?? "").trim();
  if (/^\d{17,20}$/.test(id)) out.discord_server_id = id;
  return out;
}

export const OFFICIAL_SOCIAL_DEFAULTS = {
  youtube: "https://www.youtube.com/@PAVANI_GAMING",
  instagram: "https://www.instagram.com/pavanigaming_27/",
  discord: "https://discord.gg/3zFZZTAYzC",
  website: "https://pavanigaming.payxa.in",
} as const;

export async function getSocial(): Promise<SocialLinks> {
  const raw = (await getSetting("social")) as Record<string, unknown> | null;
  if (!raw || !Object.keys(raw).length) {
    return normalizeSocial({ ...OFFICIAL_SOCIAL_DEFAULTS });
  }
  return normalizeSocial(raw);
}

/** [key, url, label] for every valid link, in display order (primary platforms first). */
export function socialEntries(s: SocialLinks, { includeWebsite = false } = {}) {
  return PLATFORMS.filter((p) => s[p.key] && (includeWebsite || p.key !== "website")).map((p) => ({ key: p.key, url: s[p.key]!, label: p.label }));
}

/** Safe attributes for every external social link. */
export const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const;
