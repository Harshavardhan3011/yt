"use server";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { actor, DENIED, fail, ok, type R } from "@/lib/action";
import { audit } from "@/lib/audit";
import { invalidateAnalyticsCache } from "@/lib/analytics";
import { invalidateRevenueCache } from "@/lib/revenue";
import { clearAnalyticsToken, invalidateAnalyticsTokenCache } from "@/lib/ytanalytics-oauth";
import { str } from "@/lib/utils";

const ALLOWED_SOURCES = [
  "superchat",
  "supersticker",
  "membership",
  "gift",
  "upi",
  "sponsorship",
  "brand_deal",
  "tournament",
  "merch",
  "other",
] as const;

export async function refreshAnalyticsAction(_: R): Promise<R> {
  const a = await actor(["youtube.analytics", "revenue.view"]);
  if (!a) return DENIED;
  invalidateAnalyticsTokenCache();
  invalidateAnalyticsCache();
  invalidateRevenueCache();
  revalidatePath("/dashboard/admin/analytics");
  revalidatePath("/dashboard/admin/revenue");
  await audit(a.id, "youtube.analytics_refreshed");
  return ok("Analytics & revenue cache refreshed from YouTube APIs.");
}

export async function disconnectAnalyticsOAuth(_: R): Promise<R> {
  const a = await actor(["revenue.manage", "ytbot.security"]);
  if (!a) return DENIED;
  await clearAnalyticsToken();
  invalidateAnalyticsCache();
  invalidateRevenueCache();
  await audit(a.id, "youtube.analytics_oauth_disconnected");
  revalidatePath("/dashboard/admin/revenue");
  revalidatePath("/dashboard/admin/analytics");
  return ok("Creator Analytics OAuth disconnected.");
}

export async function addRevenueEntry(_: R, form: FormData): Promise<R> {
  const a = await actor("revenue.manage");
  if (!a) return DENIED;
  const source = str(form.get("source"));
  if (!(ALLOWED_SOURCES as readonly string[]).includes(source)) return fail("Select a valid source.");
  const rawAmount = Number(str(form.get("amount")));
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 100_000_000) {
    return fail("Enter a positive amount.");
  }
  const currency = str(form.get("currency")).toUpperCase() === "USD" ? "USD" : "INR";
  const amountMicros = Math.round(rawAmount * 1_000_000);
  const symbol = currency === "USD" ? "$" : "₹";
  const display = `${symbol}${rawAmount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const payer = str(form.get("payer")).slice(0, 120) || null;
  const note = str(form.get("note")).slice(0, 300) || null;
  const videoId = str(form.get("video_id")).slice(0, 20) || null;
  const whenRaw = str(form.get("occurred_at"));
  const occurredAt = whenRaw ? new Date(`${whenRaw}+05:30`) : new Date();
  const ref = `manual:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

  await sql`
    insert into revenue_entries (source, amount_micros, currency, display, payer, note, video_id, ref, occurred_at, created_by)
    values (${source}, ${amountMicros}, ${currency}, ${display}, ${payer}, ${note}, ${videoId}, ${ref}, ${occurredAt}, ${a.id})`;

  await audit(a.id, "revenue.entry_added", ref, { source, display, currency });
  invalidateRevenueCache();
  revalidatePath("/dashboard/admin/revenue");
  return ok(`Recorded ${display} (${source}) entry.`);
}

export async function deleteRevenueEntry(_: R, form: FormData): Promise<R> {
  const a = await actor("revenue.manage");
  if (!a) return DENIED;
  const id = str(form.get("id"));
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("Invalid entry id.");
  await sql`delete from revenue_entries where id = ${id}`;
  await audit(a.id, "revenue.entry_deleted", id);
  invalidateRevenueCache();
  revalidatePath("/dashboard/admin/revenue");
  return ok("Entry removed.");
}
