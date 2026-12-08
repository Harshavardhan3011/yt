"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, ok, type R } from "@/lib/action";
import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/audit";
import { verifyFirebaseGoogleToken } from "@/lib/firebase/verify";
import { invalidate } from "@/lib/cache";
import {
  cancelPendingYoutubeSelection,
  channelsForGoogleAccessToken,
  confirmPendingYoutubeSelection,
  createPendingYoutubeSelection,
  disconnectMemberYoutube,
  linkManualYoutubeChannel,
  refreshMemberYoutubeConnection,
  saveMemberYoutubeConnection,
  setMemberYoutubeVisibility,
  YT_MEMBER_SCOPE,
  type YoutubeTokenCheckError,
} from "@/lib/youtube-member";

const TOKEN_ERRORS: Record<YoutubeTokenCheckError, string> = {
  token_invalid: "Google authorization expired before it could be checked. Tap Connect again.",
  wrong_client: "That Google authorization wasn't issued for this website. Tap Connect again.",
  scope_missing: "Allow \"View your YouTube account\" on the Google screen so we can confirm you own the channel.",
  account_mismatch: "The Google sign-in and YouTube permission came from different accounts. Tap Connect again and pick one account.",
  api_disabled: "YouTube verification is waiting on a Google Cloud setting on our side (admins have been notified). Use the channel link option below for now.",
  temporary: "Couldn't reach YouTube right now. Please try again in a moment.",
};

function ytBackPath(next: unknown): string {
  const raw = typeof next === "string" ? next : "";
  if (raw.startsWith("/dashboard/profile")) return "/dashboard/profile";
  if (raw.startsWith("/account/connect")) return "/account/connect";
  return "/dashboard/security";
}

/**
 * Verifies channel ownership with a short-lived Google OAuth access token obtained through Firebase
 * (GoogleAuthProvider + youtube.readonly) and links the channel to the CURRENT website account.
 * Website login session and Google login identity are untouched; the token is not stored.
 */
export async function verifyYoutubeWithGoogleAction(input: {
  idToken: string;
  accessToken: string;
  next?: string;
}): Promise<{ ok: true; redirectTo: string } | { ok: false; error: string; relogin?: boolean }> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Your website session ended. Log in again, then connect YouTube.", relogin: true };
  const accessToken = typeof input?.accessToken === "string" ? input.accessToken.trim() : "";
  const idToken = typeof input?.idToken === "string" ? input.idToken.trim() : "";
  if (accessToken.length < 20 || accessToken.length > 4096 || /\s/.test(accessToken) || idToken.length < 20 || idToken.length > 8192) {
    return { ok: false, error: TOKEN_ERRORS.token_invalid };
  }
  if (!rateLimit(`ytverify:${s.user.id}`, 10, 15 * 60_000)) {
    return { ok: false, error: "Too many attempts. Wait a few minutes and try again." };
  }
  const back = ytBackPath(input?.next);

  // Firebase ID token: signature, project audience/issuer, expiry and Google provider are checked.
  // It only identifies the Google account here — it never signs anyone in or changes the website session.
  let googleSub: string;
  try {
    googleSub = (await verifyFirebaseGoogleToken(idToken)).googleId;
  } catch {
    return { ok: false, error: TOKEN_ERRORS.token_invalid };
  }

  const r = await channelsForGoogleAccessToken(accessToken, { expectedGoogleSub: googleSub });
  if (!r.ok) return { ok: false, error: TOKEN_ERRORS[r.error] };
  if (!r.channels.length) {
    return { ok: false, error: "That Google account has no YouTube channel. Pick the account that owns your channel." };
  }

  if (r.channels.length > 1) {
    const sel = await createPendingYoutubeSelection({
      userId: s.user.id,
      sessionId: s.id,
      refreshToken: null,
      scopes: [YT_MEMBER_SCOPE],
      channels: r.channels,
      nextPath: back,
    });
    return { ok: true, redirectTo: `${back}?yt_select=${encodeURIComponent(sel)}` };
  }

  const saved = await saveMemberYoutubeConnection({
    userId: s.user.id,
    channel: r.channels[0],
    refreshToken: null,
    scopes: [YT_MEMBER_SCOPE],
  });
  if (!saved.ok) return { ok: false, error: "That YouTube channel is already linked to another PAVANI GAMING account." };
  revalidateYoutubeViews(s.user.username, s.user.id);
  return { ok: true, redirectTo: `${back}?yt=connected` };
}

