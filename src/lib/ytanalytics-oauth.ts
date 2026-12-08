import "server-only";
import { sql } from "./db";
import { decrypt, encrypt } from "./auth/crypto";
import { setHealth } from "./settings";

export const YT_ANALYTICS_SCOPE_LIST = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/yt-analytics-monetary.readonly",
] as const;

export const YT_ANALYTICS_SCOPE = YT_ANALYTICS_SCOPE_LIST.join(" ");
const KEY = "secret:yt_analytics";

type StoredAnalyticsToken = {
  token: string;
  channelId: string;
  channelTitle: string;
  scopes: string[];
  connectedAt: string;
  by: string | null;
};

export type AnalyticsConnectionStatus = {
  configured: boolean;
  source: "db_analytics" | "env_refresh_token" | "env_access_token" | "none";
  tokenValid: boolean;
  canAutoRefresh: boolean;
  scopes: string[];
  hasYoutubeScope: boolean;
  hasAnalyticsScope: boolean;
  hasMonetaryScope: boolean;
  channelId: string | null;
  channelTitle: string | null;
  channelMismatch: boolean;
  isBotChannel: boolean;
  connectedAt: string | null;
  warning: string | null;
  error: string | null;
};

type CachedAccess = {
  token: string;
  exp: number;
  source: "db_analytics" | "env_refresh_token" | "env_access_token";
  canAutoRefresh: boolean;
  scopes: string[];
  channelId: string | null;
  channelTitle: string | null;
  connectedAt: string | null;
  warning: string | null;
};

let cachedAccess: CachedAccess | null = null;
let inflightRefresh: Promise<CachedAccess | null> | null = null;
let lastStatusError: string | null = null;

async function loadStored(): Promise<StoredAnalyticsToken | null> {
  const row = (await sql<{ value: StoredAnalyticsToken }[]>`select value from settings where key = ${KEY}`)[0];
  return row?.value ?? null;
}

export function invalidateAnalyticsTokenCache() {
  cachedAccess = null;
  lastStatusError = null;
}

async function fetchTokenMeta(
  accessToken: string,
  scopesHint: string[] = [],
): Promise<{ scopes: string[]; expiresIn: number | null; azp: string | null; channelId: string | null; channelTitle: string | null; isBot: boolean }> {
  const expectedId = process.env.YOUTUBE_CHANNEL_ID || "";
  const botId = process.env.YOUTUBE_CHAT_BOT_CHANNEL_ID || "";

  const [tiRes, chRes] = await Promise.all([
    fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null),
    fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null),
  ]);

  let scopes: string[] = [...scopesHint];
  let expiresIn: number | null = null;
  let azp: string | null = null;
  if (tiRes?.ok) {
    const ti = (await tiRes.json().catch(() => ({}))) as { scope?: string; expires_in?: string; azp?: string };
    const parsed = String(ti.scope ?? "")
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.length) scopes = parsed;
    const exp = Number(ti.expires_in);
    if (Number.isFinite(exp)) expiresIn = exp;
    if (ti.azp) azp = ti.azp;
  }

  let channelId: string | null = null;
  let channelTitle: string | null = null;
  if (chRes?.ok) {
    const ch = (await chRes.json().catch(() => ({}))) as { items?: { id: string; snippet?: { title?: string } }[] };
    const item = ch.items?.[0];
    if (item) {
      channelId = item.id;
      channelTitle = item.snippet?.title ?? item.id;
    }
  } else if (expectedId && scopes.some((s) => s.includes("yt-analytics"))) {
    // Monetary-only tokens omit youtube.readonly (so channels.list returns 403). Verify ownership via Analytics API channel selector.
    const today = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
    const [okCreator, okBot] = await Promise.all([
      fetch(
        `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==${encodeURIComponent(expectedId)}&startDate=${start}&endDate=${today}&metrics=views`,
        { headers: { authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(8_000) },
      )
        .then((r) => r.ok)
        .catch(() => false),
      botId
        ? fetch(
            `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==${encodeURIComponent(botId)}&startDate=${start}&endDate=${today}&metrics=views`,
            { headers: { authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(8_000) },
          )
            .then((r) => r.ok)
            .catch(() => false)
        : Promise.resolve(false),
    ]);
    if (okBot && !okCreator) {
      return { scopes, expiresIn, azp, channelId: botId, channelTitle: "PG MANAGER", isBot: true };
    }
    if (okCreator) {
      channelId = expectedId;
      channelTitle = process.env.YOUTUBE_CHANNEL_HANDLE || "PAVANI GAMING";
    }
  }

  return {
    scopes,
    expiresIn,
    azp,
    channelId,
    channelTitle,
    isBot: !!(botId && channelId && channelId === botId),
  };
}

async function tryRefreshWithClient(
  refreshToken: string,
  clientId: string,
  clientSecret: string,
): Promise<{ ok: true; accessToken: string; expiresIn: number; scopes: string[] } | { ok: false; error: string }> {
  const res = await fetch(process.env.GOOGLE_TOKEN_URI || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  }).catch((e: Error) => ({ ok: false as const, status: 0, errorMsg: e.message }));

  if (!("json" in res)) return { ok: false, error: res.errorMsg };
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    return { ok: false, error: data.error_description || data.error || `HTTP ${res.status}` };
  }
  return {
    ok: true,
    accessToken: data.access_token,
    expiresIn: data.expires_in ?? 3600,
    scopes: String(data.scope ?? "")
      .split(/\s+/)
      .filter(Boolean),
  };
}

