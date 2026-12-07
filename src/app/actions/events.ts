"use server";
import { sql } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { awardFor } from "@/lib/xp";

export async function registerForEvent(eventId: string) {
  const s = await getSession();
  if (!s) return { ok: false, error: "Login first." };
  const e = (await sql<{ kind: "tournament" | "scrim" | "giveaway"; status: string; registrations_open: boolean }[]>`
    select kind, status, registrations_open from events where id = ${eventId}`)[0];
  if (!e || e.status !== "published") return { ok: false, error: "Event not found." };
  const features = await getSetting("features");
  const flag = e.kind === "tournament" ? features.tournaments : e.kind === "scrim" ? features.scrims : features.giveaways;
  if (!flag || !e.registrations_open) return { ok: false, error: "Registrations are not open." };
  const dup = await sql`select 1 from event_entries where event_id = ${eventId} and user_id = ${s.user.id}`;
  if (dup.length) return { ok: true };
  await sql`insert into event_entries (event_id, user_id) values (${eventId}, ${s.user.id})`;
  await awardFor(s.user.id, "event_participation", eventId);
  return { ok: true };
}
