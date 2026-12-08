import { NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/audit";
import { clientMeta } from "@/lib/auth/session";
import { isValidUid, normalizeRegion, normalizeUid, verifyPlayerUid } from "@/lib/freefire";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  uid: z.string().min(1).max(32),
  region: z.string().max(12).optional(),
});

async function handleVerify(rawUid: string, rawRegion?: string | null) {
  const { ip } = await clientMeta();
  if (!rateLimit(`uid-verify:${ip}`, 40, 5 * 60_000)) {
    return NextResponse.json({ error: "Too many UID checks. Wait a few minutes and try again." }, { status: 429 });
  }

  const uid = normalizeUid(rawUid);
  if (!isValidUid(uid)) {
    return NextResponse.json({ error: "Free Fire UID must be 6 to 13 digits." }, { status: 400 });
  }

  const region = normalizeRegion(rawRegion);
  const result = await verifyPlayerUid(uid, region);
  return NextResponse.json({ ok: true, ...result }, { headers: { "cache-control": "no-store" } });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  return handleVerify(url.searchParams.get("uid") ?? "", url.searchParams.get("region"));
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid Free Fire UID (6–13 digits)." }, { status: 400 });
  }
  return handleVerify(parsed.data.uid, parsed.data.region);
}
