import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Crown, Shield } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { isGuildmate } from "@/lib/dash-nav";
import { playerByHandle, playerUpdates } from "@/lib/data";
import { cleanStats } from "@/lib/player";
import { RankTiles } from "@/components/site/rank-card";
import { GradientField } from "@/components/site/gradient-field";
import { Empty } from "@/components/site/ui";
import { timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ROLE_LABEL: Record<string, string> = { leader: "Guild Leader", co_leader: "Co-Leader", manager: "Manager", member: "Guildmate" };

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }) {
  const p = await playerByHandle((await params).handle).catch(() => null);
  return { title: p ? `${p.ign} · TEAM PG` : "Player" };
}

export default async function PlayerPage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(handle)) notFound();
  const [p, s] = await Promise.all([playerByHandle(handle), getSession()]);
  if (!p) notFound();
  const viewerGuild = !!s && (isGuildmate(s.user) || s.user.roles.some((r) => ["owner", "super_admin", "admin"].includes(r)));
  const updates = await playerUpdates(p.user_id, { visibility: viewerGuild ? ["public", "guild"] : ["public"], limit: 20 });
  const stats = cleanStats(p.stats);
  const mine = s?.user.id === p.user_id;

  return (
    <>
      <section className="relative overflow-hidden pb-12 pt-32">
        <GradientField />
        <div className="relative mx-auto max-w-5xl px-5">
          <Link href="/guild" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
            <ArrowLeft className="size-4" /> TEAM PG guild
          </Link>
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
            <div className="size-28 shrink-0 overflow-hidden rounded-3xl border-2 border-ember bg-panel">
              {p.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.avatar_url} alt="" className="size-full object-cover" />
              ) : (
                <div className="grid size-full place-items-center font-display text-4xl font-bold text-ember">{p.ign.replace(/^PG\s+/i, "").slice(0, 1)}</div>
              )}
            </div>
            <div className="min-w-0">
              <div className="eyebrow mb-2 flex items-center gap-1.5">
                {p.guild_role === "leader" ? <Crown className="size-3.5 text-gold" /> : <Shield className="size-3.5 text-ember" />}
                {ROLE_LABEL[p.guild_role] ?? p.guild_role} · TEAM PG
              </div>
              <h1 className="h-display break-words text-[clamp(2.4rem,7vw,4.5rem)]">{p.ign}</h1>
              <div className="mt-2 flex flex-wrap gap-2">
                {p.highest_rank ? <span className="chip chip-fire">Highest: {p.highest_rank}</span> : null}
                {p.current_rank ? <span className="chip">Now: {p.current_rank}</span> : null}
                {p.game_roles.map((r) => <span key={r} className="chip">{r}</span>)}
                {p.badges.map((b) => <span key={b.key} className="chip chip-ok">{b.name}</span>)}
              </div>
            </div>
            {mine ? <Link href="/dashboard/profile" className="btn btn-ghost btn-sm sm:ml-auto">Edit my card</Link> : null}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-5xl gap-6 px-5 pb-12 lg:grid-cols-[1.1fr_1fr]">
        <div className="card p-6">
          <h2 className="mb-4 font-display text-xl font-bold">Ranks</h2>
          {stats.mode || stats.heroic || stats.role || stats.likes || p.ff_level ? <RankTiles stats={stats} level={p.ff_level} /> : <p className="text-sm text-muted">No rank card yet.</p>}
          {p.bio ? <p className="mt-5 whitespace-pre-line text-sm text-muted">{p.bio}</p> : null}
        </div>
        <div className="card overflow-hidden p-0">
          {p.showcase_url ? (
            <a href={p.showcase_url} target="_blank" rel="noopener noreferrer" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.showcase_url} alt={`${p.ign} in-game profile`} className="aspect-video w-full object-cover" />
            </a>
          ) : (
            <div className="grid aspect-video place-items-center text-sm text-muted">No show-off screenshot yet</div>
          )}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 pb-24">
        <h2 className="h-display mb-5 text-3xl">Game updates</h2>
        {updates.length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {updates.map((x) => (
              <article key={x.id} className="card overflow-hidden p-0">
                {x.media_urls[0] ? (
                  <a href={x.media_urls[0]} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={x.media_urls[0]} alt="" className="aspect-video w-full object-cover" />
                  </a>
                ) : null}
                <div className="p-4">
                  {x.body ? <p className="whitespace-pre-line break-words text-sm">{x.body}</p> : null}
                  <div className="mt-2 flex items-center gap-2 text-xs text-dim">
                    {timeAgo(x.created_at)}
                    {x.visibility === "guild" ? <span className="chip">Guild only</span> : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <Empty title="No updates yet">{mine ? "Post your first daily update from your dashboard profile." : "Check back after their next match."}</Empty>
        )}
      </section>
    </>
  );
}
