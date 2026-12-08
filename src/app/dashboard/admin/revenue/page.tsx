import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock, DollarSign, Download, ExternalLink, Info, RefreshCw, ShieldAlert } from "lucide-react";
import { can, requirePerm } from "@/lib/auth/session";
import { CONTENT_TYPE_LABELS, latestReportingDate } from "@/lib/analytics";
import { getRevenueDashboard, type CurrencyCode, type RevenueAvailabilityState } from "@/lib/revenue";
import { addRevenueEntry, deleteRevenueEntry, disconnectAnalyticsOAuth, refreshAnalyticsAction } from "@/app/actions/revenue";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { DashBreadcrumbs, DashHeader, EmptyNote, Panel, Stat, TableWrap } from "@/components/dash/ui";
import { AreaChart, BarList } from "@/components/dash/charts";
import { DateTimeInput } from "@/components/date-time-input";
import { cn, compact, fmtDate, fmtDateTime, istDay, num, ytThumb } from "@/lib/utils";

export const dynamic = "force-dynamic";

const RANGES = [
  { key: "7", label: "7 days" },
  { key: "28", label: "28 days" },
  { key: "90", label: "90 days" },
  { key: "month", label: "This month" },
  { key: "year", label: "1 year" },
  { key: "custom", label: "Custom" },
];

const shift = (day: string, n: number) =>
  new Date(new Date(day + "T00:00:00Z").getTime() + n * 86400_000).toISOString().slice(0, 10);

function fmtMoney(value: number | null, currency: CurrencyCode, state: RevenueAvailabilityState) {
  if (value === null) {
    if (state === "missing_permissions") return "Missing permission";
    if (state === "delayed") return "Delayed";
    if (state === "api_error") return "API error";
    return "Unavailable";
  }
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);
}

function deltaLabel(cur: number | null, prev: number | null, currency?: CurrencyCode) {
  if (cur === null || prev === null) return undefined;
  const diff = cur - prev;
  const pct = prev > 0 ? ((diff / prev) * 100).toFixed(1) : null;
  const sign = diff >= 0 ? "+" : "";
  const formatted = currency
    ? `${sign}${new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(diff)}`
    : `${sign}${compact(diff)}`;
  return pct ? `${formatted} (${sign}${pct}%) vs prev period` : `${formatted} vs prev period`;
}

const STATE_BADGE: Record<RevenueAvailabilityState, { label: string; cls: string }> = {
  estimated: { label: "Estimated Revenue (Analytics API)", cls: "chip-ok" },
  confirmed_zero: { label: "Confirmed Zero Revenue", cls: "chip" },
  unavailable: { label: "Unavailable", cls: "chip-warn" },
  missing_permissions: { label: "Missing Permissions", cls: "chip-bad" },
  delayed: { label: "Delayed Reporting", cls: "chip-warn" },
  api_error: { label: "API Error", cls: "chip-bad" },
};

const OAUTH_MESSAGES: Record<string, { tone: "ok" | "bad"; text: string }> = {
  connected: { tone: "ok", text: "Creator YouTube Analytics & Monetization OAuth authorized cleanly." },
  cancelled: { tone: "bad", text: "Google authorization was cancelled before completion." },
  failed: { tone: "bad", text: "Token exchange failed. Ensure offline consent was approved and try again." },
  wrong_channel: { tone: "bad", text: "Connected Google account does not match PAVANI GAMING's creator channel ID." },
  bot_channel: {
    tone: "bad",
    text: "Rejected: You selected the PG MANAGER moderator bot channel. Sign in with the main PAVANI GAMING creator account.",
  },
  unavailable: { tone: "bad", text: "Google OAuth environment credentials are not configured." },
};

