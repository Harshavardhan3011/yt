import { NextResponse } from "next/server";
import { can, getSession } from "@/lib/auth/session";
import { getRevenueDashboard, type CurrencyCode } from "@/lib/revenue";
import { latestReportingDate } from "@/lib/analytics";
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
  if (!s || !(can(s.user, "revenue.view") || can(s.user, "revenue.manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const u = new URL(req.url);
  const currency: CurrencyCode = u.searchParams.get("currency") === "USD" ? "USD" : "INR";
  const scope = u.searchParams.get("scope") === "videos" ? "videos" : "daily";
  const latest = (await latestReportingDate()) ?? shift(istDay(), -2);
  const end = u.searchParams.get("to") || latest;
  const start = u.searchParams.get("from") || shift(end, -27);

  const bundle = await getRevenueDashboard({ start, end, currency });
  await audit(s.user.id, "revenue.export_csv", scope, { start, end, currency, state: bundle.state });

  const lines: string[] = [];
  if (scope === "videos") {
    lines.push(
      ["Video ID", "Title", "Type", `Estimated Revenue (${currency})`, `Estimated Ad Revenue (${currency})`, `Gross Revenue (${currency})`, "Ad Impressions", `CPM (${currency})`, "Views", `RPM (${currency})`]
        .map(csvCell)
        .join(","),
    );
    for (const v of bundle.byVideo) {
      lines.push(
        [
          v.videoId,
          v.title,
          v.kind,
          v.estimatedRevenue,
          v.estimatedAdRevenue,
          v.grossRevenue,
          v.adImpressions,
          v.cpm,
          v.views,
          v.rpm !== null ? v.rpm.toFixed(2) : "",
        ]
          .map(csvCell)
          .join(","),
      );
    }
  } else {
    lines.push(
      [
        "Date",
        `Estimated Revenue (${currency})`,
        `Estimated Ad Revenue (${currency})`,
        `YouTube Premium Revenue (${currency})`,
        `Gross Ad Revenue (${currency})`,
        "Ad Impressions",
        "Monetized Playbacks",
        `CPM (${currency})`,
        `Playback CPM (${currency})`,
        "Views",
        `Calculated RPM (${currency})`,
        "Data State",
      ]
        .map(csvCell)
        .join(","),
    );
    for (const d of bundle.daily) {
      lines.push(
        [
          d.day,
          d.estimatedRevenue,
          d.estimatedAdRevenue,
          d.estimatedRedPartnerRevenue,
          d.grossRevenue,
          d.adImpressions,
          d.monetizedPlaybacks,
          d.cpm,
          d.playbackBasedCpm,
          d.views,
          d.rpm !== null ? d.rpm.toFixed(2) : "",
          bundle.state,
        ]
          .map(csvCell)
          .join(","),
      );
    }
  }

  return new Response(lines.join("\n") + "\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="pavani-revenue-${scope}-${start}-to-${end}-${currency}.csv"`,
      "cache-control": "no-store",
    },
  });
}
