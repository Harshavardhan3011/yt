import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/audit";

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local";
  if (!rateLimit(`push:${ip}`, 20, 60_000)) return NextResponse.json({ ok: false }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | null;
  if (!body?.endpoint || !body.keys?.p256dh || !body.keys?.auth || !/^https:\/\//.test(body.endpoint)) {
    return NextResponse.json({ ok: false, error: "Invalid subscription" }, { status: 400 });
  }
  const s = await getSession();
  await sql`
    insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
    values (${s?.user.id ?? null}, ${body.endpoint}, ${body.keys.p256dh}, ${body.keys.auth}, ${req.headers.get("user-agent")?.slice(0, 250) ?? null})
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth,
      user_id = coalesce(excluded.user_id, push_subscriptions.user_id), failures = 0`;
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (body?.endpoint) await sql`delete from push_subscriptions where endpoint = ${body.endpoint}`;
  return NextResponse.json({ ok: true });
}
