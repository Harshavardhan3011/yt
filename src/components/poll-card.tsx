"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { Check, Vote } from "lucide-react";
import { votePoll } from "@/app/actions/community";
import type { PollView } from "@/lib/data";
import { cn } from "@/lib/utils";

export function PollCard({ poll, signedIn }: { poll: PollView; signedIn: boolean }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [voted, setVoted] = useState<string[]>(poll.myVotes);
  const [counts, setCounts] = useState(poll.counts);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const closed = poll.status !== "open" || (poll.ends_at ? new Date(poll.ends_at) < new Date() : false);
  const showResults = voted.length > 0 || closed;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  function toggle(id: string) {
    if (showResults) return;
    setPicked((p) => (poll.multi ? (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]) : [id]));
  }

  function submit() {
    start(async () => {
      const r = await votePoll(poll.id, picked);
      if (r.ok) {
        setVoted(picked);
        setCounts((c) => {
          const n = { ...c };
          for (const p of picked) n[p] = (n[p] ?? 0) + 1;
          return n;
        });
        setMsg(r.message ?? null);
      } else setMsg(r.error ?? "Couldn't vote.");
    });
  }

  return (
    <div className="hud relative overflow-hidden border border-line bg-panel p-6">


      <div className="flex items-center gap-2 text-xs text-muted">
        <Vote className="size-4 text-ember" />
        <span className="">{poll.visibility === "public" ? "Community poll" : poll.visibility === "guild" ? "Guild poll" : "Squad poll"}</span>
        {poll.multi ? <span className="chip">Multiple choice</span> : null}
        {poll.anonymous ? <span className="chip">Anonymous</span> : null}
      </div>
      <h3 className="mt-3 font-display text-xl font-bold">{poll.question}</h3>
      {poll.description ? <p className="mt-1 text-sm text-muted">{poll.description}</p> : null}
      <div className="mt-5 grid gap-2">
        {poll.options.map((o) => {
          const n = counts[o.id] ?? 0;
          const pct = total ? Math.round((n / total) * 100) : 0;
          const mine = voted.includes(o.id);
          const sel = picked.includes(o.id);
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => toggle(o.id)}
              disabled={showResults || !signedIn}
              className={cn(
                "relative min-h-12 overflow-hidden rounded-xl border px-4 py-3 text-left text-sm font-semibold transition",
                sel ? "border-ember bg-ember/10" : "border-line-2 hover:border-ember/50",
                showResults && "cursor-default",
              )}
            >
              {showResults ? (
                <span className="absolute inset-y-0 left-0 bg-gradient-to-r from-ember/30 to-magenta/20 transition-[width] duration-1000" style={{ width: `${pct}%` }} />
              ) : null}
              <span className="relative flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  {mine ? <Check className="size-4 text-ember" /> : null}
                  {o.label}
                </span>
                {showResults ? <span className="font-mono text-xs">{pct}%</span> : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <span>{total} vote{total === 1 ? "" : "s"}{closed ? " · Closed" : poll.ends_at ? ` · ends ${new Date(poll.ends_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST` : ""}</span>
        {!signedIn ? (
          <Link href="/login?next=/polls" className="btn btn-fire btn-sm">Login to vote</Link>
        ) : !showResults ? (
          <button onClick={submit} disabled={!picked.length || pending} className="btn btn-fire btn-sm">
            {pending ? "Voting…" : "Vote"}
          </button>
        ) : null}
      </div>
      {msg ? <p className="mt-2 text-xs text-ember-2">{msg}</p> : null}
    </div>
  );
}
