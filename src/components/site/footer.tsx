import Link from "next/link";
import { PushButton } from "@/components/push-button";
import { SocialIcon } from "@/components/site/social-icon";
import { ThemeToggle } from "@/components/theme-toggle";

const COLS = [
  { h: "Watch", l: [["/live", "Live"], ["/videos", "Videos"], ["/shorts", "Shorts"], ["/playlists", "Playlists"], ["/schedule", "Schedule"]] },
  { h: "Guild", l: [["/guild", "Guild"], ["/guild/apply", "Apply"], ["/teams", "Teams"], ["/leaderboard", "Leaderboard"], ["/achievements", "Achievements"]] },
  { h: "Community", l: [["/community", "Feed"], ["/polls", "Polls"], ["/gallery", "Gallery"], ["/giveaways", "Giveaways"], ["/tournaments", "Tournaments"]] },
  { h: "PAVANI", l: [["/about", "About"], ["/setup", "Setup"], ["/contact", "Contact"], ["/faq", "FAQ"], ["/privacy", "Privacy"], ["/terms", "Terms"]] },
] as const;

export function SiteFooter({ social, channelTitle, avatar }: { social: Record<string, string>; channelTitle: string; avatar: string | null }) {
  const links = Object.entries(social ?? {}).filter(([, v]) => !!v);
  return (
    <footer className="relative overflow-hidden border-t border-line">
      <div className="mx-auto max-w-6xl px-5 pt-16 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-[1.2fr_2fr]">
          <div>
            <div className="flex items-center gap-3">
              {avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatar} alt="" className="size-10 rounded-full ring-1 ring-line-2" />
              ) : null}
              <div className="font-display text-lg font-bold tracking-tight">{channelTitle}</div>
            </div>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted">Telugu Free Fire streams, a real guild and a community that plays along. Every number here is synced live from YouTube.</p>
            {links.length ? (
              <div className="mt-6 flex flex-wrap gap-1.5">
                {links.map(([k, v]) => (
                  <a key={k} href={v} target="_blank" rel="noopener noreferrer" className="grid size-10 place-items-center rounded-full border border-line-2 text-muted transition hover:border-text/40 hover:text-text" aria-label={k}>
                    <SocialIcon name={k} />
                  </a>
                ))}
              </div>
            ) : null}
            <div className="mt-6 flex items-center gap-2">
              <PushButton compact />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            {COLS.map((c) => (
              <div key={c.h}>
                <div className="mb-4 text-sm font-medium text-dim">{c.h}</div>
                <ul className="space-y-2.5 text-[15px]">
                  {c.l.map(([href, label]) => (
                    <li key={href}>
                      <Link href={href} className="text-muted transition hover:text-text">
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-16 flex flex-wrap items-center justify-between gap-3 border-t border-line py-6 text-xs text-dim">
          <span>
            © {new Date().getFullYear()} {channelTitle}. Free Fire is a trademark of Garena; this is an independent creator website.
          </span>
          <span className="flex items-center gap-2">
            Theme <ThemeToggle className="size-8" />
          </span>
        </div>
      </div>
      <div
        aria-hidden
        className="pointer-events-none select-none px-3 pb-[env(safe-area-inset-bottom)] text-center font-display text-[clamp(2.6rem,12.2vw,12.5rem)] font-extrabold leading-[0.78] tracking-[-0.05em] text-transparent [background:linear-gradient(180deg,color-mix(in_oklab,var(--color-text)_12%,transparent),transparent_85%)] [-webkit-background-clip:text] [background-clip:text]"
      >
        PAVANI GAMING
      </div>
    </footer>
  );
}
