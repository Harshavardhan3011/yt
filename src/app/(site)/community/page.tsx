import Link from "next/link";
import { feed, pollsFor } from "@/lib/data";
import { getSession } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { viewerFor } from "@/lib/viewer";
import { Empty, PageHero } from "@/components/site/ui";
import { Composer, PostCard } from "@/components/feed";
import { PollCard } from "@/components/poll-card";
import { cn } from "@/lib/utils";
import { ScrollRow } from "@/components/scroll-row";

export const metadata = { title: "Community" };
export const dynamic = "force-dynamic";

const FILTERS = [
  { k: "", l: "Everything" },
  { k: "announcement", l: "Announcements" },
  { k: "update", l: "Gaming updates" },
  { k: "post", l: "Fan posts" },
  { k: "fanart", l: "Fan art" },
  { k: "clip", l: "Clips" },
];

export default async function CommunityPage({ searchParams }: { searchParams: Promise<{ kind?: string; compose?: string }> }) {
  const sp = await searchParams;
  const [session, features] = await Promise.all([getSession(), getSetting("features")]);
  if (!features.community) {
    return (
      <>
        <PageHero eyebrow="Community" title="Community" />
        <section className="mx-auto max-w-3xl px-5 pb-24">
          <Empty title="The community feed is paused">Check back soon.</Empty>
        </section>
      </>
    );
  }
  const viewer = await viewerFor(session);
  const vis = viewer?.guild ? ["public", "guild"] : ["public"];
  const [posts, polls] = await Promise.all([
    feed({ viewerId: session?.user.id, visibility: vis, teamIds: viewer?.teams.map((t) => t.id), kind: sp.kind || undefined, limit: 40 }),
    features.polls ? pollsFor({ visibility: ["public"], viewerId: session?.user.id, limit: 2 }) : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHero eyebrow="Community" title="The feed" sub="Creator posts, announcements, fan art and clips — from the whole PAVANI community." accent="magenta" />
      <section className="mx-auto grid max-w-7xl gap-8 px-5 pb-24 lg:grid-cols-[1fr_360px]">
        <div className="grid min-w-0 content-start gap-4">
          <Composer viewer={viewer} defaultKind={sp.compose === "fanart" ? "fanart" : "post"} needsApproval={features.fan_posts_need_approval} />
          <ScrollRow className="flex gap-2">
            {FILTERS.map((f) => (
              <Link key={f.k} href={f.k ? `/community?kind=${f.k}` : "/community"} scroll={false} aria-current={(sp.kind ?? "") === f.k ? "page" : undefined} className={cn("chip shrink-0 px-3 py-1.5", (sp.kind ?? "") === f.k && "chip-fire")}>
                {f.l}
              </Link>
            ))}
          </ScrollRow>
          {posts.length ? posts.map((p) => <PostCard key={p.id} post={p} viewer={viewer} />) : <Empty title="Nothing here yet">Be the first to post!</Empty>}
        </div>
        <aside className="grid content-start gap-4 lg:sticky lg:top-24 lg:self-start">
          {polls.map((p) => (
            <PollCard key={p.id} poll={p} signedIn={!!session} />
          ))}
          <Link href="/polls" className="btn btn-ghost">All polls</Link>
          <div className="card p-5 text-sm text-muted">
            <div className="mb-2 font-display text-base font-bold text-text">Community guidelines</div>
            Be respectful, credit artists, no cheats or scams. Reported posts are reviewed by moderators. <Link href="/terms" className="text-ember-2 underline">Full rules</Link>
          </div>
        </aside>
      </section>
    </>
  );
}
