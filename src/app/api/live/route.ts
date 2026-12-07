import { NextResponse } from "next/server";
import { getLiveState } from "@/lib/youtube";

export async function GET() {
  const s = await getLiveState();
  return NextResponse.json(
    { status: s.status, videoId: s.videoId, title: s.title, viewers: s.viewers, startedAt: s.startedAt, scheduledStart: s.scheduledStart },
    { headers: { "cache-control": "no-store" } },
  );
}
