import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Download, FileText, Link2 } from "lucide-react";
import { requireUser, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { isGuildmate } from "@/lib/dash-nav";
import { feed, pollsFor, teamRoster, userTeams, type ContentItem } from "@/lib/data";
import { viewerFor } from "@/lib/viewer";
import { DashHeader, Panel, EmptyNote, Avatar } from "@/components/dash/ui";
import { ActionButton } from "@/components/dash/form";
import { Composer, PostCard } from "@/components/feed";
import { PollCard } from "@/components/poll-card";
import { Markdown } from "@/components/markdown";
import { acceptRule } from "@/app/actions/me";
import { fmtDate } from "@/lib/utils";
import { getSocial, socialEntries } from "@/lib/social";
import { SocialLinks } from "@/components/site/social-links";

export default async function GuildHub() {
  const s = await requireUser("/dashboard/guild");
  const u = s.user;
  if (!isGuildmate(u) && !can(u, "guild.manage")) notFound();
  const teams = await userTeams(u.id);
  const teamIds = teams.map((t) => t.id);
  const [{ guild, features }, rosters, docs, accepted, posts, polls, viewer, social] = await Promise.all([
    getSettings(["guild", "features"]),
    Promise.all(teams.map((t) => teamRoster(t.id))),
    sql<ContentItem[]>`
      select id, kind, title, body, media_url, data, status, visibility, pinned, sort, publish_at, created_at, team_id
      from content_items where kind in ('rule','resource','announcement') and status = 'published'
        and (visibility in ('public','guild','fans') or (visibility = 'team' and team_id = any(${teamIds})))
      order by pinned desc, sort, created_at desc`,
    sql<{ item_id: string }[]>`select item_id from rule_acceptances where user_id = ${u.id}`.then((r) => new Set(r.map((x) => x.item_id))),
    feed({ viewerId: u.id, visibility: ["guild"], teamIds, limit: 15 }),
    pollsFor({ visibility: ["guild"], teamIds, viewerId: u.id, includeClosed: true, limit: 6 }),
    viewerFor(s),
    getSocial(),
  ]);
  const rules = docs.filter((d) => d.kind === "rule");
  const resources = docs.filter((d) => d.kind === "resource");
  const news = docs.filter((d) => d.kind === "announcement" && d.visibility !== "public");
  const pendingRules = rules.filter((r) => !accepted.has(r.id)).length;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow={guild.name || "PAVANI GAMING guild"} title="Guild hub" desc="Your squads, guild rules, resources, announcements and guild-only polls.">
        <Link href="/dashboard/guild/performance" className="btn btn-fire btn-sm">My performance</Link>
        <Link href="/leaderboard" className="btn btn-ghost btn-sm">Leaderboard</Link>
      </DashHeader>

      {pendingRules ? (
        <a href="#rules" className="block rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
          {pendingRules} guild rule{pendingRules > 1 ? "s" : ""} waiting for your acceptance.
        </a>
      ) : null}

      <Panel title="My squads & teams">
        {teams.length ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {teams.map((t, i) => (
              <div key={t.id} className="rounded-2xl border border-line bg-void/40 p-4">
                <div className="flex items-center gap-3">
                  {t.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={t.logo_url} alt="" className="size-11 rounded-xl object-cover" />
                  ) : (
                    <span className="grid size-11 place-items-center rounded-xl bg-ember/15 font-display font-bold text-ember-2">{t.name.slice(0, 2).toUpperCase()}</span>
                  )}
                  <div>
                    <div className="font-display text-lg font-bold">{t.name}</div>
                    <div className="text-xs text-muted">{t.team_type} · you: {t.roster === "main" ? "main roster" : "substitute"}{t.game_role ? ` · ${t.game_role}` : ""}</div>
                  </div>
                </div>
                <ul className="mt-4 space-y-2">
                  {rosters[i].map((m) => (
                    <li key={m.user_id} className="flex items-center gap-3 text-sm">
                      <Avatar src={m.avatar_url} name={m.ign} size={28} />
                      <span className="flex-1">{m.ign}</span>
                      {m.user_id === t.captain_id ? <span className="chip chip-ok">Captain</span> : null}
                      {m.game_role ? <span className="chip">{m.game_role}</span> : null}
                      {m.roster === "sub" ? <span className="chip">Sub</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <EmptyNote>You&apos;re not on a squad yet. Your guild leader will assign you.</EmptyNote>
        )}
      </Panel>

      {news.length ? (
        <Panel title="Guild announcements">
          <div className="space-y-4">
            {news.slice(0, 5).map((n) => (
              <article key={n.id} className="rounded-xl border border-line bg-void/40 p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold">{n.title}</h3>
                  <span className="text-xs text-dim">{fmtDate(n.created_at)}</span>
                </div>
                <div className="mt-2 text-sm text-muted">
                  <Markdown text={n.body} />
                </div>
              </article>
            ))}
          </div>
        </Panel>
      ) : null}

      <div id="rules" className="grid gap-6 lg:grid-cols-2">
        <Panel title="Guild rules">
          {rules.length ? (
            <div className="space-y-3">
              {rules.map((r) => (
                <details key={r.id} className="group rounded-xl border border-line bg-void/40 p-4" open={!accepted.has(r.id)}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold">
                    {r.title}
                    {accepted.has(r.id) ? <CheckCircle2 className="size-4 text-ok" /> : <span className="chip chip-warn">Accept</span>}
                  </summary>
                  <div className="mt-3 text-sm text-muted">
                    <Markdown text={r.body} />
                  </div>
                  {r.media_url ? (
                    <a href={r.media_url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-2 text-sm text-ember-2">
                      <Download className="size-4" /> Rule document
                    </a>
                  ) : null}
                  {!accepted.has(r.id) ? (
                    <div className="mt-3">
                      <ActionButton action={acceptRule} fields={{ item_id: r.id }} className="btn btn-fire btn-sm">I have read & accept</ActionButton>
                    </div>
                  ) : null}
                </details>
              ))}
            </div>
          ) : (
            <EmptyNote>Guild rules will be published here.</EmptyNote>
          )}
        </Panel>
        <Panel title="Resources & documents">
          {resources.length ? (
            <ul className="space-y-2">
              {resources.map((r) => {
                const href = r.media_url || (r.data?.url as string | undefined);
                return (
                  <li key={r.id} className="rounded-xl border border-line bg-void/40 p-3">
                    <div className="flex items-center gap-3">
                      {r.media_url ? <FileText className="size-5 text-ember-2" /> : <Link2 className="size-5 text-ember-2" />}
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold">{r.title}</div>
                        {r.body ? <div className="line-clamp-2 text-xs text-muted">{r.body}</div> : null}
                      </div>
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">Open</a>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyNote>Strategy guides, maps and docs shared by leadership appear here.</EmptyNote>
          )}
        </Panel>
      </div>

      {features.polls && polls.length ? (
        <Panel title="Guild & squad polls">
          <div className="grid gap-4 lg:grid-cols-2">
            {polls.map((p) => <PollCard key={p.id} poll={p} signedIn />)}
          </div>
        </Panel>
      ) : null}

      <Panel title="Guild feed" desc="Only guildmates can see these posts.">
        <div className="space-y-4">
          <Composer viewer={viewer} needsApproval={false} />
          {posts.length ? posts.map((p) => <PostCard key={p.id} post={p} viewer={viewer} />) : <EmptyNote>No guild posts yet.</EmptyNote>}
        </div>
      </Panel>

      {socialEntries(social).length ? (
        <Panel title="Official PAVANI links" desc="Share these with new guildmates — the Discord is where scrims and alerts happen.">
          <SocialLinks variant="cards" links={socialEntries(social)} handles={{ instagram: social.instagram_handle }} className="sm:grid-cols-2 lg:grid-cols-4" />
        </Panel>
      ) : null}
    </div>
  );
}
