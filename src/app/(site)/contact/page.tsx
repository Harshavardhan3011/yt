import { Mail } from "lucide-react";
import { getSetting } from "@/lib/settings";
import { PageHero } from "@/components/site/ui";
import { ContactForm } from "./form";

export const metadata = { title: "Contact" };
export const dynamic = "force-dynamic";

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const creator = await getSetting("creator");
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
              <Mail className="size-5 text-ember" /> {creator.business_email}
            </a>
          ) : null}
        </div>
        <div data-reveal="right">
          <ContactForm initialKind={kind === "sponsorship" || kind === "collaboration" ? kind : "general"} />
        </div>
      </section>
    </>
  );
}
