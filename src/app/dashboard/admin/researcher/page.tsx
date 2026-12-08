import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { DashHeader, EmptyNote, Panel } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { DateTimeInput } from "@/components/date-time-input";
import { boardAdd, boardUpdate, research } from "@/app/actions/studio";
import { aiConfigured, getBoard, lastResearch, type BoardItem, type Idea } from "@/lib/studio";
import { cn, compact, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

const FORMAT_CLASS: Record<Idea["format"], string> = { Live: "border-bad/40 text-bad", Short: "border-ember/50 text-ember-2", "Long video": "border-ok/40 text-ok" };
const STATUS: Record<BoardItem["status"], { label: string; cls: string }> = {
  idea: { label: "Idea", cls: "" },
  planned: { label: "Planned", cls: "chip-warn" },
  done: { label: "Done", cls: "chip-ok" },
};

/** ISO → "YYYY-MM-DDTHH:mm" in IST, the format DateTimeInput and boardUpdate use. */
function istLocal(iso: string | null) {
  if (!iso) return null;
  const d = new Date(new Date(iso).getTime() + 330 * 60_000);
  return d.toISOString().slice(0, 16);
}
function istPretty(iso: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}
const fmtDur = (s: number | null) => (s == null ? "" : s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 360) / 10} h`);

export default async function ResearcherPage() {
  await requirePerm(["youtube.analytics", "content.manage"], "/dashboard/admin/researcher");
  const [last, board] = await Promise.all([lastResearch(), getBoard()]);
  const ai = aiConfigured();
  const onBoard = new Set(board.filter((b) => b.status !== "done").map((b) => b.title.toLowerCase()));
  const order = { planned: 0, idea: 1, done: 2 } as const;
  const sorted = [...board].sort((a, b) => order[a.status] - order[b.status] || (a.plannedFor ?? "z").localeCompare(b.plannedFor ?? "z"));

  return (
    <div className="space-y-6">
      <DashHeader
        eyebrow="Creator studio"
        title="AI Researcher"
        desc="Finds what Free Fire videos are blowing up this week and turns that — plus your own best formats and time slots — into ready-to-shoot content ideas."
      >
        <Link href="/dashboard/admin/planner" className="btn btn-ghost btn-sm">Idea Planner →</Link>
      </DashHeader>

      <Panel
        title="Research content ideas"
        desc={ai ? "Uses trending YouTube data + your channel stats, written up by AI." : "Uses trending YouTube data + your channel stats. (No AI key on the website — ideas are data-based templates.)"}
      >
        <ActionForm action={research} submit="Research now" className="sm:grid-cols-[2fr_1fr_1fr] sm:items-end">
          <Field label="Topic (optional)" hint="e.g. new update, rank push, custom room, headshot. Empty = trending Free Fire in your language.">
            <input name="focus" maxLength={60} className="input" placeholder="new update" defaultValue={last?.query.replace(/^free fire ?/, "") ?? ""} />
          </Field>
          <Field label="Language">
            <select name="language" className="select" defaultValue={last?.language ?? "telugu"}>
              <option value="telugu">Telugu</option>
              <option value="hindi">Hindi</option>
              <option value="english">English</option>
            </select>
          </Field>
          <Field label="Format">
            <select name="format" className="select" defaultValue={last?.format ?? "all"}>
              <option value="all">All formats</option>
              <option value="live">Live streams</option>
              <option value="short">Shorts</option>
              <option value="long">Long videos</option>
            </select>
          </Field>
        </ActionForm>
        <p className="mt-3 text-xs text-dim">Each run uses ~101 YouTube API units, so it is limited to 6 runs an hour per person and 20 a day.</p>
      </Panel>

      {last ? (
        <>
          <Panel
            title={`Ideas — “${last.query}”`}
            desc={`${last.source === "ai" ? "AI-written" : "Data-based"} · ${last.language} · ${timeAgo(last.at)}${last.by ? ` by ${last.by}` : ""}`}
          >
            {last.note ? <p className="mb-4 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">{last.note}</p> : null}
            {last.ideas.length ? (
              <ul className="grid gap-3 md:grid-cols-2">
                {last.ideas.map((i) => (
                  <li key={i.title} className="flex flex-col gap-2 rounded-xl border border-line bg-void/40 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <span className={cn("chip shrink-0", FORMAT_CLASS[i.format])}>{i.format}</span>
                      {i.when ? <span className="font-mono text-xs text-muted">{i.when}</span> : null}
                    </div>
                    <div className="font-semibold leading-snug">{i.title}</div>
                    {i.hook ? <div className="text-sm"><span className="text-dim">Hook: </span>{i.hook}</div> : null}
                    {i.why ? <div className="text-sm text-muted">{i.why}</div> : null}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap gap-1">{i.tags.map((t) => <span key={t} className="chip text-[11px]">#{t}</span>)}</div>
                      {onBoard.has(i.title.toLowerCase()) ? (
                        <span className="text-xs text-ok">On the board ✓</span>
                      ) : (
                        <ActionButton action={boardAdd} fields={{ title: i.title, format: i.format, hook: i.hook, why: i.why, when: i.when, tags: i.tags.join(",") }}>
                          + Add to board
                        </ActionButton>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : <EmptyNote>No ideas for this format — try “All formats”.</EmptyNote>}
          </Panel>

          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <Panel title="Trending this week" desc="Most-viewed matching videos from the last 7 days (India).">
              {last.trends.length ? (
                <ol className="space-y-2">
                  {last.trends.map((t, n) => (
                    <li key={t.id} className="grid grid-cols-[1.5rem_1fr_auto] items-start gap-3 text-sm">
                      <span className="pt-0.5 font-mono text-xs text-dim">{n + 1}</span>
                      <a href={`https://youtu.be/${t.id}`} target="_blank" rel="noopener noreferrer" className="hover:text-ember-2">
                        <span className="line-clamp-2">{t.title}</span>
                        <span className="block text-xs text-muted">{t.channel} · {timeAgo(t.publishedAt)}{t.durationS != null ? ` · ${fmtDur(t.durationS)}` : ""}{t.short ? " · Short" : ""}</span>
                      </a>
                      <span className="font-mono text-xs text-muted">{compact(t.views)}</span>
                    </li>
                  ))}
                </ol>
              ) : <EmptyNote>No trending videos found for this search.</EmptyNote>}
            </Panel>
            <Panel title="Trending words" desc="Words repeated across this week's top titles — use them in titles, tags and thumbnails.">
              {last.trendWords.length ? (
                <div className="flex flex-wrap gap-2">
                  {last.trendWords.map((w) => <span key={w.word} className="chip">{w.word} <span className="text-dim">×{w.n}</span></span>)}
                </div>
              ) : <EmptyNote>Not enough data.</EmptyNote>}
            </Panel>
          </div>
        </>
      ) : (
        <EmptyNote>No research yet — pick a topic and press “Research now”.</EmptyNote>
      )}

      <Panel title="Idea board" desc={`${board.filter((b) => b.status === "planned").length} planned · ${board.filter((b) => b.status === "idea").length} ideas · ${board.filter((b) => b.status === "done").length} done. Shared with the whole team.`}>
        <ActionForm action={boardAdd} submit="Add idea" resetOnSuccess className="mb-5 sm:grid-cols-[2fr_1fr] sm:items-end">
          <Field label="Your own idea">
            <input name="title" required maxLength={120} className="input" placeholder="1v4 clutch challenge with subscribers" />
          </Field>
          <Field label="Format">
            <select name="format" className="select" defaultValue="Live">
              <option>Live</option>
              <option>Short</option>
              <option>Long video</option>
            </select>
          </Field>
        </ActionForm>
        {sorted.length ? (
          <ul className="space-y-2">
            {sorted.map((b) => (
              <li key={b.id} className={cn("rounded-xl border border-line bg-void/40 px-4 py-3", b.status === "done" && "opacity-60")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn("chip", FORMAT_CLASS[b.format])}>{b.format}</span>
                      <span className={cn("chip", STATUS[b.status].cls)}>{STATUS[b.status].label}{b.plannedFor && b.status === "planned" ? ` · ${istPretty(b.plannedFor)}` : ""}</span>
                    </div>
                    <div className={cn("mt-1.5 font-semibold", b.status === "done" && "line-through")}>{b.title}</div>
                    {b.hook || b.when ? <div className="text-xs text-muted">{b.hook}{b.hook && b.when ? " · " : ""}{b.when ? `best: ${b.when}` : ""}</div> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {b.status !== "done" ? (
                      <ActionForm action={boardUpdate} className="flex items-center gap-2">
                        <input type="hidden" name="id" value={b.id} />
                        <input type="hidden" name="op" value="plan" />
                        <DateTimeInput name="plannedFor" defaultValue={istLocal(b.plannedFor)} size="sm" minuteStep={15} title="Plan date (IST)" />
                        <button className="btn btn-ghost btn-sm">{b.status === "planned" ? "Move" : "Plan"}</button>
                      </ActionForm>
                    ) : null}
                    {b.status === "done" ? (
                      <ActionButton action={boardUpdate} fields={{ id: b.id, op: "idea" }}>Reopen</ActionButton>
                    ) : (
                      <ActionButton action={boardUpdate} fields={{ id: b.id, op: "done" }}>Done ✓</ActionButton>
                    )}
                    <ActionButton action={boardUpdate} fields={{ id: b.id, op: "delete" }} confirm="Remove this idea?" className="btn btn-ghost btn-sm text-bad">Remove</ActionButton>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : <EmptyNote>The board is empty — add ideas from the research above or type your own.</EmptyNote>}
      </Panel>
    </div>
  );
}
