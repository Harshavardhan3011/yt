import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { fetchProfile, isProvider, type OAuthMode, type OAuthProfile, type Provider } from "@/lib/auth/oauth";
import { decrypt, safeEqual, sha256 } from "@/lib/auth/crypto";
import { clearCookieVariants, OAUTH_COOKIE } from "@/lib/auth/cookie";
import { can, clientMeta, createSession, inspectSession, loadUser } from "@/lib/auth/session";
import { exchangeOwnerCode, saveOwnerToken } from "@/lib/ytowner";
import { exchangeAnalyticsCode, saveAnalyticsToken } from "@/lib/ytanalytics-oauth";
import { audit } from "@/lib/audit";
import { staffAccountForDiscord } from "@/lib/auth/access";
import { defaultDashboardPath, resolvePostLoginRedirect } from "@/lib/auth/roles";
import { missingLinks } from "@/lib/dash-nav";
import { syncDiscordMemberRoles } from "@/lib/discord-sync";
import {
  createPendingYoutubeSelection,
  exchangeMemberYoutubeCode,
  revokeGoogleTokenBestEffort,
  saveMemberYoutubeConnection,
} from "@/lib/youtube-member";

export const dynamic = "force-dynamic";

type UserRow = { id: string; status: string; totp_enabled: boolean; must_change_password: boolean };

type OAuthStateRow = {
  id: string;
  provider: Provider;
  mode: OAuthMode;
  user_id: string | null;
  session_id: string | null;
  redirect_uri: string;
  next_path: string;
  result_redirect: string | null;
  used_at: Date | null;
  expires_at: Date;
};

type CookieState = {
  state: string;
  provider: string;
  mode: OAuthMode;
  userId?: string | null;
  next: string;
  redirect?: string;
};

function col(p: Provider) {
  return p === "google" ? sql`google_id` : sql`discord_id`;
}

async function linkFields(p: Provider, prof: OAuthProfile, userId: string) {
  if (p === "google") {
    await sql`
      update users
      set google_id = ${prof.id},
          google_linked_at = coalesce(google_linked_at, now()),
          onboarding_progress = onboarding_progress || jsonb_build_object('google', true, 'google_linked_at', now()),
          updated_at = now()
      where id = ${userId}`;
  } else {
    const patch = {
      discord: true,
      discord_id: prof.id,
      discord_username: prof.username ?? prof.name,
      discord_linked_at: new Date().toISOString(),
      last_step: "discord",
    };
    await sql`
      update users
      set discord_id = ${prof.id},
          discord_username = ${prof.username ?? prof.name},
          discord_linked_at = coalesce(discord_linked_at, now()),
          onboarding_progress = onboarding_progress || ${sql.json(patch)},
          updated_at = now()
      where id = ${userId}`;
  }
}

async function markStateUsed(stateHash: string | null, resultRedirect: string, errorCode?: string | null) {
  if (!stateHash) return;
  await sql`
    update oauth_states
    set used_at = coalesce(used_at, now()),
        result_redirect = coalesce(result_redirect, ${resultRedirect}),
        error_code = coalesce(error_code, ${errorCode ?? null})
    where id = ${stateHash}`.catch(() => {});
}

