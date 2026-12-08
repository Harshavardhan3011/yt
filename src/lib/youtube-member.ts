import "server-only";
import { sql } from "./db";
import { decrypt, encrypt, sha256, token } from "./auth/crypto";
import { audit } from "./audit";
import { setHealth } from "./settings";

/** Strictly read-only permission for personal member channel ownership & public stats verification. */
export const YT_MEMBER_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
export const REFRESH_COOLDOWN_MS = 2 * 60_000;

/** "connected" = ownership verified with Google; "unverified" = channel URL typed in by the member (never counts as proof). */
export type MemberYoutubeStatus = "connected" | "needs_reconnect" | "revoked" | "missing_channel" | "error" | "unverified";

export type YoutubeChannelSummary = {
  channelId: string;
  channelTitle: string;
  channelHandle: string | null;
  channelUrl: string;
  avatarUrl: string | null;
  subscriberCount: number | null;
  hiddenSubscriberCount: boolean;
  viewCount: number | null;
  videoCount: number | null;
};

export type MemberYoutubeConnection = YoutubeChannelSummary & {
  userId: string;
  publicVisible: boolean;
  status: MemberYoutubeStatus;
  lastError: string | null;
  hasRefreshToken: boolean;
  connectedAt: Date;
  lastSyncedAt: Date;
};

export type PublicMemberYoutube = YoutubeChannelSummary & {
  connectedAt: Date;
  lastSyncedAt: Date;
};

type GoogleChannelItem = {
  id?: string;
  snippet?: {
    title?: string;
    customUrl?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
  statistics?: {
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
    viewCount?: string;
    videoCount?: string;
  };
};

function toNonNegInt(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : null;
}

export function normalizeHandle(customUrl?: string | null): string | null {
  const raw = String(customUrl ?? "").trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^\/+/, "");
  if (!cleaned) return null;
  return cleaned.startsWith("@") ? cleaned : `@${cleaned}`;
}

export function buildChannelUrl(channelId: string, handle: string | null): string {
  if (handle && /^@[A-Za-z0-9_.-]{3,100}$/.test(handle)) {
    return `https://www.youtube.com/${handle}`;
  }
  return `https://www.youtube.com/channel/${encodeURIComponent(channelId)}`;
}

export function normalizeGoogleChannelItem(item: GoogleChannelItem): YoutubeChannelSummary | null {
  const channelId = String(item.id ?? "").trim();
  if (!channelId) return null;
  const channelTitle = String(item.snippet?.title ?? "").trim() || channelId;
  const channelHandle = normalizeHandle(item.snippet?.customUrl);
  const thumbs = item.snippet?.thumbnails;
  const avatarUrl = thumbs?.high?.url || thumbs?.medium?.url || thumbs?.default?.url || null;
  const hiddenSubscriberCount = Boolean(item.statistics?.hiddenSubscriberCount);
  const subscriberCount = hiddenSubscriberCount ? null : toNonNegInt(item.statistics?.subscriberCount);
  const viewCount = toNonNegInt(item.statistics?.viewCount);
  const videoCount = toNonNegInt(item.statistics?.videoCount);

  return {
    channelId,
    channelTitle: channelTitle.slice(0, 120),
    channelHandle: channelHandle ? channelHandle.slice(0, 120) : null,
    channelUrl: buildChannelUrl(channelId, channelHandle),
    avatarUrl,
    subscriberCount,
    hiddenSubscriberCount,
    viewCount,
    videoCount,
  };
}

export async function revokeGoogleTokenBestEffort(rawToken: string | null | undefined) {
  if (!rawToken) return;
  try {
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: rawToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    /* best effort */
  }
}