export default async function RevenuePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string; currency?: string; refresh?: string; oauth?: string }>;
}) {
  const sp = await searchParams;
  const session = await requirePerm(["revenue.view", "revenue.manage"], "/dashboard/admin/revenue");
  const canManage = can(session.user, "revenue.manage");

  const currency: CurrencyCode = sp.currency === "USD" ? "USD" : "INR";
  const range = RANGES.find((r) => r.key === sp.range)?.key ?? "28";
  const today = istDay();
  const latest = (await latestReportingDate()) ?? shift(today, -2);

  let end = latest;
  let start = shift(end, -27);
  if (range === "7") start = shift(end, -6);
  else if (range === "28") start = shift(end, -27);
  else if (range === "90") start = shift(end, -89);
  else if (range === "month") start = `${end.slice(0, 7)}-01`;
  else if (range === "year") start = shift(end, -364);
  else if (range === "custom" && sp.from && sp.to) {
    start = sp.from;
    end = sp.to;
  }

  const bundle = await getRevenueDashboard({ start, end, currency, forceRefresh: sp.refresh === "1" });
  const badge = STATE_BADGE[bundle.state];
  const oauthNote = sp.oauth ? OAUTH_MESSAGES[sp.oauth] : null;
  const s = bundle.summary;
  const prev = bundle.previousSummary;

  const qs = (override: Record<string, string>) =>
    "?" +
    new URLSearchParams({
      range,
      currency,
      ...(range === "custom" ? { from: start, to: end } : {}),
      ...override,
    }).toString();

  return (
    <div className="space-y-6">
      <DashBreadcrumbs
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "YouTube Studio", href: "/dashboard/admin/analytics" },
          { label: "Revenue & Monetization" },
        ]}
      />
      <DashHeader
        eyebrow="Private creator financials (Owner & Creator/Admin only)"
        title="Revenue & Monetization"
        desc="Official PAVANI GAMING YouTube Analytics monetary reporting. Private — never exposed to public pages, fans, guildmates, Discord or PG MANAGER chat."
      >
        <ActionButton action={refreshAnalyticsAction} className="btn btn-ghost btn-sm">
          <RefreshCw className="size-3.5" /> Refresh Data
        </ActionButton>
        <a
          href={`/api/admin/revenue/export?scope=daily&currency=${currency}&from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`}
          className="btn btn-ghost btn-sm"
        >
          <Download className="size-3.5" /> Daily CSV
        </a>
        <a
          href={`/api/admin/revenue/export?scope=videos&currency=${currency}&from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`}
          className="btn btn-ghost btn-sm"
        >
          <Download className="size-3.5" /> Video CSV
        </a>
      </DashHeader>

      {oauthNote ? (
        <div
          className={cn(
            "rounded-2xl border px-4 py-3 text-sm",
            oauthNote.tone === "ok" ? "border-ok/40 bg-ok/10 text-ok" : "border-bad/40 bg-bad/10 text-bad",
          )}
        >
          {oauthNote.text}
        </div>
      ) : null}

      {/* OAuth & Data Availability Diagnostics */}
      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("chip", badge.cls)}>{badge.label}</span>
              {bundle.connection.hasMonetaryScope ? (
                <span className="chip chip-ok inline-flex items-center gap-1">
                  <CheckCircle2 className="size-3" /> Monetary scope granted
                </span>
              ) : (
                <span className="chip chip-bad inline-flex items-center gap-1">
                  <ShieldAlert className="size-3" /> Missing yt-analytics-monetary.readonly
                </span>
              )}
              <span className="chip font-mono">
                {bundle.connection.source === "db_analytics"
                  ? "Creator Analytics OAuth"
                  : bundle.connection.source === "env_refresh_token"
                    ? "Env Creator Token"
                    : bundle.connection.source === "env_access_token"
                      ? "Active Access Token (No Auto-Refresh)"
                      : "Not connected"}
              </span>
            </div>
            <div className="text-xs text-muted">
              Channel:{" "}
              <b className="text-text">{bundle.connection.channelTitle ?? "PAVANI GAMING (pending verification)"}</b>{" "}
              {bundle.connection.channelId ? `(${bundle.connection.channelId})` : ""} · Reporting available up to{" "}
              <b className="text-text">{bundle.latestReportingDate ? fmtDate(bundle.latestReportingDate) : "Unavailable"}</b> · Last synced{" "}
              <b className="text-text">{fmtDateTime(bundle.syncedAt)}</b>
            </div>
            {bundle.connection.warning ? (
              <p className="flex items-start gap-2 pt-1 text-xs text-warn">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{bundle.connection.warning}</span>
              </p>
            ) : null}
            {bundle.stateReason ? (
              <p className="flex items-start gap-2 pt-1 text-xs text-warn">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{bundle.stateReason}</span>
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(!bundle.connection.tokenValid || !bundle.connection.hasMonetaryScope) ? (
              <a
                href="/api/auth/google?mode=ytanalytics&next=/dashboard/admin/revenue"
                className="btn btn-fire btn-sm"
              >
                Reconnect Creator Account (Grant Monetary Scope)
              </a>
            ) : canManage ? (
              <div className="flex flex-wrap gap-2">
                <a
                  href="/api/auth/google?mode=ytanalytics&next=/dashboard/admin/revenue"
                  className="btn btn-ghost btn-sm"
                >
                  Re-authorize Creator OAuth
                </a>
                {bundle.connection.source === "db_analytics" ? (
                  <ActionButton action={disconnectAnalyticsOAuth} className="btn btn-ghost btn-sm text-bad" confirm="Disconnect saved Creator Analytics OAuth token?">
                    Disconnect Token
                  </ActionButton>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-void/40 px-3 py-2 text-xs text-muted">
          PG MANAGER live chat moderator token (<span className="font-mono">UCOptsZlSwSFM77FKJUgbMgA</span>) stays isolated from the Creator Analytics & Revenue token.
        </div>
      </div>

      {/* Filters & Currency Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        {RANGES.filter((r) => r.key !== "custom").map((r) => (
          <Link key={r.key} href={qs({ range: r.key })} className={range === r.key ? "chip chip-fire" : "chip"}>
            {r.label}
          </Link>
        ))}

        <div className="flex items-center gap-1 rounded-full border border-line bg-panel p-1">
          {(["INR", "USD"] as const).map((c) => (
            <Link
              key={c}
              href={qs({ currency: c })}
              className={cn("rounded-full px-3 py-1 text-xs font-semibold", currency === c ? "bg-text text-void" : "text-muted hover:text-text")}
            >
              {c === "INR" ? "INR (₹)" : "USD ($)"}
            </Link>
          ))}
        </div>

        <form className="ml-auto flex flex-wrap items-center gap-2">
          <input type="hidden" name="range" value="custom" />
          <input type="hidden" name="currency" value={currency} />
          <DateTimeInput mode="date" name="from" defaultValue={start} max={end} size="sm" required className="w-40" />
          <span className="text-muted">to</span>
          <DateTimeInput mode="date" name="to" defaultValue={end} max={today} size="sm" required className="w-40" />
          <button className="btn btn-ghost btn-sm">Apply</button>
        </form>
      </div>

      {/* Primary Monetization Metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label={`Total Estimated Revenue (${currency})`}
          value={fmtMoney(s.estimatedRevenue, currency, bundle.state)}
          sub={deltaLabel(s.estimatedRevenue, prev?.estimatedRevenue ?? null, currency) ?? `${fmtDate(start)} – ${fmtDate(end)}`}
          tone={s.estimatedRevenue !== null && s.estimatedRevenue > 0 ? "ok" : "fire"}
        />
        <Stat
          label="Estimated Ad Revenue"
          value={fmtMoney(s.estimatedAdRevenue, currency, bundle.state)}
          sub={deltaLabel(s.estimatedAdRevenue, prev?.estimatedAdRevenue ?? null, currency)}
        />
        <Stat
          label="YouTube Premium Revenue"
          value={fmtMoney(s.estimatedRedPartnerRevenue, currency, bundle.state)}
          sub={deltaLabel(s.estimatedRedPartnerRevenue, prev?.estimatedRedPartnerRevenue ?? null, currency)}
        />
        <Stat
          label="Calculated RPM"
          value={fmtMoney(s.rpm, currency, bundle.state)}
          sub={s.views !== null ? `Based on ${compact(s.views)} views` : "Compatible view count unavailable"}
        />
        <Stat label="Gross Advertising Revenue" value={fmtMoney(s.grossRevenue, currency, bundle.state)} />
        <Stat
          label="Ad Impressions"
          value={s.adImpressions !== null ? compact(s.adImpressions) : fmtMoney(null, currency, bundle.state)}
          sub={deltaLabel(s.adImpressions, prev?.adImpressions ?? null)}
        />
        <Stat
          label="Monetized Playbacks"
          value={s.monetizedPlaybacks !== null ? compact(s.monetizedPlaybacks) : fmtMoney(null, currency, bundle.state)}
        />
        <Stat
          label="CPM / Playback CPM"
          value={s.cpm !== null ? fmtMoney(s.cpm, currency, bundle.state) : fmtMoney(null, currency, bundle.state)}
          sub={s.playbackBasedCpm !== null ? `Playback CPM: ${fmtMoney(s.playbackBasedCpm, currency, bundle.state)}` : undefined}
        />
      </div>

      {/* AdSense Finalized Payment Notice */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line-2 bg-panel-2/40 px-4 py-3 text-xs text-muted">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 size-4 shrink-0 text-ember-2" />
          <div>
            <b className="text-text">Finalized AdSense Payouts:</b> YouTube Analytics API reports estimated earnings only. Actual finalized balances, tax withholdings, invalid traffic adjustments, payment holds and payout transfers are authoritative only in <b className="text-text">Google AdSense</b>.
          </div>
        </div>
        <a
          href="https://www.google.com/adsense"
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-ghost btn-sm shrink-0"
        >
          Open Google AdSense <ExternalLink className="size-3.5" />
        </a>
      </div>

      {/* Revenue Charts & Comparison */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title={`Daily Estimated Revenue (${currency})`} className="lg:col-span-2">
          {bundle.daily.length ? (
            <AreaChart
              label={`Estimated Revenue (${currency})`}
              unit={` ${currency}`}
              data={bundle.daily.map((d) => ({ day: d.day, value: d.estimatedRevenue ?? 0 }))}
            />
          ) : (
            <EmptyNote>
              {bundle.state === "missing_permissions"
                ? "Authorize creator monetary scope to render revenue charts."
                : "No daily revenue rows available for this date range."}
            </EmptyNote>
          )}
        </Panel>

        <Panel title="Revenue by content format" desc={`${fmtDate(start)} – ${fmtDate(end)}`}>
          {bundle.byContentType.length ? (
            <BarList
              unit={` ${currency}`}
              items={bundle.byContentType.map((c) => ({
                label: CONTENT_TYPE_LABELS[c.creatorContentType] ?? c.creatorContentType,
                value: Number((c.estimatedRevenue ?? 0).toFixed(2)),
                sub: `${compact(c.views ?? 0)} views · RPM ${c.rpm !== null ? c.rpm.toFixed(2) : "—"}`,
              }))}
            />
          ) : (
            <EmptyNote>No content-type monetary split available for this range.</EmptyNote>
          )}
        </Panel>
      </div>

      {/* Period Comparison & Monthly/Yearly Breakdown */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Previous-period comparison" desc={`${fmtDate(start)}–${fmtDate(end)} vs ${fmtDate(bundle.prevStart)}–${fmtDate(bundle.prevEnd)}`}>
          {prev ? (
            <TableWrap>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Current</th>
                    <th>Previous</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Estimated Revenue</td>
                    <td className="font-mono font-bold">{fmtMoney(s.estimatedRevenue, currency, bundle.state)}</td>
                    <td className="font-mono text-muted">{fmtMoney(prev.estimatedRevenue, currency, bundle.state)}</td>
                  </tr>
                  <tr>
                    <td>Ad Revenue</td>
                    <td className="font-mono">{fmtMoney(s.estimatedAdRevenue, currency, bundle.state)}</td>
                    <td className="font-mono text-muted">{fmtMoney(prev.estimatedAdRevenue, currency, bundle.state)}</td>
                  </tr>
                  <tr>
                    <td>YouTube Premium</td>
                    <td className="font-mono">{fmtMoney(s.estimatedRedPartnerRevenue, currency, bundle.state)}</td>
                    <td className="font-mono text-muted">{fmtMoney(prev.estimatedRedPartnerRevenue, currency, bundle.state)}</td>
                  </tr>
                  <tr>
                    <td>RPM ({currency})</td>
                    <td className="font-mono">{fmtMoney(s.rpm, currency, bundle.state)}</td>
                    <td className="font-mono text-muted">{fmtMoney(prev.rpm, currency, bundle.state)}</td>
                  </tr>
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <EmptyNote>Comparison period unavailable.</EmptyNote>
          )}
        </Panel>

        <Panel title="Yearly & Monthly Performance" desc={`Official YouTube Analytics monetary history (${currency}).`}>
          {bundle.yearlyHistory.length ? (
            <div className="space-y-4">
              <TableWrap>
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Year</th>
                      <th>Estimated</th>
                      <th>Ad Rev</th>
                      <th>Views</th>
                      <th>RPM</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bundle.yearlyHistory.map((y) => (
                      <tr key={y.period}>
                        <td className="font-semibold">{y.period}</td>
                        <td className="font-mono">{fmtMoney(y.estimatedRevenue, currency, bundle.state)}</td>
                        <td className="font-mono text-xs">{fmtMoney(y.estimatedAdRevenue, currency, bundle.state)}</td>
                        <td className="font-mono text-xs">{compact(y.views)}</td>
                        <td className="font-mono text-xs">{fmtMoney(y.rpm, currency, bundle.state)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>

              <details className="rounded-xl border border-line p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-muted">Monthly revenue history ({bundle.monthlyHistory.length} months)</summary>
                <div className="mt-3 max-h-60 overflow-auto">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Estimated</th>
                        <th>Ad Rev</th>
                        <th>Premium</th>
                        <th>RPM</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...bundle.monthlyHistory].reverse().map((m) => (
                        <tr key={m.period}>
                          <td>{m.period.slice(0, 7)}</td>
                          <td className="font-mono">{fmtMoney(m.estimatedRevenue, currency, bundle.state)}</td>
                          <td className="font-mono">{fmtMoney(m.estimatedAdRevenue, currency, bundle.state)}</td>
                          <td className="font-mono">{fmtMoney(m.estimatedRedPartnerRevenue, currency, bundle.state)}</td>
                          <td className="font-mono">{fmtMoney(m.rpm, currency, bundle.state)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          ) : (
            <EmptyNote>Monthly/yearly revenue history requires creator monetary authorization.</EmptyNote>
          )}
        </Panel>
      </div>

      {/* Highest Earning Videos */}
      <Panel title="Highest earning videos & individual breakdown" desc={`Top 25 earning uploads (${fmtDate(start)} – ${fmtDate(end)}).`}>
        {bundle.byVideo.length ? (
          <TableWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Video</th>
                  <th>Est. Revenue</th>
                  <th>Ad Revenue</th>
                  <th>Gross Revenue</th>
                  <th>Impressions</th>
                  <th>CPM</th>
                  <th>Views</th>
                  <th>RPM</th>
                </tr>
              </thead>
              <tbody>
                {bundle.byVideo.map((v) => (
                  <tr key={v.videoId}>
                    <td>
                      <Link href={`/dashboard/admin/analytics?tab=overview&video=${v.videoId}`} className="flex items-center gap-2.5 hover:text-ember-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={ytThumb(v.thumbnail ?? `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`, "sm")} alt="" className="h-9 w-14 rounded object-cover" />
                        <span className="line-clamp-2 max-w-64 font-medium">{v.title}</span>
                      </Link>
                    </td>
                    <td className="font-mono font-semibold text-ok">{fmtMoney(v.estimatedRevenue, currency, bundle.state)}</td>
                    <td className="font-mono text-xs">{fmtMoney(v.estimatedAdRevenue, currency, bundle.state)}</td>
                    <td className="font-mono text-xs">{fmtMoney(v.grossRevenue, currency, bundle.state)}</td>
                    <td className="font-mono text-xs">{v.adImpressions !== null ? compact(v.adImpressions) : "—"}</td>
                    <td className="font-mono text-xs">{fmtMoney(v.cpm, currency, bundle.state)}</td>
                    <td className="font-mono text-xs">{compact(v.views)}</td>
                    <td className="font-mono text-xs">{fmtMoney(v.rpm, currency, bundle.state)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <EmptyNote>No per-video monetary rows returned for this window.</EmptyNote>
        )}
      </Panel>

      {/* Daily Revenue Table */}
      {bundle.daily.length ? (
        <Panel title="Daily revenue breakdown">
          <details>
            <summary className="cursor-pointer text-sm text-muted">Show all {bundle.daily.length} day rows</summary>
            <TableWrap>
              <table className="tbl mt-3">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Est. Revenue</th>
                    <th>Ad Revenue</th>
                    <th>Premium</th>
                    <th>Gross</th>
                    <th>Impressions</th>
                    <th>CPM</th>
                    <th>Views</th>
                    <th>RPM</th>
                  </tr>
                </thead>
                <tbody>
                  {[...bundle.daily].reverse().map((d) => (
                    <tr key={d.day}>
                      <td>{fmtDate(d.day)}</td>
                      <td className="font-mono font-semibold">{fmtMoney(d.estimatedRevenue, currency, bundle.state)}</td>
                      <td className="font-mono text-xs">{fmtMoney(d.estimatedAdRevenue, currency, bundle.state)}</td>
                      <td className="font-mono text-xs">{fmtMoney(d.estimatedRedPartnerRevenue, currency, bundle.state)}</td>
                      <td className="font-mono text-xs">{fmtMoney(d.grossRevenue, currency, bundle.state)}</td>
                      <td className="font-mono text-xs">{d.adImpressions !== null ? num(d.adImpressions) : "—"}</td>
                      <td className="font-mono text-xs">{fmtMoney(d.cpm, currency, bundle.state)}</td>
                      <td className="font-mono text-xs">{num(d.views)}</td>
                      <td className="font-mono text-xs">{fmtMoney(d.rpm, currency, bundle.state)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </details>
        </Panel>
      ) : null}

      {/* Fan Funding & Creator Direct Support Ledger (Clearly Distinguished from YouTube Net Revenue) */}
      <Panel
        title="Live Stream Fan Funding & Direct Ledger (Gross Transaction Values)"
        desc="Super Chats, Super Stickers, Channel Memberships & manual creator entries. Note: Stream chat amounts reflect gross viewer payments, NOT final creator net revenue after YouTube share/taxes."
      >
        {bundle.fanFundingLedger.totalsByCurrency.length ? (
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {bundle.fanFundingLedger.totalsByCurrency.map((t, i) => (
              <div key={i} className="rounded-xl border border-line bg-void/40 p-3">
                <div className="text-xs uppercase tracking-wider text-muted">{t.source} ({t.currency})</div>
                <div className="mt-1 font-display text-xl font-bold">
                  {t.currency} {t.totalUnits.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                </div>
                <div className="text-xs text-dim">{t.count} gross transaction(s)</div>
              </div>
            ))}
          </div>
        ) : null}

        {canManage ? (
          <div className="mb-6 rounded-xl border border-line bg-void/30 p-4">
            <div className="mb-3 text-sm font-semibold">Record verified offline/direct creator revenue entry</div>
            <ActionForm action={addRevenueEntry} submit="Add Entry" resetOnSuccess>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Field label="Source">
                  <select name="source" className="select">
                    <option value="superchat">Super Chat (Gross)</option>
                    <option value="supersticker">Super Sticker (Gross)</option>
                    <option value="membership">Channel Membership</option>
                    <option value="sponsorship">Sponsorship</option>
                    <option value="brand_deal">Brand Deal</option>
                    <option value="upi">UPI Direct Support</option>
                    <option value="tournament">Tournament</option>
                    <option value="other">Other</option>
                  </select>
                </Field>
                <Field label="Amount">
                  <input name="amount" type="number" step="0.01" min="0.01" required className="input" />
                </Field>
                <Field label="Currency">
                  <select name="currency" defaultValue={currency} className="select">
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </Field>
                <Field label="Payer / Brand">
                  <input name="payer" className="input" placeholder="Optional" />
                </Field>
                <Field label="Note">
                  <input name="note" className="input" placeholder="Reference note" />
                </Field>
              </div>
            </ActionForm>
          </div>
        ) : null}

        {bundle.fanFundingLedger.recent.length ? (
          <TableWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Gross Amount</th>
                  <th>Payer</th>
                  <th>Note</th>
                  <th>When</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bundle.fanFundingLedger.recent.map((e) => (
                  <tr key={e.id}>
                    <td><span className="chip">{e.source}</span></td>
                    <td className="font-mono font-semibold">
                      {e.display || `${e.currency} ${(Number(e.amount_micros) / 1_000_000).toFixed(2)}`}
                    </td>
                    <td className="text-xs">{e.payer ?? "—"}</td>
                    <td className="text-xs text-muted">{e.note ?? "—"}</td>
                    <td className="text-xs text-dim">{fmtDateTime(e.occurred_at)}</td>
                    <td className="text-right">
                      {canManage ? (
                        <ActionButton action={deleteRevenueEntry} fields={{ id: e.id }} className="text-xs text-bad" confirm="Delete this revenue ledger entry?">
                          Delete
                        </ActionButton>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <EmptyNote>No Super Chat, Super Sticker or manual fan-funding ledger entries in this period.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
