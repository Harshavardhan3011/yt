import { contentByKind } from "@/lib/data";
import { cached } from "@/lib/cache";
import { PageHero } from "@/components/site/ui";

export const metadata = { title: "FAQ" };
export const dynamic = "force-dynamic";

const DEFAULTS = [
  { g: "Guild", q: "How do I join the guild?", a: "Fill in the Join Guild application with your Free Fire UID and details. Leaders review every application; you can track its status in your dashboard. If accepted, you receive a guildmate login." },
  { g: "Guild", q: "I'm a guildmate. How do I log in?", a: "Use the Guildmate login tab with your Free Fire UID and the temporary password your leader gave you. You must set your own password on first login." },
  { g: "Login", q: "I forgot my password.", a: "Use 'Forgot password'. Fans and guildmates with a linked email get a 6-digit code. Guildmates without an email can ask their guild leader to reset it." },
  { g: "Login", q: "What is 2FA and do I need it?", a: "Two-factor authentication adds a code from an authenticator app at login. It's required for owner, admins and guild leaders, and optional for everyone else. Save your recovery codes somewhere safe." },
  { g: "Notifications", q: "How do I get live alerts?", a: "Tap 'Enable notifications' and allow them in your browser. You'll get an alert the moment a stream starts — scheduled or not. Manage categories in Dashboard → Notifications." },
  { g: "Notifications", q: "Notifications on iPhone?", a: "On iPhone/iPad, first add the site to your Home Screen (Share → Add to Home Screen), open it from there, then enable notifications." },
  { g: "Notifications", q: "Will you email me announcements?", a: "No. Email is only used for security codes (verification, password reset, 2FA). Announcements arrive on the website, as web push, and on Discord." },
];

export default async function FaqPage() {
  const custom = await cached("content:faq", 30_000, () => contentByKind("faq"));
  const list = custom.length ? custom.map((f) => ({ g: f.data?.group ?? "General", q: f.title, a: f.body })) : DEFAULTS;
  const groups = [...new Set(list.map((x) => x.g))];
  return (
    <>
      <PageHero eyebrow="Help" title="FAQ" sub="Guild, login and notification help." />
      <section className="mx-auto max-w-4xl px-5 pb-24">
        {groups.map((g) => (
          <div key={g} className="mb-10">
            <h2 className="h-display mb-4 text-2xl text-ember-2">{g}</h2>
            <div className="grid gap-3">
              {list
                .filter((x) => x.g === g)
                .map((x, i) => (
                  <details key={i} className="card group p-0 open:border-ember/50" data-reveal="up">
                    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold">
                      {x.q}
                      <span className="grid size-7 shrink-0 place-items-center rounded-full border border-line-2 text-ember transition group-open:rotate-45">+</span>
                    </summary>
                    <p className="whitespace-pre-line px-5 pb-5 text-muted">{x.a}</p>
                  </details>
                ))}
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
