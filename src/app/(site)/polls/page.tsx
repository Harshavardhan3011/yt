import { pollsFor } from "@/lib/data";
import { getSession } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Empty, PageHero } from "@/components/site/ui";
import { PollCard } from "@/components/poll-card";

export const metadata = { title: "Polls & Voting" };
export const dynamic = "force-dynamic";

export default async function PollsPage() {
  const [session, features] = await Promise.all([getSession(), getSetting("features")]);
  const polls = features.polls ? await pollsFor({ visibility: ["public"], viewerId: session?.user.id, includeClosed: true, limit: 40 }) : [];
  const open = polls.filter((p) => p.status === "open" && (!p.ends_at || new Date(p.ends_at) > new Date()));
  const closed = polls.filter((p) => !open.includes(p));
  return (
    <>
      <PageHero eyebrow="Your voice" title="Polls & voting" sub="Next stream timing, next game, content ideas — the community decides. Each vote earns XP." accent="magenta" />
      <section className="mx-auto max-w-6xl px-5 pb-24">
        {!features.polls ? (
          <Empty title="Polls are paused" />
        ) : open.length ? (
          <div className="grid gap-5 md:grid-cols-2" data-stagger="">
            {open.map((p) => (
              <PollCard key={p.id} poll={p} signedIn={!!session} />
            ))}
          </div>
        ) : (
          <Empty title="No open polls right now">New polls show up here and in your notifications.</Empty>
        )}
        {closed.length ? (
          <>
            <h2 className="h-display mb-5 mt-16 text-3xl">Results</h2>
            <div className="grid gap-5 md:grid-cols-2">
              {closed.map((p) => (
                <PollCard key={p.id} poll={p} signedIn={!!session} />
              ))}
            </div>
          </>
        ) : null}
      </section>
    </>
  );
}
