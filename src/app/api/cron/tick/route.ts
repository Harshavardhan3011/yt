import { NextResponse } from "next/server";
import { tick } from "@/lib/jobs";

// For hosts without a long-running Node process: call every 15 s with
//   Authorization: Bearer <CRON_SECRET>
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ ok: false }, { status: 401 });
  await tick();
  return NextResponse.json({ ok: true, at: new Date().toISOString() });
}