export async function exchangeMemberYoutubeCode(code: string, redirectUri: string): Promise<{
  refreshToken: string | null;
  accessToken: string;
  scopes: string[];
  channels: YoutubeChannelSummary[];
}> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth client is not configured.");
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(`token_exchange_failed:${tokenJson.error ?? tokenRes.status}`);
  }

  const scopes = String(tokenJson.scope ?? "")
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!scopes.some((s) => s === YT_MEMBER_SCOPE || s === "https://www.googleapis.com/auth/youtube.readonly")) {
    await revokeGoogleTokenBestEffort(tokenJson.refresh_token || tokenJson.access_token);
    throw new Error("scope_missing");
  }

  const chRes = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true&maxResults=50",
    {
      headers: { authorization: `Bearer ${tokenJson.access_token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    },
  );
  const chJson = (await chRes.json().catch(() => ({}))) as {
    items?: GoogleChannelItem[];
    error?: { message?: string };
  };
  if (!chRes.ok) {
    await revokeGoogleTokenBestEffort(tokenJson.refresh_token || tokenJson.access_token);
    throw new Error(`channels_fetch_failed:${chRes.status}`);
  }

  const channels = (chJson.items ?? [])
    .map(normalizeGoogleChannelItem)
    .filter((c): c is YoutubeChannelSummary => c !== null);

  return {
    refreshToken: tokenJson.refresh_token ?? null,
    accessToken: tokenJson.access_token,
    scopes,
    channels,
  };
}

export async function isChannelLinkedToOtherUser(channelId: string, userId: string): Promise<boolean> {
  const rows = await sql<{ user_id: string }[]>`
    select user_id from youtube_connections where channel_id = ${channelId} and user_id <> ${userId} limit 1`;
  return rows.length > 0;
}

export type YoutubeTokenCheckError =
  | "token_invalid"
  | "wrong_client"
  | "scope_missing"
  | "account_mismatch"
  | "api_disabled"
  | "temporary";

type GoogleApiError = {
  error?: {
    status?: string;
    errors?: { reason?: string }[];
    details?: { reason?: string; metadata?: { consumer?: string; service?: string; activationUrl?: string } }[];
  };
};

/**
 * Firebase's Google sign-in uses the Firebase project's own OAuth web client, whose client ID starts with the
 * project number. FIREBASE_GOOGLE_CLIENT_ID (optional) pins the exact client.
 */
function isFirebaseGoogleClient(azp: string | undefined): boolean {
  if (!azp) return false;
  const pinned = process.env.FIREBASE_GOOGLE_CLIENT_ID?.trim();
  if (pinned) return azp === pinned;
  const projectNumber =
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() ||
    (process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.split(":")[1] ?? "").trim();
  return /^\d+$/.test(projectNumber) && azp.startsWith(`${projectNumber}-`) && azp.endsWith(".apps.googleusercontent.com");
}

/**
 * Verifies a short-lived Google OAuth ACCESS token (from Firebase GoogleAuthProvider, not the Firebase ID token)
 * and returns the channels it owns via channels.list(mine=true). The token is used once and never stored.
 */
export async function channelsForGoogleAccessToken(
  accessToken: string,
  opts: { expectedGoogleSub?: string } = {},
): Promise<{ ok: true; channels: YoutubeChannelSummary[] } | { ok: false; error: YoutubeTokenCheckError }> {
  try {
    const infoRes = await fetch("https://oauth2.googleapis.com/tokeninfo", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ access_token: accessToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (infoRes.status >= 500) return { ok: false, error: "temporary" };
    const info = (await infoRes.json().catch(() => ({}))) as {
      azp?: string;
      aud?: string;
      sub?: string;
      scope?: string;
      expires_in?: string | number;
    };
    if (!infoRes.ok || Number(info.expires_in ?? 0) <= 0) return { ok: false, error: "token_invalid" };
    if (!isFirebaseGoogleClient(info.azp ?? info.aud)) return { ok: false, error: "wrong_client" };
    const scopes = String(info.scope ?? "").split(/\s+/);
    if (!scopes.includes(YT_MEMBER_SCOPE)) return { ok: false, error: "scope_missing" };

    // The access token must belong to the same Google account as the verified Firebase ID token.
    if (opts.expectedGoogleSub) {
      let sub = info.sub ?? null;
      if (!sub) {
        const ui = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
          headers: { authorization: `Bearer ${accessToken}` },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        sub = ui.ok ? (((await ui.json().catch(() => ({}))) as { sub?: string }).sub ?? null) : null;
      }
      if (!sub || sub !== opts.expectedGoogleSub) return { ok: false, error: "account_mismatch" };
    }

    const chRes = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true&maxResults=50",
      { headers: { authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(8000) },
    );
    const chJson = (await chRes.json().catch(() => ({}))) as { items?: GoogleChannelItem[] } & GoogleApiError;
    if (!chRes.ok) {
      const reason = chJson.error?.errors?.[0]?.reason ?? "";
      const detail = chJson.error?.details?.find((d) => d.reason);
      if (chRes.status === 401) return { ok: false, error: "token_invalid" };
      if (reason === "accessNotConfigured" || detail?.reason === "SERVICE_DISABLED") {
        // Google bills OAuth calls to the project that owns the sign-in client — record exactly which one.
        const project = detail?.metadata?.consumer ?? "the Firebase project";
        const msg = `YouTube Data API v3 is not enabled in Google Cloud ${project}, which owns the Firebase Google sign-in client.`;
        console.error("[yt-verify]", msg);
        await setHealth("yt_member_verify", { ok: false, error: msg }).catch(() => {});
        return { ok: false, error: "api_disabled" };
      }
      if (reason === "insufficientPermissions") return { ok: false, error: "scope_missing" };
      console.error("[yt-verify] channels.list failed", chRes.status, reason || detail?.reason || "");
      return { ok: false, error: "temporary" };
    }
    await setHealth("yt_member_verify", { ok: true, error: null }).catch(() => {});
    const channels = (chJson.items ?? [])
      .map(normalizeGoogleChannelItem)
      .filter((c): c is YoutubeChannelSummary => c !== null);
    return { ok: true, channels };
  } catch {
    return { ok: false, error: "temporary" };
  }
}

/** Accepts a channel ID, @handle, or youtube.com /channel/, /@handle or /user/ URL. */
export function parseYoutubeChannelInput(
  raw: string,
): { kind: "id" | "handle" | "username"; value: string } | { error: string } {
  const input = raw.trim();
  if (!input || input.length > 200) return { error: "Paste your YouTube channel link." };
  if (/^UC[A-Za-z0-9_-]{22}$/.test(input)) return { kind: "id", value: input };
  if (/^@[A-Za-z0-9_.·-]{3,100}$/.test(input)) return { kind: "handle", value: input };
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return { error: "That doesn't look like a YouTube channel link." };
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (host !== "youtube.com") return { error: "Use a youtube.com channel link." };
  const parts = u.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts[0] === "channel" && /^UC[A-Za-z0-9_-]{22}$/.test(parts[1] ?? "")) return { kind: "id", value: parts[1] };
  if (parts[0]?.startsWith("@") && /^@[A-Za-z0-9_.·-]{3,100}$/.test(parts[0])) return { kind: "handle", value: parts[0] };
  if (parts[0] === "user" && /^[A-Za-z0-9_.-]{1,100}$/.test(parts[1] ?? "")) return { kind: "username", value: parts[1] };
  if (parts[0] === "c") return { error: "Old /c/ links can't be looked up. Use your @handle or /channel/ link instead." };
  return { error: "Use your channel link, e.g. youtube.com/@yourhandle." };
}

/** Public channel lookup with the site's API key (no user authorization involved). */
async function lookupPublicChannel(
  q: { kind: "id" | "handle" | "username"; value: string },
): Promise<YoutubeChannelSummary | null | "unavailable"> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return "unavailable";
  const param = q.kind === "id" ? "id" : q.kind === "handle" ? "forHandle" : "forUsername";
  try {
    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&${param}=${encodeURIComponent(q.value)}`,
      { headers: { "x-goog-api-key": key }, cache: "no-store", signal: AbortSignal.timeout(8000) },
    );
    if (!res.ok) return "unavailable";
    const j = (await res.json().catch(() => ({}))) as { items?: GoogleChannelItem[] };
    return j.items?.[0] ? normalizeGoogleChannelItem(j.items[0]) : null;
  } catch {
    return "unavailable";
  }
}

