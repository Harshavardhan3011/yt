import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getSession } from "@/lib/auth/session";

// "Notify me" for a specific stream or a coming-soon module.
const TOPIC = /^(tournaments|scrims|giveaways|stream:[\w-]{11})$/;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { topic?: string; endpoint?: string } | null;
  if (!body?.topic || !TOPIC.test(body.topic)) return NextResponse.json({ ok: false }, { status: 400 });
  const s = await getSession();
  if (s) await sql`insert into notify_me (topic, user_id) values (${body.topic}, ${s.user.id}) on conflict do nothing`;
  if (body.endpoint) await sql`insert into notify_me (topic, push_endpoint) values (${body.topic}, ${body.endpoint}) on conflict do nothing`;
  return NextResponse.json({ ok: true });
}
