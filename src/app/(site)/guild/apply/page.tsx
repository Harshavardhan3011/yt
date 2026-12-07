import Link from "next/link";
import { getSettings } from "@/lib/settings";
import { getSession } from "@/lib/auth/session";
import { PageHero } from "@/components/site/ui";
import { ApplyForm } from "./form";

export const metadata = { title: "Join the Guild" };
export const dynamic = "force-dynamic";

export default async function ApplyPage() {
  const [s, session] = await Promise.all([getSettings(["features", "guild", "recruitment"]), getSession()]);
  const open = s.features.recruitment && s.guild.recruitment_open;
  return (
    <>
      <PageHero eyebrow="Recruitment" title="Join the guild" sub="Tell us about your game. Leaders review every application — you can track the status anytime." />
      <section className="mx-auto max-w-4xl px-5 pb-24">
        {!open ? (
          <div className="card p-8 text-center">
            <div className="font-display text-2xl font-bold">Recruitment is closed</div>
            <p className="mt-2 text-muted">Turn on notifications to know when slots open again.</p>
          </div>
        ) : (
          <>
            {!session ? (
              <div className="card mb-6 flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <span className="text-muted">Tip: <b className="text-text">log in or create a fan account</b> first to track your application in your dashboard and get push updates.</span>
                <Link href="/login?next=/guild/apply" className="btn btn-ghost btn-sm">Login</Link>
              </div>
            ) : null}
            <ApplyForm
              roles={s.recruitment.roles}
              styles={s.recruitment.play_styles}
              ranks={s.recruitment.ranks}
              screenshot={s.features.application_screenshot}
              requirements={s.guild.requirements ?? []}
              defaultEmail={session?.user.email ?? ""}
              defaultName={session?.user.display_name ?? ""}
            />
          </>
        )}
      </section>
    </>
  );
}
