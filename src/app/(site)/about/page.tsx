import Link from "next/link";
import { Briefcase, Mail, Mic, MonitorPlay, Sparkles, Trophy } from "lucide-react";
import { getChannel } from "@/lib/youtube";
import { getSettings } from "@/lib/settings";
import { contentByKind } from "@/lib/data";
import { cached } from "@/lib/cache";
import { PageHero, StatTile } from "@/components/site/ui";
import { Split } from "@/components/site/split";
import { SocialIcon } from "@/components/site/social-icon";
import { fmtDate } from "@/lib/utils";

export const metadata = { title: "About PAVANI GAMING" };
export const dynamic = "force-dynamic";

export default async function AboutPage() {
  const [ch, s, milestones, achievements, sponsors] = await Promise.all([
    getChannel(),
    getSettings(["creator", "social"]),
    cached("content:milestone", 30_000, () => contentByKind("milestone")),
    cached("content:achievement", 30_000, () => contentByKind("achievement")),
    cached("content:sponsor", 30_000, () => contentByKind("sponsor")),
  ]);
  const c = s.creator ?? ({} as any);
  const social = Object.entries(s.social ?? {}).filter(([, v]) => v);
  const blocks = [
    { icon: Sparkles, title: "Introduction", text: c.intro || ch?.description },
    { icon: Trophy, title: "Gaming journey", text: c.journey },
    { icon: MonitorPlay, title: "Free Fire gameplay", text: c.gameplay },
    { icon: Mic, title: "Streaming journey", text: c.streaming_journey },
  ].filter((b) => b.text);

  return (
    <>
      <PageHero eyebrow="The creator" title={ch?.title ?? "PAVANI GAMING"} sub={c.tagline || "Free Fire creator, streamer and guild leader."}>
        <div className="flex flex-wrap gap-2">
          {social.map(([k, v]) => (
            <a key={k} href={v} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm capitalize">
              <SocialIcon name={k} className="size-4" /> {k}
            </a>
          ))}
        </div>
      </PageHero>

      <section className="mx-auto max-w-7xl px-5 pb-16">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-stagger="">
          <StatTile label="Subscribers" value={ch?.subscribers} format="compact" />
          <StatTile label="Total views" value={ch?.views} format="compact" />
          <StatTile label="Videos" value={ch?.videos} />
          <div className="hud border border-line bg-panel/80 p-5">
            <div className="text-xs font-semibold text-muted">Channel since</div>
            <div className="mt-3 font-display text-3xl font-bold">{ch?.publishedAt ? fmtDate(ch.publishedAt) : "—"}</div>
          </div>
        </div>
      </section>

      {blocks.length ? (
        <section className="mx-auto max-w-7xl px-5 pb-20">
          <div className="grid gap-5 md:grid-cols-2">
            {blocks.map((b, i) => (
              <article key={b.title} className="hud border border-line bg-panel p-7" data-reveal={i % 2 ? "right" : "left"}>
                <b.icon className="size-7 text-ember" />
                <h2 className="mt-4 font-display text-2xl font-bold">{b.title}</h2>
                <p className="mt-3 whitespace-pre-line leading-relaxed text-muted">{b.text}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {c.categories?.length ? (
        <section className="mx-auto max-w-7xl px-5 pb-20">
          <Split as="h2" text="Content categories" className="h-display mb-6 text-4xl" />
          <div className="flex flex-wrap gap-3" data-stagger="">
            {c.categories.map((x: string) => (
              <span key={x} className="hud-sm border border-ember/40 bg-ember/10 px-5 py-3 font-display font-bold">{x}</span>
            ))}
          </div>
        </section>
      ) : null}

      {milestones.length ? (
        <section className="mx-auto max-w-5xl px-5 pb-20">
          <Split as="h2" text="Channel milestones" className="h-display mb-8 text-4xl" />
          <ol className="relative border-l-2 border-ember/40 pl-8">
            {milestones.map((m) => (
              <li key={m.id} className="relative mb-8" data-reveal="left">
                <span className="absolute -left-[41px] top-1 size-4 rounded-full border-[3px] border-ember bg-void" />
                <div className="font-mono text-xs text-ember-2">{m.data?.date ? fmtDate(m.data.date) : ""}</div>
                <div className="font-display text-xl font-bold">{m.title}</div>
                {m.body ? <p className="mt-1 text-muted">{m.body}</p> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {achievements.filter((a) => (a.data?.scope ?? "creator") === "creator").length ? (
        <section className="mx-auto max-w-7xl px-5 pb-20">
          <Split as="h2" text="Gaming achievements" className="h-display mb-8 text-4xl" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-stagger="">
            {achievements
              .filter((a) => (a.data?.scope ?? "creator") === "creator")
              .map((a) => (
                <div key={a.id} className="card p-5">
                  <Trophy className="size-6 text-gold" />
                  <div className="mt-3 font-display text-lg font-bold">{a.title}</div>
                  {a.body ? <p className="mt-1 text-sm text-muted">{a.body}</p> : null}
                </div>
              ))}
          </div>
        </section>
      ) : null}

      <section className="mx-auto max-w-7xl px-5 pb-24">
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="card p-6" data-reveal="up">
            <MonitorPlay className="size-6 text-ember" />
            <h3 className="mt-3 font-display text-xl font-bold">Gaming &amp; streaming setup</h3>
            <p className="mt-2 text-sm text-muted">PC, mobile, accessories and streaming gear.</p>
            <Link href="/setup" className="btn btn-ghost btn-sm mt-4">See the setup</Link>
          </div>
          <div className="card p-6" data-reveal="up" data-delay="0.1">
            <Briefcase className="size-6 text-ember" />
            <h3 className="mt-3 font-display text-xl font-bold">Collaborations &amp; sponsorships</h3>
            <p className="mt-2 whitespace-pre-line text-sm text-muted">{c.collab_info || c.sponsor_info || "Brand deals, collaborations and sponsorship enquiries are welcome."}</p>
            <Link href="/contact?kind=sponsorship" className="btn btn-fire btn-sm mt-4">Work with PAVANI</Link>
          </div>
          <div className="card p-6" data-reveal="up" data-delay="0.2">
            <Mail className="size-6 text-ember" />
            <h3 className="mt-3 font-display text-xl font-bold">Contact</h3>
            <p className="mt-2 text-sm text-muted">{c.business_email ? <a className="text-ember-2 underline" href={`mailto:${c.business_email}`}>{c.business_email}</a> : "Use the contact form for any enquiry."}</p>
            <Link href="/contact" className="btn btn-ghost btn-sm mt-4">Contact form</Link>
          </div>
        </div>
        {sponsors.length ? (
          <div className="mt-12">
            <div className="eyebrow mb-4">Partners &amp; sponsors</div>
            <div className="flex flex-wrap items-center gap-6">
              {sponsors.map((sp) => (
                <a key={sp.id} href={sp.data?.url || "#"} target="_blank" rel="noopener noreferrer" className="card flex items-center gap-3 px-5 py-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {sp.media_url ? <img src={sp.media_url} alt="" className="h-8 w-auto" /> : null}
                  <span className="font-semibold">{sp.title}</span>
                </a>
              ))}
            </div>
          </div>
        ) : null}
      </section>
    </>
  );
}
