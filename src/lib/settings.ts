import { sql } from "./db";
import { cached, invalidate } from "./cache";

export type Features = {
  recruitment: boolean;
  community: boolean;
  polls: boolean;
  fan_xp: boolean;
  rewards: boolean;
  web_push: boolean;
  discord: boolean;
  tournaments: boolean;
  scrims: boolean;
  giveaways: boolean;
  maintenance: boolean;
  fan_posts_need_approval: boolean;
  application_screenshot: "off" | "optional" | "required";
};

export type XpConfig = Record<
  "daily_login" | "streak_3" | "streak_7" | "poll_vote" | "approved_post" | "approved_fanart" | "event_participation",
  number
> &
  // YouTube live chat XP (viewers who linked their channel with !link); missing = defaults in lib/xp
  Partial<Record<"yt_chat" | "yt_stream" | "yt_chat_cap", number>>;
export type Level = { name: string; xp: number };

export type Creator = {
  name: string;
  tagline: string;
  intro: string;
  journey: string;
  streaming_journey: string;
  gameplay: string;
  categories: string[];
  business_email: string;
  collab_info: string;
  sponsor_info: string;
  contact_email: string;
};

export type Social = Record<string, string>;

export type GuildInfo = {
  name: string;
  guild_id: string;
  description: string;
  level: number | null;
  max_members: number;
  logo_url: string;
  banner_url: string;
  recruitment_open: boolean;
  requirements: string[];
  discord_url: string;
};

export type Recruitment = { roles: string[]; play_styles: string[]; ranks: string[]; min_level: number };

export type DiscordConfig = {
  channels: Record<string, string>;
  roles: Record<string, string>;
  stat_channels: Record<string, string>;
};

type SettingMap = {
  features: Features;
  xp: XpConfig;
  levels: Level[];
  creator: Creator;
  social: Social;
  guild: GuildInfo;
  recruitment: Recruitment;
  team_types: string[];
  discord: DiscordConfig;
};

/** Every setting except health beacons and daily snapshots, loaded in ONE query and cached briefly. */
function allSettings() {
  return cached("settings:all", 15_000, async () => {
    const rows = await sql<{ key: string; value: unknown }[]>`
      select key, value from settings where key not like 'health:%' and key not like 'yt:snap:%'`;
    return new Map(rows.map((r) => [r.key, r.value]));
  });
}

export async function getSetting<K extends keyof SettingMap>(key: K): Promise<SettingMap[K]> {
  return (await allSettings()).get(key) as SettingMap[K];
}

export async function getSettings<K extends keyof SettingMap>(keys: K[]): Promise<Pick<SettingMap, K>> {
  const all = await allSettings();
  return Object.fromEntries(keys.map((k) => [k, all.get(k)])) as Pick<SettingMap, K>;
}

export async function setSetting<K extends keyof SettingMap>(key: K, value: SettingMap[K]) {
  await setKv(key, value);
}

/** health:* and yt:snap:* keys are read straight from the DB; everything else from the cache. */
export async function getKv<T = unknown>(key: string): Promise<T | null> {
  if (key.startsWith("health:") || key.startsWith("yt:snap:")) {
    const rows = await sql<{ value: T }[]>`select value from settings where key = ${key}`;
    return rows[0]?.value ?? null;
  }
  return ((await allSettings()).get(key) as T) ?? null;
}

export async function setKv(key: string, value: unknown) {
  await sql`insert into settings (key, value, updated_at) values (${key}, ${sql.json(value as never)}, now())
            on conflict (key) do update set value = excluded.value, updated_at = now()`;
  if (!key.startsWith("health:") && !key.startsWith("yt:snap:")) invalidate("settings:");
}

/** Health beacons are only written when the state changes or once a minute, to keep DB traffic low. */
const lastHealth = new Map<string, { ok: boolean; at: number }>();
export async function setHealth(key: string, value: { ok: boolean; [k: string]: unknown }) {
  const prev = lastHealth.get(key);
  if (prev && prev.ok === value.ok && Date.now() - prev.at < 60_000) return;
  lastHealth.set(key, { ok: value.ok, at: Date.now() });
  await setKv(`health:${key}`, { ...value, at: new Date().toISOString() });
}

export function levelFor(xp: number, levels: Level[]) {
  const sorted = [...levels].sort((a, b) => a.xp - b.xp);
  let current = sorted[0];
  let next: Level | null = null;
  for (let i = 0; i < sorted.length; i++) {
    if (xp >= sorted[i].xp) {
      current = sorted[i];
      next = sorted[i + 1] ?? null;
    }
  }
  const progress = next ? Math.min(1, (xp - current.xp) / (next.xp - current.xp)) : 1;
  return { current, next, progress };
}