/** Manual, UNVERIFIED channel link. Never replaces a Google-verified link and never claims a channel someone else holds. */
export async function linkManualYoutubeChannel(
  userId: string,
  rawInput: string,
): Promise<{ ok: true; channel: YoutubeChannelSummary } | { ok: false; error: string }> {
  const parsed = parseYoutubeChannelInput(rawInput);
  if ("error" in parsed) return { ok: false, error: parsed.error };

  const mine = (
    await sql<{ status: MemberYoutubeStatus }[]>`select status from youtube_connections where user_id = ${userId} limit 1`
  )[0];
  if (mine && mine.status !== "unverified") {
    return { ok: false, error: "You already have a Google-verified channel. Disconnect it first to add a different one manually." };
  }

  const channel = await lookupPublicChannel(parsed);
  if (channel === "unavailable") return { ok: false, error: "Channel lookup is temporarily unavailable. Try again shortly." };
  if (!channel) return { ok: false, error: "No YouTube channel was found for that link." };

  let saved: Awaited<ReturnType<typeof saveMemberYoutubeConnection>>;
  try {
    saved = await saveMemberYoutubeConnection({
      userId,
      channel,
      refreshToken: null,
      scopes: [],
      status: "unverified",
    });
  } catch (e) {
    // 23514 = status check constraint: db/013_youtube_unverified.sql has not been applied yet.
    if ((e as { code?: string }).code === "23514") {
      return { ok: false, error: "Linking by URL isn't switched on yet. Use Connect with Google instead." };
    }
    throw e;
  }
  if (!saved.ok) return { ok: false, error: "That YouTube channel is already linked to another PAVANI GAMING account." };
  return { ok: true, channel };
}