/** Unverified fallback: link a channel by its public URL. Shown as "Unverified" and never used as proof of ownership. */
export async function linkManualYoutubeAction(_: R, form: FormData): Promise<R> {
  const s = await getSession();
  if (!s) return fail("Please log in again.");
  if (!rateLimit(`ytmanual:${s.user.id}`, 10, 15 * 60_000)) return fail("Too many attempts. Wait a few minutes and try again.");
  const res = await linkManualYoutubeChannel(s.user.id, String(form.get("channel_url") ?? ""));
  if (!res.ok) return fail(res.error);
  revalidateYoutubeViews(s.user.username, s.user.id);
  return ok(`Linked ${res.channel.channelTitle} as unverified. Connect with Google any time to verify it.`);
}

function revalidateYoutubeViews(username?: string | null, userId?: string) {
  invalidate("data:");
  revalidatePath("/dashboard/security");
  revalidatePath("/dashboard/profile");
  revalidatePath("/dashboard/guild");
  revalidatePath("/dashboard/manage/members");
  revalidatePath("/guild");
  if (username) revalidatePath(`/guild/players/${username}`);
  if (userId) revalidatePath(`/guild/players/${userId}`);
}

export async function refreshMemberYoutubeAction(_: R): Promise<R> {
  const s = await getSession();
  if (!s) return fail("Please log in again.");
  const r = await refreshMemberYoutubeConnection(s.user.id);
  revalidateYoutubeViews(s.user.username, s.user.id);
  if (!r.ok) return fail(r.error || "Could not refresh YouTube channel.");
  if (r.cached) return ok("Channel statistics are already up to date (cached for 2 minutes).");
  return ok("YouTube channel statistics refreshed.");
}

export async function setMemberYoutubeVisibilityAction(_: R, form: FormData): Promise<R> {
  const s = await getSession();
  if (!s) return fail("Please log in again.");
  const publicVisible = form.get("public_visible") === "on" || form.get("public_visible") === "true";
  await setMemberYoutubeVisibility(s.user.id, publicVisible);
  revalidateYoutubeViews(s.user.username, s.user.id);
  return ok(publicVisible ? "Your YouTube channel is now shown on your public guild profile." : "YouTube channel hidden from your public profile.");
}

export async function disconnectMemberYoutubeAction(_: R): Promise<R> {
  const s = await getSession();
  if (!s) return fail("Please log in again.");
  const removed = await disconnectMemberYoutube(s.user.id);
  revalidateYoutubeViews(s.user.username, s.user.id);
  if (!removed) return fail("No connected YouTube channel found.");
  return ok("YouTube channel disconnected and credentials removed.");
}

export async function confirmYoutubeChannelSelectionAction(_: R, form: FormData): Promise<R> {
  const s = await getSession();
  if (!s) return fail("Please log in again.");
  const rawToken = String(form.get("selection_token") ?? "");
  const channelId = String(form.get("channel_id") ?? "");
  if (!rawToken || !channelId) return fail("Choose a channel first.");

  const res = await confirmPendingYoutubeSelection({
    rawToken,
    userId: s.user.id,
    sessionId: s.id,
    channelId,
  });
  if (!res.ok) return fail(res.error);

  revalidateYoutubeViews(s.user.username, s.user.id);
  const back = res.nextPath.startsWith("/") && !res.nextPath.startsWith("//") ? res.nextPath : "/dashboard/security";
  redirect(`${back}?yt=connected`);
}

export async function cancelYoutubeChannelSelectionAction(rawToken: string) {
  const s = await getSession();
  if (!s) redirect("/login");
  await cancelPendingYoutubeSelection(rawToken, s.user.id);
  redirect("/dashboard/security?yt_error=cancelled");
}
