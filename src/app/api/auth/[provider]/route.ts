import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authorizeUrl, isProvider, providerConfigured } from "@/lib/auth/oauth";
import { encrypt, token } from "@/lib/auth/crypto";

export const dynamic = "force-dynamic";

/** Starts Google / Discord sign-in. `?mode=link` links the provider to the signed-in account instead. */
export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const url = new URL(req.url);
  const next = url.searchParams.get("next") || "";
  const mode = url.searchParams.get("mode") === "link" ? "link" : "login";
  if (!isProvider(provider)) return new Response("Unknown provider", { status: 404 });
  if (!providerConfigured(provider)) redirect(`/login?error=oauth`);
  const state = token(24);
  const jar = await cookies();
  jar.set("pg_oauth", encrypt(JSON.stringify({ state, provider, mode, next: next.startsWith("/") && !next.startsWith("//") ? next : "" })), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
    path: "/",
  });
  redirect(authorizeUrl(provider, state));
}