export async function saveMemberYoutubeConnection(opts: {
  userId: string;
  channel: YoutubeChannelSummary;
  refreshToken: string | null;
  scopes: string[];
  /** "connected" = ownership verified with Google (default). */
  status?: "connected" | "unverified";
}): Promise<{ ok: true } | { ok: false; error: "channel_taken" }> {
  const status = opts.status ?? "connected";
  const verified = status === "connected";
  const other = (
    await sql<{ user_id: string; status: MemberYoutubeStatus }[]>`
      select user_id, status from youtube_connections
      where channel_id = ${opts.channel.channelId} and user_id <> ${opts.userId} limit 1`
  )[0];
  if (other) {
    // A verified owner always wins over someone who only typed the channel URL in.
    if (!verified || other.status !== "unverified") return { ok: false, error: "channel_taken" };
    await sql`
      delete from youtube_connections
      where user_id = ${other.user_id} and channel_id = ${opts.channel.channelId} and status = 'unverified'`;
    await audit(other.user_id, "youtube.unverified_claim_replaced", opts.channel.channelId, { verifiedBy: opts.userId });
  }

  const existing = (
    await sql<{ channel_id: string; encrypted_refresh_token: string | null }[]>`
      select channel_id, encrypted_refresh_token from youtube_connections where user_id = ${opts.userId} limit 1`
  )[0];

  const encRefresh = opts.refreshToken
    ? encrypt(opts.refreshToken)
    : existing && existing.channel_id === opts.channel.channelId
      ? existing.encrypted_refresh_token
      : null;

  try {
  await sql`
    insert into youtube_connections (
      user_id, channel_id, channel_title, channel_handle, channel_url, avatar_url,
      subscriber_count, hidden_subscriber_count, view_count, video_count,
      status, last_error, encrypted_refresh_token, scopes, connected_at, last_synced_at, updated_at
    )
    values (
      ${opts.userId}, ${opts.channel.channelId}, ${opts.channel.channelTitle}, ${opts.channel.channelHandle},
      ${opts.channel.channelUrl}, ${opts.channel.avatarUrl},
      ${opts.channel.subscriberCount}, ${opts.channel.hiddenSubscriberCount}, ${opts.channel.viewCount}, ${opts.channel.videoCount},
      ${status}, null, ${encRefresh}, ${opts.scopes}, now(), now(), now()
    )
    on conflict (user_id) do update set
      channel_id = excluded.channel_id,
      channel_title = excluded.channel_title,
      channel_handle = excluded.channel_handle,
      channel_url = excluded.channel_url,
      avatar_url = excluded.avatar_url,
      subscriber_count = excluded.subscriber_count,
      hidden_subscriber_count = excluded.hidden_subscriber_count,
      view_count = excluded.view_count,
      video_count = excluded.video_count,
      status = excluded.status,
      last_error = null,
      -- keep a working refresh token when Google omits a new one, but never carry it over to a different channel
      encrypted_refresh_token = case
        when youtube_connections.channel_id = excluded.channel_id
          then coalesce(excluded.encrypted_refresh_token, youtube_connections.encrypted_refresh_token)
        else excluded.encrypted_refresh_token
      end,
      scopes = excluded.scopes,
      connected_at = case
        when youtube_connections.channel_id = excluded.channel_id then youtube_connections.connected_at
        else now()
      end,
      last_synced_at = now(),
      updated_at = now()`;
  } catch (e) {
    // Two accounts racing for the same channel: the unique(channel_id) constraint decides — never a duplicate.
    if ((e as { code?: string }).code === "23505") return { ok: false, error: "channel_taken" };
    throw e;
  }

  // Google-verified ownership also counts for live chat (!vote, coins, membership) — but never
  // overwrites a live-chat link the user (or another user) already has. A typed-in URL proves nothing, so it is skipped.
  if (verified) {
    await sql`
      insert into ytbot_links (channel_id, user_id, display_name)
      values (${opts.channel.channelId}, ${opts.userId}, ${opts.channel.channelTitle.slice(0, 80)})
      on conflict do nothing`.catch(() => {});
  }

  await audit(opts.userId, verified ? "youtube.member_connect" : "youtube.member_link_unverified", opts.channel.channelId, {
    title: opts.channel.channelTitle,
  });
  return { ok: true };
}

