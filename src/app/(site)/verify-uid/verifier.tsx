"use client";
import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Gamepad2,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import type { UidVerificationResult } from "@/lib/freefire";
import { cn, num } from "@/lib/utils";

const ROLE_LABEL: Record<string, string> = {
  leader: "Guild Leader",
  co_leader: "Co-Leader",
  manager: "Team Manager",
  member: "Guild Member",
};

type RegionOption = { code: string; label: string };

export function UidVerifier({
  regions,
  initialUid = "",
  initialRegion = "ind",
  initialResult = null,
  initialError = null,
  hasExternalKey,
  hasExternalEndpoint,
}: {
  regions: readonly RegionOption[];
  initialUid?: string;
  initialRegion?: string;
  initialResult?: UidVerificationResult | null;
  initialError?: string | null;
  hasExternalKey: boolean;
  hasExternalEndpoint: boolean;
}) {
  const [uid, setUid] = useState(initialUid);
  const [region, setRegion] = useState(initialRegion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [result, setResult] = useState<UidVerificationResult | null>(initialResult);
  const [copied, setCopied] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = uid.replace(/\s+/g, "").trim();
    if (!/^\d{6,13}$/.test(cleaned)) {
      setError("Enter a valid Free Fire UID (6 to 13 digits).");
      return;
    }

    setBusy(true);
    setError(null);
    setUid(cleaned);

    try {
      const res = await fetch("/api/uid/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ uid: cleaned, region }),
      });
      const data = (await res.json().catch(() => null)) as (UidVerificationResult & { ok?: boolean; error?: string }) | null;
      if (!res.ok || !data?.ok) {
        setError(data?.error || "Could not verify this UID. Please try again.");
        setBusy(false);
        return;
      }
      setResult(data);
      const nextUrl = `/verify-uid?uid=${encodeURIComponent(data.uid)}&region=${encodeURIComponent(data.region)}`;
      window.history.replaceState(null, "", nextUrl);
    } catch {
      setError("Network error while verifying UID. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyShareLink() {
    if (!result) return;
    const shareUrl = `${window.location.origin}/verify-uid?uid=${encodeURIComponent(result.uid)}&region=${encodeURIComponent(result.region)}`;
    await navigator.clipboard.writeText(shareUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const m = result?.guild.member ?? null;
  const ext = result?.external.player ?? null;

  return (
    <div className="space-y-8">
      <form onSubmit={onSubmit} className="hud border border-line bg-panel p-6 sm:p-8">
        <div className="grid gap-4 md:grid-cols-[1fr_220px_auto] md:items-end">
          <label className="field">
            <span className="label">Free Fire UID</span>
            <input
              name="uid"
              value={uid}
              onChange={(e) => setUid(e.target.value.replace(/[^\d\s]/g, ""))}
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. 1234567890"
              maxLength={16}
              className="input font-mono tracking-wider"
              required
            />
          </label>

          <label className="field">
            <span className="label">Server region</span>
            <select
              name="region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="select"
            >
              {regions.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>

          <button type="submit" disabled={busy} className="btn btn-fire w-full md:w-auto">
            <Search className="size-4" />
            {busy ? "Verifying…" : "Verify UID"}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>Enter a 6–13 digit Free Fire UID to check guild membership and live player stats.</span>
          <span className="flex items-center gap-2">
            <span className="chip chip-ok">Guild DB: Live</span>
            <span className={cn("chip", hasExternalKey && hasExternalEndpoint ? "chip-ok" : "chip-warn")}>
              {hasExternalKey && hasExternalEndpoint
                ? "Free Fire API: Connected"
                : hasExternalKey
                  ? "Free Fire API: Needs endpoint URL"
                  : "Free Fire API: Not configured"}
            </span>
          </span>
        </div>

        {error ? (
          <p className="mt-4 flex items-center gap-2 rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad" role="alert">
            <AlertCircle className="size-4 shrink-0" />
            {error}
          </p>
        ) : null}
      </form>

      {result ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-5 py-3.5 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-muted">Checked UID</span>
              <code className="rounded-lg bg-panel-2 px-2.5 py-1 font-mono font-semibold text-text">{result.uid}</code>
              <span className="chip">{result.region.toUpperCase()}</span>
            </div>
            <button type="button" onClick={copyShareLink} className="btn btn-ghost btn-sm">
              {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
              {copied ? "Link copied" : "Copy verify link"}
            </button>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* ── PAVANI Guild Roster Verification ── */}
            <section className={cn("hud border bg-panel p-6 sm:p-7", m ? "border-ok/40" : "border-line")}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="eyebrow">Guild roster check</div>
                  <h2 className="mt-1 font-display text-2xl font-bold">{result.guild.guildName}</h2>
                </div>
                {m ? (
                  <span className="chip chip-ok">
                    <ShieldCheck className="size-3.5" /> Verified Guild Member
                  </span>
                ) : result.guild.applicationPending ? (
                  <span className="chip chip-warn">
                    <Clock className="size-3.5" /> Application Pending
                  </span>
                ) : (
                  <span className="chip">
                    <ShieldAlert className="size-3.5" /> Not in Guild
                  </span>
                )}
              </div>

              {m ? (
                <div className="mt-6 space-y-5">
                  <div className="flex items-center gap-4">
                    <div className="size-16 shrink-0 overflow-hidden rounded-2xl border border-ember/40 bg-panel-2">
                      {m.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.avatarUrl} alt="" className="size-full object-cover" />
                      ) : (
                        <div className="grid size-full place-items-center font-display text-2xl font-bold text-ember">
                          {m.ign.slice(0, 1)}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-display text-2xl font-bold">{m.ign}</span>
                        {m.featured ? (
                          <span className="chip chip-fire">
                            <Sparkles className="size-3" /> Featured
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 text-sm text-muted">
                        {ROLE_LABEL[m.guildRole] ?? m.guildRole} · UID <span className="font-mono">{m.ffUid}</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-line bg-panel-2/60 p-3">
                      <div className="text-[11px] text-dim">Level</div>
                      <div className="mt-1 font-display text-xl font-bold tabular-nums">{m.level ?? "—"}</div>
                    </div>
                    <div className="rounded-xl border border-line bg-panel-2/60 p-3">
                      <div className="text-[11px] text-dim">Current rank</div>
                      <div className="mt-1 truncate text-sm font-semibold">{m.currentRank || "—"}</div>
                    </div>
                    <div className="rounded-xl border border-line bg-panel-2/60 p-3">
                      <div className="text-[11px] text-dim">Highest rank</div>
                      <div className="mt-1 truncate text-sm font-semibold">{m.highestRank || "—"}</div>
                    </div>
                  </div>

                  {m.gameRoles.length ? (
                    <div>
                      <div className="mb-2 text-xs font-semibold text-muted">In-game roles</div>
                      <div className="flex flex-wrap gap-1.5">
                        {m.gameRoles.map((r) => (
                          <span key={r} className="chip chip-fire">
                            {r}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {m.teams.length ? (
                    <div>
                      <div className="mb-2 text-xs font-semibold text-muted">Squads &amp; teams</div>
                      <div className="flex flex-wrap gap-2">
                        {m.teams.map((t) => (
                          <Link
                            key={t.id}
                            href={`/teams#${t.id}`}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-line-2 bg-panel-2/60 px-3 py-1.5 text-xs font-medium transition hover:border-ember"
                          >
                            <Users className="size-3.5 text-ember" />
                            <span>{t.name}</span>
                            <span className="text-dim">({t.roster})</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : result.guild.applicationPending ? (
                <div className="mt-6 space-y-4">
                  <p className="text-sm leading-relaxed text-muted">
                    This Free Fire UID already has an active guild application in review with {result.guild.guildName} leadership.
                  </p>
                  <Link href="/guild" className="btn btn-ghost btn-sm">
                    View guild overview <ArrowRight className="size-3.5" />
                  </Link>
                </div>
              ) : (
                <div className="mt-6 space-y-4">
                  <p className="text-sm leading-relaxed text-muted">
                    No active {result.guild.guildName} guild member matches UID <span className="font-mono text-text">{result.uid}</span>.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link href="/guild/apply" className="btn btn-fire btn-sm">
                      Apply to join guild <ArrowRight className="size-3.5" />
                    </Link>
                    <Link href="/guild" className="btn btn-ghost btn-sm">
                      Requirements
                    </Link>
                  </div>
                </div>
              )}
            </section>

            {/* ── External Free Fire API Lookup ── */}
            <section className={cn("hud border bg-panel p-6 sm:p-7", ext ? "border-ok/40" : "border-line")}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="eyebrow">External game check</div>
                  <h2 className="mt-1 font-display text-2xl font-bold">Free Fire Account</h2>
                </div>
                {ext ? (
                  <span className="chip chip-ok">
                    <Gamepad2 className="size-3.5" /> Verified Live
                  </span>
                ) : !result.external.configured ? (
                  <span className="chip chip-warn">Endpoint Required</span>
                ) : (
                  <span className="chip chip-bad">Not Found</span>
                )}
              </div>

              {ext ? (
                <div className="mt-6 space-y-5">
                  <div>
                    <div className="font-display text-2xl font-bold">{ext.nickname || "Unnamed Player"}</div>
                    <div className="mt-1 text-sm text-muted">
                      UID <span className="font-mono">{ext.uid}</span> · Region {ext.region || result.region.toUpperCase()}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-line bg-panel-2/60 p-3">
                      <div className="text-[11px] text-dim">Level</div>
                      <div className="mt-1 font-display text-xl font-bold tabular-nums">{ext.level ?? "—"}</div>
                    </div>
                    <div className="rounded-xl border border-line bg-panel-2/60 p-3">
                      <div className="text-[11px] text-dim">Likes</div>
                      <div className="mt-1 font-display text-xl font-bold tabular-nums">
                        {ext.likes !== null ? num(ext.likes) : "—"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-line bg-panel-2/60 p-3">
                      <div className="text-[11px] text-dim">Rank</div>
                      <div className="mt-1 truncate text-sm font-semibold">{ext.rank ?? "—"}</div>
                    </div>
                  </div>

                  {ext.guildName ? (
                    <div className="rounded-xl border border-line bg-panel-2/60 p-3.5 text-sm">
                      <span className="text-muted">In-game guild: </span>
                      <span className="font-semibold text-text">{ext.guildName}</span>
                      {ext.guildLevel !== null ? <span className="text-muted"> · Lv {ext.guildLevel}</span> : null}
                    </div>
                  ) : null}

                  {ext.bio ? (
                    <div className="rounded-xl border border-line bg-panel-2/60 p-3.5 text-xs leading-relaxed text-muted">
                      <div className="mb-1 font-semibold text-text">Signature</div>
                      {ext.bio}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="mt-6 space-y-3">
                  <p className="text-sm leading-relaxed text-muted">
                    {result.external.error || "Live Free Fire lookup did not return an account for this UID."}
                  </p>
                  {!result.external.configured ? (
                    <p className="rounded-xl border border-line bg-panel-2/60 px-3.5 py-3 text-xs leading-relaxed text-muted">
                      Your <code className="font-mono text-text">FREEFIRE_API_KEY</code> is loaded. Add{" "}
                      <code className="font-mono text-text">FREEFIRE_API_URL</code> in <code className="font-mono text-text">.env</code>{" "}
                      (e.g. <code className="font-mono text-text">https://your-api.example/player?uid=&#123;uid&#125;&amp;region=&#123;region&#125;</code>) to enable external Free Fire lookups.
                    </p>
                  ) : null}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}
