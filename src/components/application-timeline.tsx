import { fmtDateTime } from "@/lib/utils";

const STEPS = [
  { key: "submitted", label: "Application submitted" },
  { key: "pending", label: "Pending review" },
  { key: "trial", label: "Trial (if required)" },
  { key: "final", label: "Final decision" },
];

export function ApplicationTimeline({ status, note, created, updated }: { status: string; note: string | null; created: Date; updated: Date }) {
  const order: Record<string, number> = { submitted: 0, pending: 1, info_requested: 1, trial: 2, accepted: 3, rejected: 3 };
  const at = order[status] ?? 0;
  return (
    <div className="hud border border-line bg-panel p-6 sm:p-8">
      <ol className="grid gap-5">
        {STEPS.map((s, i) => {
          const done = i <= at;
          return (
            <li key={s.key} className="flex items-start gap-4">
              <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border-2 font-mono text-xs ${done ? "border-ember bg-ember text-void" : "border-line-2 text-dim"}`}>{i + 1}</span>
              <div>
                <div className={`font-semibold ${done ? "" : "text-dim"}`}>{s.label}</div>
                {i === 0 ? <div className="text-xs text-muted">{fmtDateTime(created)}</div> : null}
                {i === 3 && (status === "accepted" || status === "rejected") ? (
                  <div className={`mt-1 chip ${status === "accepted" ? "chip-ok" : "chip-bad"}`}>{status === "accepted" ? "Accepted — UID account created" : "Rejected — application closed"}</div>
                ) : null}
                {i === 1 && status === "info_requested" ? <div className="chip chip-warn mt-1">More details requested</div> : null}
              </div>
            </li>
          );
        })}
      </ol>
      {note ? <div className="mt-6 rounded-xl border border-line-2 bg-void/50 p-4 text-sm"><b>Note from the guild:</b> {note}</div> : null}
      <p className="mt-4 text-xs text-dim">Last update {fmtDateTime(updated)}</p>
      {status === "accepted" ? <p className="mt-3 text-sm text-muted">Your leader will share your temporary password. Log in with the <b>Guildmate</b> tab using your Free Fire UID.</p> : null}
    </div>
  );
}
