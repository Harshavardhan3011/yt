import { listVideos } from "@/lib/youtube";
import { Empty, PageHero, ShortCard } from "@/components/site/ui";

export const metadata = { title: "Shorts" };
export const dynamic = "force-dynamic";

export default async function ShortsPage() {
  const shorts = await listVideos({ kind: "short", limit: 60 });
  return (
    <>
      <PageHero eyebrow="Quick hits" title="Shorts" sub="Clutches, funny moments and quick tips — in under a minute." accent="magenta" />
      <section className="mx-auto max-w-7xl px-5 pb-24">
        {shorts.length ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5" data-stagger="">
            {shorts.map((v) => (
              <ShortCard key={v.id} v={v} />
            ))}
          </div>
        ) : (
          <Empty title="No Shorts yet">Shorts appear here automatically after they are posted on YouTube.</Empty>
        )}
      </section>
    </>
  );
}
