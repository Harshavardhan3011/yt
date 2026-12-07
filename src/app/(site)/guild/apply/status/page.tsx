import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { applicationToken, safeEqual } from "@/lib/auth/crypto";
import { PageHero } from "@/components/site/ui";
import { ApplicationTimeline } from "@/components/application-timeline";

export const metadata = { title: "Application status", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function StatusPage({ searchParams }: { searchParams: Promise<{ id?: string; t?: string }> }) {
  const { id, t } = await searchParams;
  if (!id || !t || !/^[0-9a-f-]{36}$/.test(id) || !safeEqual(applicationToken(id), t)) notFound();
  const a = (await sql<{ ign: string; status: string; decision_note: string | null; created_at: Date; updated_at: Date }[]>`
    select ign, status, decision_note, created_at, updated_at from applications where id = ${id}`)[0];
  if (!a) notFound();
  return (
    <>
      <PageHero eyebrow="Guild application" title={a.ign} />
      <section className="mx-auto max-w-3xl px-5 pb-24">
        <ApplicationTimeline status={a.status} note={a.decision_note} created={a.created_at} updated={a.updated_at} />
      </section>
    </>
  );
}
