import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authorizeUrl, isProvider, oauthOrigin, providerConfigured, redirectUri } from "@/lib/auth/oauth";
import { encrypt, token } from "@/lib/auth/crypto";
import { isFirebaseServerConfigured } from "@/lib/firebase/verify";
import { can, getSession } from "@/lib/auth/session";
import { YT_OWNER_SCOPE } from "@/lib/ytowner";

export const dynamic = "force-dynamic";

/** Starts Discord (or fallback Google) sign-in. `?mode=link` links the provider to the signed-in account instead. */
export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const url = new URL(req.url);
  const next = url.searchParams.get("next") || "";
  const rawMode = url.searchParams.get("mode");
  const mode = rawMode === "link" ? "link" : rawMode === "ytowner" ? "ytowner" : "login";
  if (!isProvider(provider)) return new Response("Unknown provider", { status: 404 });
  if (mode === "ytowner") {
    // Owner/Super Admin connects PAVANI's YouTube channel (read-only) so the chat bot can find unlisted & scheduled streams.
    if (provider !== "google" || !providerConfigured("google")) redirect("/dashboard/admin/ytbot/settings?owner=unavailable");
    const s = await getSession();
    if (!s || !can(s.user, "ytbot.security")) redirect("/login?next=/dashboard/admin/ytbot/settings");
    const { origin, canonical } = oauthOrigin(req);
    if (!canonical) redirect(`${origin}${url.pathname}${url.search}`);
    const state = token(24);
    const redirectTo = redirectUri("google", origin);
    const jar = await cookies();
    jar.set("pg_oauth", encrypt(JSON.stringify({ state, provider, mode, redirect: redirectTo, next: "" })), {
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https://"),
      maxAge: 900,
      path: "/",
    });
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: redirectTo,
      response_type: "code",
      scope: YT_OWNER_SCOPE,
      access_type: "offline",
      prompt: "consent select_account",
      state,
    }).toString();
    redirect(u.toString());
  }
  if (provider === "google" && isFirebaseServerConfigured()) {
    if (mode === "link") redirect("/dashboard/security");
    const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "";
    redirect(safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login");
  }
  if (!providerConfigured(provider)) redirect(`/login?error=oauth`);
  // Begin on the host the provider will return to, otherwise the state cookie is missing at the callback ("sign-in expired").
  const { origin, canonical } = oauthOrigin(req);
  if (!canonical) redirect(`${origin}${url.pathname}${url.search}`);
  const state = token(24);
  const redirectTo = redirectUri(provider, origin);
  const jar = await cookies();
  jar.set("pg_oauth", encrypt(JSON.stringify({ state, provider, mode, redirect: redirectTo, next: next.startsWith("/") && !next.startsWith("//") ? next : "" })), {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    maxAge: 900,
    path: "/",
  });
  redirect(authorizeUrl(provider, state, redirectTo));
}
