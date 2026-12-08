import { Mail } from "lucide-react";
import { getSetting } from "@/lib/settings";
import { getSocial, socialEntries } from "@/lib/social";
import { SocialLinks } from "@/components/site/social-links";
import { PageHero } from "@/components/site/ui";
import { ContactForm } from "./form";

export const metadata = { title: "Contact" };
export const dynamic = "force-dynamic";

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const [creator, social] = await Promise.all([getSetting("creator"), getSocial()]);
  return (
    <>
      <PageHero eyebrow="Get in touch" title="Contact" sub="General enquiries, collaborations and sponsorships." />
      <section className="mx-auto grid max-w-6xl gap-8 px-5 pb-24 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-4" data-reveal="left">
          {[
            { k: "General", d: "Questions about the channel, website or community." },
            { k: "Collaborations", d: "Creator collabs, joint streams and events." },
            { k: "Sponsorships", d: "Brand partnerships and promotions." + (creator?.sponsor_info ? `\n${creator.sponsor_info}` : "") },
          ].map((x) => (
            <div key={x.k} className="card p-5">
              <div className="font-display text-lg font-bold">{x.k}</div>
              <p className="mt-1 whitespace-pre-line text-sm text-muted">{x.d}</p>
            </div>
          ))}
          {creator?.business_email ? (
            <a href={`mailto:${creator.business_email}`} className="card flex items-center gap-3 p-5 text-sm">
              <Mail className="size-5 shrink-0 text-ember" /> <span className="min-w-0 break-all">{creator.business_email}</span>
            </a>
          ) : null}
          {socialEntries(social).length ? (
            <div className="pt-2">
              <div className="mb-3 text-sm font-semibold text-muted">Follow &amp; join</div>
              <SocialLinks variant="cards" links={socialEntries(social)} handles={{ instagram: social.instagram_handle }} className="sm:grid-cols-1" />
            </div>
          ) : null}
        </div>
        <div data-reveal="right">
          <ContactForm initialKind={kind === "sponsorship" || kind === "collaboration" ? kind : "general"} />
        </div>
      </section>
    </>
  );
}
