import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Marks a notification read, then opens its link. */
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const s = await getSession();
  if (!s) redirect("/login?next=/dashboard/notifications");
  const n = /^\d+$/.test(id)
    ? (await sql<{ url: string | null }[]>`update notifications set read_at = coalesce(read_at, now()) where id = ${id} and user_id = ${s.user.id} returning url`)[0]
    : null;
  let url = n?.url ?? null;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  if (url && site && url.startsWith(site + "/")) url = url.slice(site.length);
  if (url && ((url.startsWith("/") && !url.startsWith("//")) || /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(url))) redirect(url);
  redirect("/dashboard/notifications");
}
