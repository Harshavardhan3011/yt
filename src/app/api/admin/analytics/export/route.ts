import { NextResponse } from "next/server";
import { can, getSession } from "@/lib/auth/session";
import { fetchOverviewAnalytics, latestReportingDate } from "@/lib/analytics";
import { audit } from "@/lib/audit";
import { istDay } from "@/lib/utils";

export const dynamic = "force-dynamic";

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const shift = (day: string, n: number) =>
  new Date(new Date(day + "T00:00:00Z").getTime() + n * 86400_000).toISOString().slice(0, 10);

export async function GET(req: Request) {
  const s = await getSession();
  if (!s || !can(s.user, "youtube.analytics")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const u = new URL(req.url);
  const latest = (await latestReportingDate()) ?? shift(istDay(), -2);
  const end = u.searchParams.get("to") || latest;
  const start = u.searchParams.get("from") || shift(end, -27);
  const video = u.searchParams.get("video") || undefined;

  const ov = await fetchOverviewAnalytics(start, end, video);
  await audit(s.user.id, "youtube.analytics_export_csv", video ?? "channel", { start, end });

  const lines: string[] = [
    ["Day", "Views", "Watch Time (Minutes)", "Subscribers Gained", "Subscribers Lost", "Net Subscribers", "Likes", "Comments", "Shares"]
      .map(csvCell)
      .join(","),
  ];
  for (const r of ov.daily.data ?? []) {
    const gained = Number(r.subscribersGained ?? 0);
    const lost = Number(r.subscribersLost ?? 0);
    lines.push(
      [r.day, r.views, r.estimatedMinutesWatched, gained, lost, gained - lost, r.likes, r.comments, r.shares]
        .map(csvCell)
        .join(","),
    );
  }

  return new Response(lines.join("\n") + "\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="pavani-youtube-analytics-${start}-to-${end}.csv"`,
      "cache-control": "no-store",
    },
  });
}
