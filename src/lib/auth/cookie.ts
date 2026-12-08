import type { NextResponse } from "next/server";

export const SESSION_COOKIE = "pg_session";
export const DOMAIN_MARKER_COOKIE = "pg_ck_dom";
export const OAUTH_COOKIE = "pg_oauth";
export const LOGGED_OUT_COOKIE = "pg_logged_out";

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])$/i;
const PUBLIC_HOSTING_SUFFIXES = [
  "vercel.app",
  "netlify.app",
  "herokuapp.com",
  "github.io",
  "firebaseapp.com",
  "web.app",
  "appspot.com",
  "pages.dev",
  "workers.dev",
];

export function stripPort(host: string | null | undefined): string {
  if (!host) return "";
  const first = host.split(",")[0] ?? "";
  return first.trim().toLowerCase().replace(/^\[([^\]]+)\](:\d+)?$/, "[$1]").replace(/:\d+$/, "");
}

export function isLocalHost(host: string | null | undefined): boolean {
  const clean = stripPort(host);
  return !clean || LOCAL_HOST_RE.test(clean);
}

/** Canonical production origin from NEXT_PUBLIC_SITE_URL (never falls back to localhost when running on Vercel). */
export function canonicalSiteOrigin(fallbackOrigin?: string): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw) {
    try {
      const origin = new URL(raw).origin;
      if (!process.env.VERCEL || !isLocalHost(new URL(origin).host)) {
        return origin;
      }
    } catch {
      /* ignore invalid URL */
    }
  }
  if (fallbackOrigin) {
    try {
      const fb = new URL(fallbackOrigin);
      if (!isLocalHost(fb.host)) return fb.origin;
    } catch {
      /* ignore */
    }
  }
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) return `https://${stripPort(vercelProd)}`;
  return "http://localhost:3000";
}

/**
 * Shared parent domain (e.g. `.payxa.in`) so `pg.payxa.in` and `pavanigaming.payxa.in`
 * share one server-validated HttpOnly session cookie rather than splitting host-only cookies.
 * Returns `undefined` on localhost, raw IPs, or public hosting suffixes (`.vercel.app`, etc.).
 */
export function resolveCookieDomain(requestHost?: string | null): string | undefined {
  const cleanHost = stripPort(requestHost);
  if (isLocalHost(cleanHost)) return undefined;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleanHost)) return undefined;

  const explicit = process.env.AUTH_COOKIE_DOMAIN?.trim().toLowerCase();
  if (explicit) {
    const normalized = explicit.startsWith(".") ? explicit : `.${explicit}`;
    const base = normalized.slice(1);
    if (cleanHost === base || cleanHost.endsWith(normalized)) return normalized;
    return undefined;
  }

  let canonicalHost = "";
  try {
    canonicalHost = new URL(canonicalSiteOrigin()).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  if (!canonicalHost || isLocalHost(canonicalHost)) return undefined;

  const parts = canonicalHost.split(".").filter(Boolean);
  if (parts.length < 2) return undefined;
  const parent = parts.slice(-2).join(".");
  if (PUBLIC_HOSTING_SUFFIXES.includes(parent)) return undefined;

  if ((cleanHost === parent || cleanHost.endsWith(`.${parent}`)) && (canonicalHost === parent || canonicalHost.endsWith(`.${parent}`))) {
    return `.${parent}`;
  }
  return undefined;
}

export function shouldUseSecureCookie(requestHost?: string | null, proto?: string | null): boolean {
  if (isLocalHost(requestHost)) return proto?.toLowerCase() === "https";
  if (process.env.NODE_ENV === "production") return true;
  return proto?.toLowerCase() === "https";
}

export function sessionCookieOptions(opts: { host?: string | null; proto?: string | null; maxAgeSeconds: number }) {
  const domain = resolveCookieDomain(opts.host);
  return {
    httpOnly: true as const,
    secure: shouldUseSecureCookie(opts.host, opts.proto),
    sameSite: "lax" as const,
    path: "/",
    maxAge: opts.maxAgeSeconds,
    ...(domain ? { domain } : {}),
  };
}

/** Clears both host-only and shared-domain variants so old cookies can never linger on logout. */
export function clearCookieVariants(
  jar: { set: (name: string, value: string, options: Record<string, unknown>) => unknown },
  name: string,
  host?: string | null,
  proto?: string | null,
) {
  const secure = shouldUseSecureCookie(host, proto);
  const base = { httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: 0, expires: new Date(0) };
  jar.set(name, "", base);
  const domain = resolveCookieDomain(host);
  if (domain) jar.set(name, "", { ...base, domain });
}

export function applyNoStoreHeaders(res: NextResponse) {
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.headers.set("Pragma", "no-cache");
  res.headers.set("Vary", "Cookie");
  return res;
}