async function refreshCreatorAccessInternal(): Promise<CachedAccess | null> {
  const {
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    YOUTUBE_REFRESH_TOKEN,
    YOUTUBE_REVENUE_REFRESH_TOKEN,
    YOUTUBE_REVENUE_ACCESS_TOKEN,
  } = process.env;

  const stored = await loadStored().catch(() => null);
  const candidates: {
    refreshToken: string;
    source: "db_analytics" | "env_refresh_token";
    channelId: string | null;
    channelTitle: string | null;
    scopes: string[];
    connectedAt: string | null;
  }[] = [];

  if (stored?.token) {
    try {
      candidates.push({
        refreshToken: decrypt(stored.token),
        source: "db_analytics",
        channelId: stored.channelId,
        channelTitle: stored.channelTitle,
        scopes: stored.scopes ?? [],
        connectedAt: stored.connectedAt,
      });
    } catch {
      lastStatusError = "Saved analytics OAuth token could not be decrypted.";
    }
  }
  if (YOUTUBE_REVENUE_REFRESH_TOKEN) {
    candidates.push({
      refreshToken: YOUTUBE_REVENUE_REFRESH_TOKEN,
      source: "env_refresh_token",
      channelId: null,
      channelTitle: null,
      scopes: String(process.env.YOUTUBE_REVENUE_OAUTH_SCOPE ?? "")
        .replace(/"/g, "")
        .split(/\s+/)
        .filter(Boolean),
      connectedAt: null,
    });
  }
  if (YOUTUBE_REFRESH_TOKEN && YOUTUBE_REFRESH_TOKEN !== YOUTUBE_REVENUE_REFRESH_TOKEN) {
    candidates.push({
      refreshToken: YOUTUBE_REFRESH_TOKEN,
      source: "env_refresh_token",
      channelId: null,
      channelTitle: null,
      scopes: [],
      connectedAt: null,
    });
  }

  let refreshErr: string | null = null;

  if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET) {
    for (const c of candidates) {
      const rf = await tryRefreshWithClient(c.refreshToken, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
      if (!rf.ok) {
        refreshErr = rf.error;
        continue;
      }
      const meta = await fetchTokenMeta(rf.accessToken, [...c.scopes, ...rf.scopes]);
      if (meta.isBot) {
        refreshErr = "Token belongs to PG MANAGER moderator bot channel instead of creator channel.";
        continue;
      }
      lastStatusError = null;
      await setHealth("yt_oauth", { ok: true, error: null }).catch(() => {});
      cachedAccess = {
        token: rf.accessToken,
        exp: Date.now() + rf.expiresIn * 1000,
        source: c.source,
        canAutoRefresh: true,
        scopes: meta.scopes,
        channelId: meta.channelId ?? c.channelId,
        channelTitle: meta.channelTitle ?? c.channelTitle,
        connectedAt: c.connectedAt,
        warning: null,
      };
      return cachedAccess;
    }
  } else {
    refreshErr = "GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is missing.";
  }

  // Fallback: if an active creator access_token was provided in env (e.g. via OAuth Playground), validate via tokeninfo and use until expiry.
  if (YOUTUBE_REVENUE_ACCESS_TOKEN) {
    const meta = await fetchTokenMeta(
      YOUTUBE_REVENUE_ACCESS_TOKEN,
      String(process.env.YOUTUBE_REVENUE_OAUTH_SCOPE ?? "")
        .replace(/"/g, "")
        .split(/\s+/)
        .filter(Boolean),
    );
    if (meta.expiresIn && meta.expiresIn > 0 && !meta.isBot && meta.scopes.length) {
      const clientMismatchNote =
        refreshErr === "Unauthorized" || (meta.azp && GOOGLE_CLIENT_ID && meta.azp !== GOOGLE_CLIENT_ID)
          ? `Using active creator access token (${Math.ceil(meta.expiresIn / 60)} min remaining). Refresh token was issued by OAuth client ${meta.azp ?? "external"}, not this app's GOOGLE_CLIENT_ID — click Reconnect Creator Account below for permanent auto-refresh.`
          : refreshErr
            ? `Auto-refresh failed (${refreshErr}); using active access token (${Math.ceil(meta.expiresIn / 60)} min remaining).`
            : null;
      lastStatusError = null;
      await setHealth("yt_oauth", { ok: true, error: null }).catch(() => {});
      cachedAccess = {
        token: YOUTUBE_REVENUE_ACCESS_TOKEN,
        exp: Date.now() + Math.min(meta.expiresIn, 3600) * 1000,
        source: "env_access_token",
        canAutoRefresh: false,
        scopes: meta.scopes,
        channelId: meta.channelId,
        channelTitle: meta.channelTitle,
        connectedAt: null,
        warning: clientMismatchNote,
      };
      return cachedAccess;
    }
    if (meta.isBot) {
      lastStatusError = "Supplied revenue token belongs to PG MANAGER bot account, not PAVANI GAMING.";
      await setHealth("yt_oauth", { ok: false, error: lastStatusError }).catch(() => {});
      return null;
    }
    if (!meta.expiresIn || meta.expiresIn <= 0) {
      lastStatusError = refreshErr === "Unauthorized"
        ? "Supplied access token expired, and its refresh token belongs to another OAuth client (Unauthorized). Reconnect Creator Account using the button below."
        : `Creator OAuth token expired (${refreshErr ?? "invalid_token"}). Reconnect Creator Account below.`;
      await setHealth("yt_oauth", { ok: false, error: lastStatusError }).catch(() => {});
      return null;
    }
  }

  lastStatusError = refreshErr ?? lastStatusError ?? "No creator analytics OAuth token configured.";
  await setHealth("yt_oauth", { ok: false, error: lastStatusError }).catch(() => {});
  return null;
}

export async function getCreatorAccessBundle(opts: { forceRefresh?: boolean } = {}): Promise<CachedAccess | null> {
  if (!opts.forceRefresh && cachedAccess && cachedAccess.exp > Date.now() + 60_000) {
    return cachedAccess;
  }
  if (!inflightRefresh || opts.forceRefresh) {
    inflightRefresh = refreshCreatorAccessInternal().finally(() => {
      inflightRefresh = null;
    });
  }
  return inflightRefresh;
}

export async function getCreatorAccessToken(opts: { forceRefresh?: boolean } = {}): Promise<string | null> {
  const b = await getCreatorAccessBundle(opts);
  return b?.token ?? null;
}

export async function analyticsConnectionStatus(opts: { forceRefresh?: boolean } = {}): Promise<AnalyticsConnectionStatus> {
  const stored = await loadStored().catch(() => null);
  const envConfigured = !!(
    process.env.YOUTUBE_REVENUE_REFRESH_TOKEN ||
    process.env.YOUTUBE_REVENUE_ACCESS_TOKEN ||
    process.env.YOUTUBE_REFRESH_TOKEN
  );
  const expectedChannelId = process.env.YOUTUBE_CHANNEL_ID || "";
  const botChannelId = process.env.YOUTUBE_CHAT_BOT_CHANNEL_ID || "";

  if (!stored && !envConfigured) {
    return {
      configured: false,
      source: "none",
      tokenValid: false,
      canAutoRefresh: false,
      scopes: [],
      hasYoutubeScope: false,
      hasAnalyticsScope: false,
      hasMonetaryScope: false,
      channelId: null,
      channelTitle: null,
      channelMismatch: false,
      isBotChannel: false,
      connectedAt: null,
      warning: null,
      error: "No creator YouTube OAuth token configured.",
    };
  }

  const bundle = await getCreatorAccessBundle(opts);
  const scopes = bundle?.scopes ?? stored?.scopes ?? [];
  const hasScope = (needle: string) => scopes.includes(needle);
  const channelId = bundle?.channelId ?? stored?.channelId ?? null;
  const isBotChannel = !!(botChannelId && channelId && channelId === botChannelId);
  const channelMismatch = !!(expectedChannelId && channelId && channelId !== expectedChannelId);
  const hasMonetary = hasScope("https://www.googleapis.com/auth/yt-analytics-monetary.readonly");
  const hasAnalytics = hasScope("https://www.googleapis.com/auth/yt-analytics.readonly") || hasMonetary;

  return {
    configured: true,
    source: bundle?.source ?? (stored ? "db_analytics" : "env_refresh_token"),
    tokenValid: !!bundle?.token && !isBotChannel && !channelMismatch,
    canAutoRefresh: bundle?.canAutoRefresh ?? !!stored,
    scopes,
    hasYoutubeScope:
      hasScope("https://www.googleapis.com/auth/youtube.readonly") ||
      hasScope("https://www.googleapis.com/auth/youtube.force-ssl"),
    hasAnalyticsScope: hasAnalytics,
    hasMonetaryScope: hasMonetary,
    channelId,
    channelTitle: bundle?.channelTitle ?? stored?.channelTitle ?? null,
    channelMismatch,
    isBotChannel,
    connectedAt: bundle?.connectedAt ?? stored?.connectedAt ?? null,
    warning: bundle?.warning ?? null,
    error: isBotChannel
      ? "Token belongs to PG MANAGER bot account, not PAVANI GAMING creator channel."
      : channelMismatch
        ? `Connected channel (${channelId}) does not match configured channel (${expectedChannelId}).`
        : lastStatusError,
  };
}

export async function exchangeAnalyticsCode(code: string, redirect: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  const j = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !j.access_token) {
    throw new Error(`Token exchange failed (${j.error_description || j.error || res.status})`);
  }
  if (!j.refresh_token) {
    throw new Error("Google did not return a refresh token. Revoke existing access and re-consent.");
  }
  const meta = await fetchTokenMeta(j.access_token);
  const scopes = meta.scopes.length
    ? meta.scopes
    : String(j.scope ?? "")
        .split(/\s+/)
        .filter(Boolean);
  if (!meta.channelId) {
    throw new Error("This Google account has no YouTube channel.");
  }
  return {
    refreshToken: j.refresh_token,
    scopes,
    channel: { id: meta.channelId, title: meta.channelTitle ?? meta.channelId },
  };
}

export async function saveAnalyticsToken(
  refreshToken: string,
  channel: { id: string; title: string },
  scopes: string[],
  by: string | null,
) {
  const value: StoredAnalyticsToken = {
    token: encrypt(refreshToken),
    channelId: channel.id,
    channelTitle: channel.title,
    scopes,
    connectedAt: new Date().toISOString(),
    by,
  };
  await sql`
    insert into settings (key, value, updated_at)
    values (${KEY}, ${sql.json(value as never)}, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()`;
  invalidateAnalyticsTokenCache();
  await setHealth("yt_oauth", { ok: true, error: null }).catch(() => {});
}

export async function clearAnalyticsToken() {
  const s = await loadStored().catch(() => null);
  await sql`delete from settings where key = ${KEY}`;
  invalidateAnalyticsTokenCache();
  if (s?.token) {
    try {
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: decrypt(s.token) }),
        cache: "no-store",
      });
    } catch {}
  }
}
