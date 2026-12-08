import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { applyNoStoreHeaders, LOGGED_OUT_COOKIE } from "@/lib/auth/cookie";
import { refreshSessionCookie } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * Server-validated session inspection + sliding cookie renewal endpoint.
 * Distinguishes loading/authenticated/mfa/password_change/setup_2fa/expired/revoked/network_error/unauthenticated
 * without exposing raw session tokens or sensitive credentials.
 */
export async function GET() {
  const jar = await cookies();
  const loggedOutRecently = jar.get(LOGGED_OUT_COOKIE)?.value === "1";

  try {
    const res = await refreshSessionCookie();
    if (res.state === "network_error") {
      return applyNoStoreHeaders(
        NextResponse.json(
          {
            state: "network_error",
            authenticated: false,
            loggedOutRecently,
            error: "Temporary network or database error.",
          },
          { status: 503 },
        ),
      );
    }

    if (res.state === "authenticated") {
      return applyNoStoreHeaders(
        NextResponse.json({
          state: "authenticated",
          authenticated: true,
          loggedOutRecently: false,
          sessionKind: res.sessionKind,
          expiresAt: res.expiresAt.toISOString(),
          user: {
            id: res.session.user.id,
            displayName: res.session.user.display_name,
            roles: res.session.user.roles,
            hasGoogle: !!res.session.user.google_id,
            hasDiscord: !!res.session.user.discord_id,
            emailVerified: !!res.session.user.email_verified_at,
          },
        }),
      );
    }

    if (
      res.state === "mfa_required" ||
      res.state === "password_change_required" ||
      res.state === "setup_2fa_required"
    ) {
      return applyNoStoreHeaders(
        NextResponse.json({
          state: res.state,
          authenticated: false,
          partial: true,
          loggedOutRecently: false,
        }),
      );
    }

    return applyNoStoreHeaders(
      NextResponse.json(
        {
          state: res.state,
          authenticated: false,
          loggedOutRecently,
          ...(res.state === "revoked" ? { reason: res.reason } : {}),
        },
        { status: res.state === "suspended" ? 403 : 200 },
      ),
    );
  } catch (err) {
    console.error("[api/auth/session]", (err as Error).message);
    return applyNoStoreHeaders(
      NextResponse.json(
        {
          state: "network_error",
          authenticated: false,
          loggedOutRecently,
          error: "Could not verify session right now.",
        },
        { status: 503 },
      ),
    );
  }
}