export async function createPendingYoutubeSelection(opts: {
  userId: string;
  sessionId: string | null;
  refreshToken: string | null;
  scopes: string[];
  channels: YoutubeChannelSummary[];
  nextPath: string;
}): Promise<string> {
  const raw = token(24);
  const hash = sha256(raw);
  const encRefresh = opts.refreshToken ? encrypt(opts.refreshToken) : null;

  await sql`delete from youtube_pending_selections where user_id = ${opts.userId}`;
  await sql`
    insert into youtube_pending_selections (id, user_id, session_id, encrypted_refresh_token, scopes, channels, next_path, expires_at)
    values (
      ${hash},
      ${opts.userId},
      ${opts.sessionId},
      ${encRefresh},
      ${opts.scopes},
      ${sql.json(opts.channels as never)},
      ${opts.nextPath},
      now() + interval '10 minutes'
    )`;
  return raw;
}

export async function getPendingYoutubeSelection(
  rawToken: string | null | undefined,
  userId: string,
): Promise<{
  id: string;
  channels: YoutubeChannelSummary[];
  nextPath: string;
} | null> {
  if (!rawToken || rawToken.length < 16) return null;
  const rows = await sql<{
    id: string;
    channels: YoutubeChannelSummary[];
    next_path: string;
  }[]>`
    select id, channels, next_path
    from youtube_pending_selections
    where id = ${sha256(rawToken)} and user_id = ${userId} and expires_at > now()
    limit 1`;
  const r = rows[0];
  if (!r || !Array.isArray(r.channels) || !r.channels.length) return null;
  return { id: r.id, channels: r.channels, nextPath: r.next_path };
}