export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (!isProvider(provider)) return new Response("Unknown provider", { status: 404 });

  const url = new URL(req.url);
  const jar = await cookies();
  const meta = await clientMeta();
  const rawCookie = jar.get(OAUTH_COOKIE)?.value;
  clearCookieVariants(jar, OAUTH_COOKIE, meta.host, meta.proto);

  const returned = url.searchParams.get("state") ?? "";
  const returnedHash = returned ? sha256(returned) : null;
  const code = url.searchParams.get("code");
  const providerError = url.searchParams.get("error");

  let cookieState: CookieState | null = null;
  if (rawCookie) {
    try {
      cookieState = JSON.parse(decrypt(rawCookie)) as CookieState;
    } catch {
      cookieState = null;
    }
  }

  let dbState: OAuthStateRow | null = null;
  if (returnedHash) {
    try {
      dbState = (
        await sql<OAuthStateRow[]>`
          select id, provider, mode, user_id, session_id, redirect_uri, next_path, result_redirect, used_at, expires_at
          from oauth_states
          where id = ${returnedHash}
          limit 1`
      )[0] ?? null;
    } catch (err) {
      console.error("[oauth] state lookup failed:", (err as Error).message);
      const cur = await inspectSession();
      if (cur.state !== "unauthenticated" && cur.state !== "expired" && cur.state !== "revoked") {
        redirect("/dashboard/security?error=network");
      }
      redirect("/login?error=network");
    }
  }

  const curInspection = await inspectSession();
  const curSession =
    curInspection.state === "authenticated" ||
    curInspection.state === "mfa_required" ||
    curInspection.state === "password_change_required" ||
    curInspection.state === "setup_2fa_required"
      ? curInspection.session
      : null;

  // Idempotent Browser Back / mobile webview replay handling:
  // If this OAuth callback was already consumed and the user STILL has a matching authenticated website session,
  // never kick them to /login?error=oauth_state — take them cleanly back to where the completed flow landed.
  if (dbState?.used_at) {
    if (
      (dbState.mode === "link" || dbState.mode === "ytmember") &&
      curSession &&
      (!dbState.user_id || dbState.user_id === curSession.user.id)
    ) {
      redirect(dbState.result_redirect || (dbState.next_path.startsWith("/account/connect") ? "/account/connect" : "/dashboard/security"));
    }
    if (dbState.mode !== "link" && dbState.mode !== "ytmember" && curSession) {
      redirect(dbState.result_redirect || defaultDashboardPath(curSession.user.roles));
    }
    redirect("/login?error=oauth_state");
  }

  // Validate fresh state:
  if (!returned || !dbState || dbState.provider !== provider || new Date(dbState.expires_at).getTime() <= Date.now()) {
    if (curSession) {
      const safeFallback = cookieState?.next?.startsWith("/account/connect") ? "/account/connect" : "/dashboard/security";
      redirect(`${safeFallback}?error=oauth_state`);
    }
    redirect("/login?error=oauth_state");
  }

  const cookieMatches =
    !!cookieState &&
    cookieState.provider === provider &&
    !!cookieState.state &&
    safeEqual(cookieState.state, returned);

  const sessionBoundMatch =
    dbState.mode !== "login" &&
    !!curSession &&
    !!dbState.user_id &&
    curSession.user.id === dbState.user_id &&
    (!dbState.session_id || curSession.id === dbState.session_id);

  if (!cookieMatches && !sessionBoundMatch) {
    if (curSession) redirect("/dashboard/security?error=oauth_state");
    redirect("/login?error=oauth_state");
  }

  const mode = dbState.mode;
  const stNext = dbState.next_path || "";
  const stRedirect = dbState.redirect_uri;

  // ── connect PAVANI's Creator YouTube Analytics & Monetary Analytics ──
  if (mode === "ytanalytics") {
    const back = stNext.startsWith("/dashboard/") ? stNext : "/dashboard/admin/revenue";
    const sep = back.includes("?") ? "&" : "?";
    const allowed =
      curInspection.state === "authenticated" &&
      (can(curInspection.session.user, "revenue.manage") ||
        can(curInspection.session.user, "revenue.view") ||
        can(curInspection.session.user, "youtube.analytics"));
    if (!allowed) redirect("/login");
    if (!code || provider !== "google") {
      await markStateUsed(dbState.id, `${back}${sep}oauth=cancelled`, "cancelled");
      redirect(`${back}${sep}oauth=cancelled`);
    }
    let result: Awaited<ReturnType<typeof exchangeAnalyticsCode>>;
    try {
      result = await exchangeAnalyticsCode(code, stRedirect);
    } catch (e) {
      console.error("[ytanalytics]", (e as Error).message);
      await markStateUsed(dbState.id, `${back}${sep}oauth=failed`, "failed");
      redirect(`${back}${sep}oauth=failed`);
    }
    const botId = process.env.YOUTUBE_CHAT_BOT_CHANNEL_ID || "";
    const expected = process.env.YOUTUBE_CHANNEL_ID || process.env.YOUTUBE_CHAT_CHANNEL_ID || "";
    if (botId && result.channel.id === botId) {
      await markStateUsed(dbState.id, `${back}${sep}oauth=bot_channel`, "bot_channel");
      redirect(`${back}${sep}oauth=bot_channel`);
    }
    if (expected && result.channel.id !== expected) {
      await markStateUsed(dbState.id, `${back}${sep}oauth=wrong_channel`, "wrong_channel");
      redirect(`${back}${sep}oauth=wrong_channel`);
    }
    await saveAnalyticsToken(result.refreshToken, result.channel, result.scopes, curInspection.session.user.id);
    await audit(curInspection.session.user.id, "youtube.analytics_oauth_connect", result.channel.id, {
      title: result.channel.title,
      monetary: result.scopes.includes("https://www.googleapis.com/auth/yt-analytics-monetary.readonly"),
    });
    const finalDest = `${back}${sep}oauth=connected`;
    await markStateUsed(dbState.id, finalDest);
    redirect(finalDest);
  }

  // ── connect PAVANI's YouTube channel for the chat bot ──
  if (mode === "ytowner") {
    const back = "/dashboard/admin/ytbot/settings";
    if (curInspection.state !== "authenticated" || !can(curInspection.session.user, "ytbot.security")) {
      redirect("/login");
    }
    if (!code || provider !== "google") {
      await markStateUsed(dbState.id, `${back}?owner=cancelled`, "cancelled");
      redirect(`${back}?owner=cancelled`);
    }
    let result: Awaited<ReturnType<typeof exchangeOwnerCode>>;
    try {
      result = await exchangeOwnerCode(code, stRedirect);
    } catch (e) {
      console.error("[ytowner]", (e as Error).message);
      await markStateUsed(dbState.id, `${back}?owner=failed`, "failed");
      redirect(`${back}?owner=failed`);
    }
    const expected = process.env.YOUTUBE_CHANNEL_ID || process.env.YOUTUBE_CHAT_CHANNEL_ID || "";
    if (expected && result.channel.id !== expected) {
      await markStateUsed(dbState.id, `${back}?owner=wrong_channel`, "wrong_channel");
      redirect(`${back}?owner=wrong_channel`);
    }
    await saveOwnerToken(result.refreshToken, result.channel, curInspection.session.user.id);
    await audit(curInspection.session.user.id, "ytbot.owner_connect", result.channel.id, { title: result.channel.title });
    const finalDest = `${back}?owner=connected`;
    await markStateUsed(dbState.id, finalDest);
    redirect(finalDest);
  }

  // ── connect individual member's personal YouTube channel (read-only youtube.readonly, preserves website session) ──
  if (mode === "ytmember") {
    const back =
      stNext.startsWith("/dashboard/profile")
        ? "/dashboard/profile"
        : stNext.startsWith("/account/connect")
          ? "/account/connect"
          : "/dashboard/security";
    if (curInspection.state === "network_error") redirect(`${back}?yt_error=network`);
    if (!curSession || (curSession.user.totp_enabled && !curSession.mfaPassed)) {
      redirect(`/login?next=${encodeURIComponent(back)}`);
    }
    if (dbState.user_id && dbState.user_id !== curSession.user.id) {
      await markStateUsed(dbState.id, `${back}?yt_error=oauth_state`, "user_mismatch");
      redirect(`${back}?yt_error=oauth_state`);
    }
    if (!code || provider !== "google" || providerError) {
      const errCode = providerError === "access_denied" ? "cancelled" : "oauth";
      await markStateUsed(dbState.id, `${back}?yt_error=${errCode}`, errCode);
      redirect(`${back}?yt_error=${errCode}`);
    }

    let exchanged: Awaited<ReturnType<typeof exchangeMemberYoutubeCode>>;
    try {
      exchanged = await exchangeMemberYoutubeCode(code, stRedirect);
    } catch (e) {
      const msg = (e as Error).message || "oauth";
      const errCode = msg.includes("scope_missing") ? "scope_denied" : "oauth";
      console.error("[ytmember]", msg);
      await markStateUsed(dbState.id, `${back}?yt_error=${errCode}`, errCode);
      redirect(`${back}?yt_error=${errCode}`);
    }

    if (!exchanged.channels.length) {
      await revokeGoogleTokenBestEffort(exchanged.refreshToken || exchanged.accessToken);
      await markStateUsed(dbState.id, `${back}?yt_error=no_channel`, "no_channel");
      redirect(`${back}?yt_error=no_channel`);
    }

    if (exchanged.channels.length === 1) {
      const saved = await saveMemberYoutubeConnection({
        userId: curSession.user.id,
        channel: exchanged.channels[0],
        refreshToken: exchanged.refreshToken,
        scopes: exchanged.scopes,
      });
      if (!saved.ok) {
        await revokeGoogleTokenBestEffort(exchanged.refreshToken || exchanged.accessToken);
        await markStateUsed(dbState.id, `${back}?yt_error=channel_taken`, "channel_taken");
        redirect(`${back}?yt_error=channel_taken`);
      }
      const finalDest = `${back}?yt=connected`;
      await markStateUsed(dbState.id, finalDest);
      revalidatePath("/dashboard/security");
      revalidatePath("/dashboard/profile");
      revalidatePath("/dashboard/manage/members");
      redirect(finalDest);
    }

    const selToken = await createPendingYoutubeSelection({
      userId: curSession.user.id,
      sessionId: curSession.id,
      refreshToken: exchanged.refreshToken,
      scopes: exchanged.scopes,
      channels: exchanged.channels,
      nextPath: back,
    });
    const finalDest = `${back}?yt_select=${encodeURIComponent(selToken)}`;
    await markStateUsed(dbState.id, finalDest);
    redirect(finalDest);
  }

  const linkBack = stNext.startsWith("/account/connect") ? "/account/connect" : "/dashboard/security";

  // Verify link session BEFORE calling external token exchange when mode === "link".
  if (mode === "link") {
    if (curInspection.state === "network_error") redirect(`${linkBack}?error=network`);
    if (!curSession || (curSession.user.totp_enabled && !curSession.mfaPassed)) {
      redirect(`/login?next=${encodeURIComponent(linkBack)}`);
    }
    if (dbState.user_id && dbState.user_id !== curSession.user.id) {
      await markStateUsed(dbState.id, `${linkBack}?error=oauth_state`, "user_mismatch");
      redirect(`${linkBack}?error=oauth_state`);
    }
  }

  if (!code || providerError) {
    const errParam = providerError === "access_denied" ? "cancelled" : "oauth";
    const dest = mode === "link" ? `${linkBack}?error=${errParam}` : `/login?error=${errParam}`;
    await markStateUsed(dbState.id, dest, errParam);
    redirect(dest);
  }

  let prof: OAuthProfile;
  try {
    prof = await fetchProfile(provider, code, stRedirect);
  } catch (e) {
    console.error("[oauth]", provider, (e as Error).message);
    const dest = mode === "link" ? `${linkBack}?error=oauth` : "/login?error=oauth";
    await markStateUsed(dbState.id, dest, "oauth");
    redirect(dest);
  }

  // ── link to the currently authenticated internal user ID (completely separate from website login) ──
  if (mode === "link" && curSession) {
    const targetUserId = dbState.user_id ?? curSession.user.id;
    const other = (
      await sql<{ id: string }[]>`
        select id from users where ${col(provider)} = ${prof.id} and id <> ${targetUserId} limit 1`
    )[0];
    if (other) {
      const dest = `${linkBack}?error=linked_elsewhere`;
      await markStateUsed(dbState.id, dest, "linked_elsewhere");
      redirect(dest);
    }

    await linkFields(provider, prof, targetUserId);
    await audit(targetUserId, `auth.link_${provider}`, prof.id);

    // Only fill email if account currently has no email (never overwrites existing login identity).
    if (!curSession.user.email && prof.email && prof.emailVerified) {
      const taken = await sql`select 1 from users where email = ${prof.email} and id <> ${targetUserId}`;
      if (!taken.length) {
        await sql`
          update users
          set email = ${prof.email},
              email_verified_at = now(),
              onboarding_progress = onboarding_progress || jsonb_build_object('email_from_provider', ${provider}, 'email_verified_at', now()),
              updated_at = now()
          where id = ${targetUserId} and email is null`;
        await audit(targetUserId, "auth.email_from_provider", null, { provider });
      }
    }

    if (provider === "discord") {
      await syncDiscordMemberRoles(prof.id, curSession.user.roles, curSession.user.status === "active").catch(() => {});
    }

    let finalDest = stNext.startsWith("/") && !stNext.startsWith("//") ? stNext : `/dashboard/security?linked=${provider}`;
    if (linkBack === "/account/connect") {
      const refreshed = await loadUser(targetUserId);
      const stillMissing = refreshed ? missingLinks(refreshed) : null;
      if (!stillMissing && refreshed) {
        await sql`
          update users
          set onboarding_progress = onboarding_progress || jsonb_build_object('completed_at', now()),
              updated_at = now()
          where id = ${targetUserId}`;
        finalDest = defaultDashboardPath(refreshed.roles);
      } else {
        finalDest = `/account/connect?linked=${provider}`;
      }
    }

    await markStateUsed(dbState.id, finalDest);
    revalidatePath("/dashboard", "layout");
    revalidatePath("/dashboard/security");
    revalidatePath("/account/connect");
    redirect(finalDest);
  }

  // ── sign in / sign up ──
  let u: UserRow | null | undefined = provider === "discord" ? await staffAccountForDiscord(prof.id, prof) : null;
  u ??= (
    await sql<UserRow[]>`select id, status, totp_enabled, must_change_password from users where ${col(provider)} = ${prof.id}`
  )[0];

  if (!u && prof.email && prof.emailVerified) {
    u = (
      await sql<UserRow[]>`select id, status, totp_enabled, must_change_password from users where email = ${prof.email}`
    )[0];
    if (u) {
      await linkFields(provider, prof, u.id);
      await sql`update users set email_verified_at = coalesce(email_verified_at, now()) where id = ${u.id}`;
      await audit(u.id, `auth.link_${provider}`, null, { via: "email_match" });
    }
  }

  if (!u) {
    if (!prof.email || !prof.emailVerified) {
      await markStateUsed(dbState.id, "/login?error=no_email", "no_email");
      redirect("/login?error=no_email");
    }
    const [row] = await sql<UserRow[]>`
      insert into users (
        email, display_name, avatar_url, email_verified_at,
        google_id, google_linked_at, discord_id, discord_username, discord_linked_at
      )
      values (
        ${prof.email}, ${prof.name.slice(0, 40)}, ${prof.avatar}, now(),
        ${provider === "google" ? prof.id : null}, ${provider === "google" ? new Date() : null},
        ${provider === "discord" ? prof.id : null}, ${provider === "discord" ? (prof.username ?? prof.name) : null},
        ${provider === "discord" ? new Date() : null}
      )
      returning id, status, totp_enabled, must_change_password`;
    u = row;
    await sql`insert into user_roles (user_id, role_key) values (${u.id}, 'fan') on conflict do nothing`;
    await audit(u.id, "auth.register", null, { provider });
  }

  if (u.status !== "active") {
    await markStateUsed(dbState.id, "/login?error=suspended", "suspended");
    redirect("/login?error=suspended");
  }

  await createSession(u.id, !u.totp_enabled, { authMethod: provider });
  await audit(u.id, "auth.login", null, { provider });

  const roles = (
    await sql<{ role_key: string }[]>`select role_key from user_roles where user_id = ${u.id}`
  ).map((r) => r.role_key);

  if (provider === "discord") {
    await syncDiscordMemberRoles(prof.id, roles, true).catch(() => {});
  }

  const next = resolvePostLoginRedirect(stNext || "/dashboard", roles);
  const finalRedirect = u.totp_enabled
    ? `/login/2fa?next=${encodeURIComponent(next)}`
    : u.must_change_password
      ? "/account/change-password"
      : next;

  await markStateUsed(dbState.id, finalRedirect);
  redirect(finalRedirect);
}
