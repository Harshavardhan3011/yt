"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, ok, type R } from "@/lib/action";
import { getSession } from "@/lib/auth/session";
import { invalidate } from "@/lib/cache";
import {
  cancelPendingYoutubeSelection,
  confirmPendingYoutubeSelection,
  disconnectMemberYoutube,
  refreshMemberYoutubeConnection,
  setMemberYoutubeVisibility,
} from "@/lib/youtube-member";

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
