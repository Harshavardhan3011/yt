import { Cpu, Headphones, Monitor, Smartphone } from "lucide-react";
import { contentByKind } from "@/lib/data";
import { cached } from "@/lib/cache";
import { Empty, PageHero } from "@/components/site/ui";

export const metadata = { title: "Gaming Setup" };
export const dynamic = "force-dynamic";

const GROUPS = [
  { key: "PC", icon: Cpu },
  { key: "Mobile", icon: Smartphone },
  { key: "Accessories", icon: Headphones },
  { key: "Streaming", icon: Monitor },
];

export default async function SetupPage() {
  const items = await cached("content:setup", 30_000, () => contentByKind("setup"));
  return (
    <>
      <PageHero eyebrow="Gear" title="Gaming setup" sub="The PC, phone, accessories and streaming equipment behind every match." accent="ice" />
      <section className="mx-auto max-w-7xl px-5 pb-24">
        {items.length ? (
          GROUPS.map((g) => {
            const list = items.filter((i) => (i.data?.category ?? "PC") === g.key);
            if (!list.length) return null;
            return (
              <div key={g.key} className="mb-14">
                <div className="mb-5 flex items-center gap-3" data-reveal="left">
                  <g.icon className="size-6 text-ember" />
                  <h2 className="h-display text-3xl">{g.key}</h2>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-stagger="">
                  {list.map((i) => (
                    <div key={i.id} className="hud group overflow-hidden border border-line bg-panel">
                      {i.media_url ? (
                        <div className="aspect-[4/3] overflow-hidden bg-panel-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={i.media_url} alt="" className="size-full object-cover transition duration-700 group-hover:scale-110" />
                        </div>
                      ) : null}
                      <div className="p-5">
                        <div className="text-xs text-muted">{i.data?.type ?? g.key}</div>
                        <div className="mt-1 font-display text-xl font-bold">{i.title}</div>
                        {i.body ? <p className="mt-2 whitespace-pre-line text-sm text-muted">{i.body}</p> : null}
                        {i.data?.link ? (
                          <a href={i.data.link} target="_blank" rel="noopener noreferrer nofollow sponsored" className="mt-3 inline-block text-sm text-ember-2 underline">
                            View product
                          </a>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        ) : (
          <Empty title="Setup coming soon">The owner can add PC, mobile and streaming gear from the dashboard.</Empty>
        )}
      </section>
    </>
  );
}
