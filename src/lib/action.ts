import "server-only";
import { revalidatePath } from "next/cache";
import { getSession, can, type SessionUser } from "@/lib/auth/session";

/** Shape every dashboard server action returns (consumed by <ActionForm>). */
export type R = { ok?: boolean; error?: string; message?: string; data?: any } | null;

export function ok(message = "Saved.", data?: unknown): R {
  revalidatePath("/", "layout");
  return { ok: true, message, data };
}
export function fail(error: string): R {
  return { error };
}

/**
 * Resolves the acting user for a server action. Requires a fully authenticated session
 * (2FA passed, no pending forced password change, 2FA set up if the role demands it)
 * and at least one of the given permissions.
 */
export async function actor(perm?: string | string[]): Promise<SessionUser | null> {
  const s = await getSession();
  if (!s) return null;
  const u = s.user;
  if (u.status !== "active" || u.must_change_password || (u.requires2fa && !u.totp_enabled)) return null;
  if (!perm) return u;
  const perms = Array.isArray(perm) ? perm : [perm];
  return perms.some((p) => can(u, p)) ? u : null;
}

export const DENIED: R = { error: "You don't have permission to do that." };

/** Highest role rank the user holds (owner = 100). */
export function rankOf(u: SessionUser) {
  return u.rank ?? 0;
}
