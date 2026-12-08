import { NextResponse, type NextRequest } from "next/server";
import {
  applyNoStoreHeaders,
  canonicalSiteOrigin,
  DOMAIN_MARKER_COOKIE,
  isLocalHost,
  OAUTH_COOKIE,
  resolveCookieDomain,
  SESSION_COOKIE,
  shouldUseSecureCookie,
  stripPort,
} from "@/lib/auth/cookie";

const NO_STORE_PREFIXES = ["/api/auth", "/login", "/account", "/verify", "/forgot", "/dashboard"];

function isAuthSensitivePath(pathname: string): boolean {
  return NO_STORE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const rawHost = request.headers.get("x-forwarded-host") || request.headers.get("host") || request.nextUrl.host;
  const hostHeader = (rawHost.split(",")[0] ?? "").trim();
  const host = stripPort(hostHeader);
  const rawProto = request.headers.get("x-forwarded-proto") || request.nextUrl.protocol.replace(":", "");
  const proto = (rawProto.split(",")[0] ?? "").trim() || "https";

  // Keep canonical production domain consistent across shared aliases (e.g. pg.payxa.in -> pavanigaming.payxa.in)
  // while migrating any legacy host-only cookies onto the shared parent cookie domain so members are never logged out.
  const canonicalOrigin = canonicalSiteOrigin(hostHeader ? `${proto}://${hostHeader}` : undefined);
  const canonicalUrl = new URL(canonicalOrigin);
  const canonicalHost = stripPort(canonicalUrl.host);
  const cookieDomain = resolveCookieDomain(host);

  const shouldCanonicalize =
    (request.method === "GET" || request.method === "HEAD") &&
    !isLocalHost(host) &&
    !isLocalHost(canonicalHost) &&
    host !== canonicalHost &&
    Boolean(cookieDomain) &&
    !pathname.startsWith("/api/bot") &&
    !pathname.startsWith("/api/cron") &&
    !pathname.startsWith("/api/health");

  if (shouldCanonicalize) {
    const dest = new URL(`${pathname}${search}`, canonicalOrigin);
    const res = NextResponse.redirect(dest, 307);
    applyNoStoreHeaders(res);

    const secure = shouldUseSecureCookie(hostHeader, proto);
    const rawSession = request.cookies.get(SESSION_COOKIE)?.value;
    const hasSharedMarker = request.cookies.get(DOMAIN_MARKER_COOKIE)?.value === "1";

    if (rawSession && cookieDomain && !hasSharedMarker) {
      res.cookies.set(SESSION_COOKIE, rawSession, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        domain: cookieDomain,
        maxAge: 30 * 86400,
      });
      res.cookies.set(DOMAIN_MARKER_COOKIE, "1", {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        domain: cookieDomain,
        maxAge: 30 * 86400,
      });
    }

    const rawOauth = request.cookies.get(OAUTH_COOKIE)?.value;
    if (rawOauth && cookieDomain) {
      res.cookies.set(OAUTH_COOKIE, rawOauth, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        domain: cookieDomain,
        maxAge: 900,
      });
    }

    return res;
  }

  const res = NextResponse.next();
  if (isAuthSensitivePath(pathname)) {
    applyNoStoreHeaders(res);
  }
  return res;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|sw\\.js|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff2?)$).*)",
  ],
};