export async function confirmPendingYoutubeSelection(opts: {
  rawToken: string;
  userId: string;
  sessionId: string;
  channelId: string;
}): Promise<{ ok: true; channel: YoutubeChannelSummary; nextPath: string } | { ok: false; error: string }> {
  const hash = sha256(opts.rawToken);
  const rows = await sql<{
    id: string;
    user_id: string;
    session_id: string | null;
    encrypted_refresh_token: string | null;
    scopes: string[];
    channels: YoutubeChannelSummary[];
    next_path: string;
  }[]>`
    select id, user_id, session_id, encrypted_refresh_token, scopes, channels, next_path
    from youtube_pending_selections
    where id = ${hash} and user_id = ${opts.userId} and expires_at > now()
    limit 1`;
  const pending = rows[0];
  if (!pending) return { ok: false, error: "Channel selection expired. Click Connect YouTube again." };
  if (pending.session_id && pending.session_id !== opts.sessionId) {
    return { ok: false, error: "Session changed since YouTube authorization. Please try connecting again." };
  }
  const chosen = (pending.channels ?? []).find((c) => c.channelId === opts.channelId);
  if (!chosen) return { ok: false, error: "Selected channel was not part of your Google authorization." };

  const rawRefresh = pending.encrypted_refresh_token ? decrypt(pending.encrypted_refresh_token) : null;
  const saved = await saveMemberYoutubeConnection({
    userId: opts.userId,
    channel: chosen,
    refreshToken: rawRefresh,
    scopes: pending.scopes ?? [YT_MEMBER_SCOPE],
  });
  if (!saved.ok) {
    return { ok: false, error: "That YouTube channel is already linked to another PAVANI GAMING account." };
  }

  await sql`delete from youtube_pending_selections where id = ${pending.id}`;
  return { ok: true, channel: chosen, nextPath: pending.next_path };
}

export async function cancelPendingYoutubeSelection(rawToken: string | null | undefined, userId: string) {
  if (!rawToken) return;
  const rows = await sql<{ encrypted_refresh_token: string | null }[]>`
    delete from youtube_pending_selections
    where id = ${sha256(rawToken)} and user_id = ${userId}
    returning encrypted_refresh_token`;
  const raw = rows[0]?.encrypted_refresh_token ? decrypt(rows[0].encrypted_refresh_token) : null;
  await revokeGoogleTokenBestEffort(raw);
}

type DbConnRow = {
  user_id: string;
  channel_id: string;
  channel_title: string;
  channel_handle: string | null;
  channel_url: string;
  avatar_url: string | null;
  subscriber_count: string | number | null;
  hidden_subscriber_count: boolean;
  view_count: string | number | null;
  video_count: number | null;
  public_visible: boolean;
  status: MemberYoutubeStatus;
  last_error: string | null;
  encrypted_refresh_token: string | null;
  connected_at: Date;
  last_synced_at: Date;
};

function mapConn(r: DbConnRow): MemberYoutubeConnection {
  return {
    userId: r.user_id,
    channelId: r.channel_id,
    channelTitle: r.channel_title,
    channelHandle: r.channel_handle,
    channelUrl: r.channel_url,
    avatarUrl: r.avatar_url,
    subscriberCount: r.subscriber_count === null ? null : Number(r.subscriber_count),
    hiddenSubscriberCount: !!r.hidden_subscriber_count,
    viewCount: r.view_count === null ? null : Number(r.view_count),
    videoCount: r.video_count === null ? null : Number(r.video_count),
    publicVisible: !!r.public_visible,
    status: r.status,
    lastError: r.last_error,
    hasRefreshToken: !!r.encrypted_refresh_token,
    connectedAt: new Date(r.connected_at),
    lastSyncedAt: new Date(r.last_synced_at),
  };
}

