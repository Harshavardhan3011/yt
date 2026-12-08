"use server";
import { randomUUID } from "node:crypto";
import { actor, DENIED, fail, ok, type R } from "@/lib/action";
import { audit, rateLimit } from "@/lib/audit";
import { invalidate } from "@/lib/cache";
import { getBoard, runResearch, saveBoard, type BoardItem } from "@/lib/studio";

const PERM = ["youtube.analytics", "content.manage"];
const s = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);

export async function research(_: R, f: FormData): Promise<R> {
  const u = await actor(PERM);
  if (!u) return DENIED;
  // each run costs ~101 YouTube API units (search + videos) — keep it well inside the daily quota
  if (!rateLimit(`studio-research:${u.id}`, 6, 60 * 60_000) || !rateLimit("studio-research:all", 20, 24 * 3600_000)) return fail("Research limit reached — try again later (protects the YouTube API quota).");
  const focus = s(f, "focus", 60).replace(/[^\p{L}\p{N}\s#+-]/gu, " ").trim();
  const language = ["telugu", "hindi", "english"].includes(s(f, "language")) ? s(f, "language") : "telugu";
  const format = ["all", "live", "short", "long"].includes(s(f, "format")) ? s(f, "format") : "all";
  const r = await runResearch({ focus, language, format, by: u.display_name ?? null });
  await audit(u.id, "studio.research", focus || "default", { language, format, trends: r.trends.length, source: r.source });
  return ok(`Found ${r.trends.length} trending videos and ${r.ideas.length} ideas${r.source === "ai" ? " (AI)" : ""}.`);
}

export async function refreshPlanner(_: R): Promise<R> {
  const u = await actor(PERM);
  if (!u) return DENIED;
  invalidate("studio:planner");
  return ok("Recalculated from the latest YouTube data.");
}

export async function boardAdd(_: R, f: FormData): Promise<R> {
  const u = await actor(PERM);
  if (!u) return DENIED;
  const title = s(f, "title", 120);
  if (!title) return fail("Title is required.");
  const format = (["Live", "Short", "Long video"].includes(s(f, "format")) ? s(f, "format") : "Live") as BoardItem["format"];
  const items = await getBoard();
  if (items.some((i) => i.title.toLowerCase() === title.toLowerCase() && i.status !== "done")) return fail("Already on the board.");
  items.unshift({
    id: randomUUID(), title, format, hook: s(f, "hook", 200), why: s(f, "why", 300), when: s(f, "when", 60),
    tags: s(f, "tags", 120).split(",").map((t) => t.trim()).filter(Boolean).slice(0, 5), status: "idea", plannedFor: null, addedAt: new Date().toISOString(),
  });
  await saveBoard(items);
  await audit(u.id, "studio.board.add", title);
  return ok("Added to the idea board.");
}

export async function boardUpdate(_: R, f: FormData): Promise<R> {
  const u = await actor(PERM);
  if (!u) return DENIED;
  const id = s(f, "id", 60);
  const op = s(f, "op", 20);
  const items = await getBoard();
  const it = items.find((i) => i.id === id);
  if (!it) return fail("Not found.");
  if (op === "delete") {
    await saveBoard(items.filter((i) => i.id !== id));
  } else if (op === "plan") {
    const at = s(f, "plannedFor", 20);
    if (at && Number.isNaN(new Date(`${at}:00+05:30`).getTime())) return fail("Invalid date.");
    it.status = "planned";
    it.plannedFor = at ? new Date(`${at}:00+05:30`).toISOString() : null;
    await saveBoard(items);
  } else if (op === "done" || op === "idea") {
    it.status = op;
    await saveBoard(items);
  } else return fail("Unknown action.");
  await audit(u.id, `studio.board.${op}`, it.title);
  return ok(op === "delete" ? "Removed." : "Updated.");
}
