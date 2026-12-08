import Link from "next/link";
import { CheckCircle2, Crown, Shield, Swords, Users } from "lucide-react";
import { getSettings } from "@/lib/settings";
import { normalizeSocial } from "@/lib/social";
import { contentByKind, featuredPlayers, guildCounts, guildLeadership, guildRoster, teamStats } from "@/lib/data";
import { cleanStats } from "@/lib/player";
import { cached } from "@/lib/cache";
import { Empty, PageHero } from "@/components/site/ui";
import { Split } from "@/components/site/split";
import { GradientField } from "@/components/site/gradient-field";
import { SocialIcon } from "@/components/site/social-icon";
import { Markdown } from "@/components/markdown";

export const metadata = { title: "Guild" };
export const dynamic = "force-dynamic";

const ROLE_LABEL: Record<string, string> = { leader: "Guild Leader", co_leader: "Co-Leader", manager: "Manager" };

export default async function GuildPage() {
  const [s, counts, leaders, players, teams, rules, roster] = await Promise.all([
    getSettings(["guild", "features", "social"]),
    guildCounts(),
    cached("data:leaders", 60_000, guildLeadership),
    featuredPlayers(12),
    teamStats({ publicOnly: true }),
    cached("content:rule:public", 30_000, () => contentByKind("rule", { visibility: ["public"] })),
    guildRoster().catch(() => []),
  ]);
  const g = s.guild;
  const open = s.features.recruitment && g.recruitment_open;
  const slots = g.max_members ? Math.max(0, g.max_members - counts.members) : null;
  const discord = normalizeSocial(s.social).discord || g.discord_url || null;

  return (
    <>
      <section className="relative overflow-hidden pb-16 pt-36">
        {g.banner_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={g.banner_url} alt="" className="absolute inset-0 size-full object-cover opacity-20" data-parallax="0.25" />
        ) : null}
        <GradientField className={g.banner_url ? "opacity-80" : ""} />
        <div className="relative mx-auto max-w-6xl px-5 sm:px-6">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end">
            <div className="grid size-32 shrink-0 place-items-center overflow-hidden rounded-3xl border-2 border-ember bg-panel sm:size-40" data-reveal="scale">
              {g.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={g.logo_url} alt="Guild logo" className="size-full object-cover" />
              ) : (
                <Shield className="size-16 text-ember" />
              )}
            </div>
            <div className="min-w-0">
              <div className="eyebrow mb-3" data-reveal="left">
                Free Fire guild {g.guild_id ? `· ID ${g.guild_id}` : ""}
              </div>
              <Split as="h1" text={g.name || "PAVANI Guild"} className="h-display text-[clamp(2.8rem,9vw,7rem)]" />
              {g.description ? <p className="mt-4 max-w-2xl text-lg text-muted" data-reveal="blur">{g.description}</p> : null}
            </div>
          </div>

          <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4" data-stagger="">
            {[
              { l: "Members", v: counts.members },
              { l: "Open slots", v: slots },
              { l: "Guild level", v: g.level },
              { l: "Teams & squads", v: counts.teams },
            ].map((x) => (
              <div key={x.l} className="glass rounded-[20px] border border-line p-5">
                <div className="text-xs text-muted">{x.l}</div>
                <div className="mt-2 font-display text-4xl font-bold">{x.v ?? "—"}</div>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap gap-3" data-reveal="up">
            {open ? (
              <Link href="/guild/apply" className="btn btn-fire">
                <Swords className="size-4" /> Apply to join
              </Link>
            ) : (
              <span className="chip chip-bad px-4 py-2">Recruitment closed</span>
            )}
            {discord ? (
              <a href={discord} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">
                <SocialIcon name="discord" className="size-4" /> Official Discord
              </a>
            ) : null}
            <Link href="/verify-uid" className="btn btn-ghost">Verify UID</Link>
            <Link href="/login" className="btn btn-ghost">Guildmate login</Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-16">
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <h2 className="h-display mb-5 text-3xl" data-reveal="left">Leadership</h2>
            {leaders.length ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-stagger="">
                {leaders.map((p) => (
                  <div key={p.user_id} className="card flex items-center gap-3 p-4">
                    <div className="size-12 shrink-0 overflow-hidden rounded-full ring-2 ring-ember/60">
                      {p.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.avatar_url} alt="" className="size-full object-cover" />
                      ) : (
                        <div className="grid size-full place-items-center bg-panel-2 font-display font-bold text-ember">{p.ign.slice(0, 1)}</div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-display font-bold">{p.ign}</div>
                      <div className="flex items-center gap-1 text-xs text-muted">
                        {p.guild_role === "leader" ? <Crown className="size-3.5 text-gold" /> : null}
                        {ROLE_LABEL[p.guild_role] ?? p.guild_role}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="Leadership will be listed soon" />
            )}
          </div>
          <div className="card p-6" data-reveal="right">
            <div className="flex items-center gap-2 font-display text-lg font-bold">
              <CheckCircle2 className="size-5 text-ember" /> Requirements
            </div>
            {g.requirements?.length ? (
              <ul className="mt-4 space-y-2 text-sm">
                {g.requirements.map((r) => (
                  <li key={r} className="flex gap-2">
                    <span className="text-ember">◆</span> {r}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">Requirements will be posted by the guild leader.</p>
            )}
            <div className="mt-5 flex items-center gap-2 text-sm">
              Recruitment:
              <span className={`chip ${open ? "chip-ok" : "chip-bad"}`}>{open ? "Open" : "Closed"}</span>
            </div>
          </div>
        </div>
      </section>

      {players.length ? (
        <section className="mx-auto max-w-7xl px-5 pb-16">
          <h2 className="h-display mb-5 text-3xl" data-reveal="left">Featured players</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-stagger="">
            {players.map((p) => (
              <div key={p.user_id} className="hud-sm border border-line bg-panel p-4 text-center">
                <div className="mx-auto size-16 overflow-hidden rounded-full ring-2 ring-ember/50">
                  {p.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.avatar_url} alt="" className="size-full object-cover" />
                  ) : (
                    <div className="grid size-full place-items-center bg-panel-2 font-display text-xl font-bold text-ember">{p.ign.slice(0, 1)}</div>
                  )}
                </div>
                <div className="mt-2 truncate font-display font-bold">{p.ign}</div>
                <div className="truncate text-[11px] text-muted">{p.current_rank ?? ""}</div>
                <div className="mt-1 truncate text-[11px] text-ember-2">{p.game_roles?.join(" · ")}</div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {roster.length ? (
        <section id="guildmates" className="mx-auto max-w-7xl scroll-mt-28 px-5 pb-16">
          <div className="mb-5 flex items-end justify-between gap-3">
            <h2 className="h-display text-3xl" data-reveal="left">Guildmates</h2>
            <span className="text-sm text-muted">{roster.length} players · tap a card for ranks &amp; updates</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-stagger="">
            {roster.map((p) => {
              const st = cleanStats(p.stats);
              return (
                <Link key={p.user_id} href={`/guild/players/${p.handle}`} className="card p-4 transition hover:border-ember/50">
                  <div className="flex items-center gap-3">
                    <div className="size-11 shrink-0 overflow-hidden rounded-full ring-2 ring-ember/50">
                      {p.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.avatar_url} alt="" className="size-full object-cover" />
                      ) : (
                        <div className="grid size-full place-items-center bg-panel-2 font-display font-bold text-ember">{p.ign.replace(/^PG\s+/i, "").slice(0, 1)}</div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-display font-bold">{p.ign}</div>
                      <div className="truncate text-[11px] text-muted">
                        {[p.ff_level ? `Lv. ${p.ff_level}` : null, ROLE_LABEL[p.guild_role] ?? null].filter(Boolean).join(" · ") || "Guildmate"}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                    {st.mode ? <span className="chip">{st.mode}{st.points ? ` ${st.points}` : ""}</span> : null}
                    {st.heroic ? <span className="chip chip-fire">Heroic ×{st.heroic}</span> : null}
                    {st.role ? <span className="chip">{st.role}</span> : null}
                    {p.has_verified_youtube ? (
                      <span className="chip border-[#FF4E45]/40 bg-[#FF0000]/10 text-[#FF6B6B]">YouTube ✓</span>
                    ) : null}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="mx-auto max-w-7xl px-5 pb-16">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="h-display text-3xl" data-reveal="left">Squads &amp; tournament teams</h2>
          <Link href="/teams" className="text-sm text-ember">All teams →</Link>
        </div>
        {teams.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-stagger="">
            {teams.slice(0, 6).map((t) => (
              <Link key={t.id} href={`/teams#${t.id}`} className="card flex items-center gap-4 p-4 transition hover:border-ember/50">
                <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-panel-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {t.logo_url ? <img src={t.logo_url} alt="" className="size-full object-cover" /> : <Users className="size-6 text-ember" />}
                </div>
                <div className="min-w-0">
                  <div className="truncate font-display text-lg font-bold">{t.name}</div>
                  <div className="text-xs text-muted">{t.team_type} · {t.members} players</div>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <Empty title="No public teams yet" />
        )}
      </section>

      <section id="rules" className="mx-auto max-w-4xl scroll-mt-28 px-5 pb-24">
        <h2 className="h-display mb-5 text-3xl" data-reveal="left">Guild rules</h2>
        {rules.length ? (
          <div className="grid gap-3">
            {rules.map((r) => (
              <details key={r.id} className="card group p-0" open={r.pinned} data-reveal="up">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-semibold">
                  <span className="flex items-center gap-2">
                    {r.pinned ? <span className="chip chip-fire">Pinned</span> : null}
                    {r.title}
                  </span>
                  <span className="text-ember transition group-open:rotate-45">+</span>
                </summary>
                <div className="prose-pg px-5 pb-5">
                  <Markdown text={r.body} />
                  {r.media_url ? (
                    <a href={r.media_url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm mt-2">Download document</a>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        ) : (
          <Empty title="Rules coming soon">The guild leader will publish the rules here.</Empty>
        )}
      </section>
    </>
  );
}