export async function getMemberYoutubeConnection(userId: string): Promise<MemberYoutubeConnection | null> {
  const rows = await sql<DbConnRow[]>`
    select user_id, channel_id, channel_title, channel_handle, channel_url, avatar_url,
           subscriber_count, hidden_subscriber_count, view_count, video_count,
           public_visible, status, last_error, encrypted_refresh_token, connected_at, last_synced_at
    from youtube_connections
    where user_id = ${userId}
    limit 1`;
  return rows[0] ? mapConn(rows[0]) : null;
}

export async function refreshMemberYoutubeConnection(userId: string): Promise<{
  ok: boolean;
  cached?: boolean;
  error?: string;
  connection?: MemberYoutubeConnection | null;
}> {
  const row = (
    await sql<DbConnRow[]>`
      select user_id, channel_id, channel_title, channel_handle, channel_url, avatar_url,
             subscriber_count, hidden_subscriber_count, view_count, video_count,
             public_visible, status, last_error, encrypted_refresh_token, connected_at, last_synced_at
      from youtube_connections where user_id = ${userId} limit 1`
  )[0];
  if (!row) return { ok: false, error: "No YouTube channel connected." };

  const elapsedMs = Date.now() - new Date(row.last_synced_at).getTime();
  if ((row.status === "connected" || row.status === "unverified") && elapsedMs < REFRESH_COOLDOWN_MS) {
    return {
      ok: true,
      cached: true,
      connection: mapConn(row),
    };
  }

  // Public statistics need no user authorization: ownership was proven once, no token is kept.
  if (!row.encrypted_refresh_token) {
    const fresh = await lookupPublicChannel({ kind: "id", value: row.channel_id });
    if (fresh === "unavailable") {
      return { ok: false, error: "Temporary YouTube Data API issue. Cached stats were kept." };
    }
    if (!fresh) {
      await sql`
        update youtube_connections
        set status = case when status = 'unverified' then 'unverified' else 'missing_channel' end,
            last_error = 'Connected channel was not returned by YouTube.',
            updated_at = now()
        where user_id = ${userId}`;
      return { ok: false, error: "Channel no longer accessible on YouTube. Reconnect or disconnect." };
    }
    // An unverified link stays unverified; every other status was Google-verified when it was created.
    const nextStatus: MemberYoutubeStatus = row.status === "unverified" ? "unverified" : "connected";
    await sql`
      update youtube_connections
      set channel_title = ${fresh.channelTitle},
          channel_handle = ${fresh.channelHandle},
          channel_url = ${fresh.channelUrl},
          avatar_url = ${fresh.avatarUrl},
          subscriber_count = ${fresh.subscriberCount},
          hidden_subscriber_count = ${fresh.hiddenSubscriberCount},
          view_count = ${fresh.viewCount},
          video_count = ${fresh.videoCount},
          status = ${nextStatus},
          last_error = null,
          last_synced_at = now(),
          updated_at = now()
      where user_id = ${userId}`;
    return { ok: true, cached: false, connection: await getMemberYoutubeConnection(userId) };
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return { ok: false, error: "Google OAuth is not configured on the server." };
  }

  let rawRefresh: string;
  try {
    rawRefresh = decrypt(row.encrypted_refresh_token);
  } catch {
    await sql`
      update youtube_connections
      set status = 'needs_reconnect',
          encrypted_refresh_token = null,
          last_error = 'Stored authorization could not be read. Reconnect your channel.',
          updated_at = now()
      where user_id = ${userId}`;
    return { ok: false, error: "Authorization needs to be reconnected." };
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: rawRefresh,
        grant_type: "refresh_token",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const tj = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error?: string };

    if (!tokenRes.ok || !tj.access_token) {
      if (tj.error === "invalid_grant" || tokenRes.status === 400 || tokenRes.status === 401) {
        await sql`
          update youtube_connections
          set status = 'revoked',
              encrypted_refresh_token = null,
              last_error = 'YouTube authorization expired or was revoked in Google Account settings.',
              updated_at = now()
          where user_id = ${userId}`;
        return { ok: false, error: "YouTube authorization was revoked or expired. Click Reconnect." };
      }
      return { ok: false, error: "Temporary Google OAuth error while refreshing. Try again shortly." };
    }

    const chRes = await fetch(
      `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&id=${encodeURIComponent(row.channel_id)}`,
      {
        headers: { authorization: `Bearer ${tj.access_token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      },
    );
    const chJson = (await chRes.json().catch(() => ({}))) as { items?: GoogleChannelItem[] };
    if (chRes.status === 401 || chRes.status === 403) {
      await sql`
        update youtube_connections
        set status = 'needs_reconnect',
            last_error = 'YouTube API permission is missing or expired. Reconnect your channel.',
            updated_at = now()
        where user_id = ${userId}`;
      return { ok: false, error: "YouTube permission missing or expired. Click Reconnect." };
    }
    if (!chRes.ok) {
      return { ok: false, error: "Temporary YouTube Data API issue. Cached stats were kept." };
    }

    const updatedItem = chJson.items?.[0] ? normalizeGoogleChannelItem(chJson.items[0]) : null;
    if (!updatedItem) {
      await sql`
        update youtube_connections
        set status = 'missing_channel',
            encrypted_refresh_token = null,
            last_error = 'Connected channel was not returned by YouTube.',
            updated_at = now()
        where user_id = ${userId}`;
      return { ok: false, error: "Channel no longer accessible on YouTube. Reconnect or disconnect." };
    }

    await sql`
      update youtube_connections
      set channel_title = ${updatedItem.channelTitle},
          channel_handle = ${updatedItem.channelHandle},
          channel_url = ${updatedItem.channelUrl},
          avatar_url = ${updatedItem.avatarUrl},
          subscriber_count = ${updatedItem.subscriberCount},
          hidden_subscriber_count = ${updatedItem.hiddenSubscriberCount},
          view_count = ${updatedItem.viewCount},
          video_count = ${updatedItem.videoCount},
          status = 'connected',
          last_error = null,
          last_synced_at = now(),
          updated_at = now()
      where user_id = ${userId}`;

    await audit(userId, "youtube.member_refresh", updatedItem.channelId);
    return { ok: true, cached: false, connection: await getMemberYoutubeConnection(userId) };
  } catch {
    return { ok: false, error: "Temporary network error while contacting YouTube. Cached stats were kept." };
  }
}

export async function setMemberYoutubeVisibility(userId: string, publicVisible: boolean) {
  await sql`
    update youtube_connections
    set public_visible = ${publicVisible}, updated_at = now()
    where user_id = ${userId}`;
  await audit(userId, "youtube.member_visibility", null, { publicVisible });
}

export async function disconnectMemberYoutube(userId: string): Promise<string | null> {
  const deleted = await sql<{ channel_id: string; encrypted_refresh_token: string | null }[]>`
    delete from youtube_connections where user_id = ${userId} returning channel_id, encrypted_refresh_token`;
  await sql`delete from youtube_pending_selections where user_id = ${userId}`;

  const row = deleted[0];
  if (row?.encrypted_refresh_token) {
    try {
      await revokeGoogleTokenBestEffort(decrypt(row.encrypted_refresh_token));
    } catch {
      /* ignore */
    }
  }
  if (row) {
    await audit(userId, "youtube.member_disconnect", row.channel_id);
  }
  return row?.channel_id ?? null;
}
