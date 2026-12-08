"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ArrowUpRight, Bell, LayoutDashboard, LogIn, Menu, X } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";
import { SocialLinks, type SocialEntry } from "@/components/site/social-links";

const PRIMARY = [
  { href: "/live", label: "Live" },
  { href: "/videos", label: "Videos" },
  { href: "/guild", label: "Guild" },
  { href: "/community", label: "Community" },
  { href: "/leaderboard", label: "Leaderboard" },
];

const ALL = [
  { group: "Watch", items: [["/live", "Live"], ["/videos", "Videos"], ["/shorts", "Shorts"], ["/playlists", "Playlists"], ["/schedule", "Schedule"]] },
  { group: "Guild", items: [["/guild", "Guild"], ["/guild/apply", "Join the guild"], ["/verify-uid", "Verify UID"], ["/teams", "Teams"], ["/leaderboard", "Leaderboard"], ["/achievements", "Achievements"]] },
  { group: "Community", items: [["/community", "Feed"], ["/polls", "Polls"], ["/gallery", "Gallery"], ["/giveaways", "Giveaways"], ["/tournaments", "Tournaments"], ["/scrims", "Scrims"]] },
  { group: "PAVANI", items: [["/about", "About"], ["/setup", "Gaming setup"], ["/contact", "Contact"], ["/faq", "FAQ"]] },
] as const;

export function SiteNav({
  live,
  avatar,
  user,
  unread,
  social = [],
}: {
  live: "live" | "upcoming" | "offline";
  avatar: string | null;
  user: { name: string; avatar: string | null } | null;
  unread: number;
  social?: SocialEntry[];
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    if (open) {
      window.__lenis?.stop();
      document.body.style.overflow = "hidden";
      gsap.set(el, { display: "block" });
      gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.35, ease: "power2.out" });
      gsap.fromTo(el.querySelectorAll("[data-menu-item]"), { y: 18, opacity: 0 }, { y: 0, opacity: 1, stagger: 0.02, delay: 0.08, duration: 0.55, ease: "expo.out" });
    } else {
      window.__lenis?.start();
      document.body.style.overflow = "";
      gsap.to(el, { opacity: 0, duration: 0.25, ease: "power2.in", onComplete: () => void gsap.set(el, { display: "none" }) });
    }
  }, [open]);

  return (
    <>
      <div className="fixed inset-x-0 top-0 z-[60] h-[2px] origin-left scale-x-0 bg-ember" data-progress="" />
      <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5 sm:pt-4">
        <div
          className={cn(
            "mx-auto flex h-14 max-w-6xl items-center gap-2 rounded-full border pl-2 pr-2 transition-[background-color,border-color,box-shadow] duration-500 sm:h-[60px] sm:pl-3",
            scrolled || open ? "glass border-line-2/80 shadow-[0_12px_40px_-18px_rgb(0_0_0/0.6)]" : "border-transparent",
          )}
        >
          <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-full pr-2" aria-label="PAVANI GAMING home">
            <span className="grid size-9 place-items-center overflow-hidden rounded-full bg-panel-2 ring-1 ring-line-2">
              {avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatar} alt="" className="size-full object-cover" />
              ) : (
                <span className="font-display text-sm font-bold text-ember">PG</span>
              )}
            </span>
            <span className="font-display text-[15px] font-bold tracking-tight">PAVANI GAMING</span>
          </Link>

          <nav className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-0.5 lg:flex" aria-label="Main">
            {PRIMARY.map((l) => {
              const active = pathname === l.href || pathname.startsWith(l.href + "/");
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[14px] font-medium transition-colors",
                    active ? "bg-panel-2 text-text" : "text-muted hover:text-text",
                  )}
                >
                  {l.href === "/live" && live === "live" ? <span className="live-dot text-blaze" /> : null}
                  {l.label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-1">
            {live === "live" ? (
              <Link href="/live" className="chip chip-live mr-1 hidden sm:inline-flex lg:hidden">
                <span className="live-dot" /> Live
              </Link>
            ) : null}
            <ThemeToggle />
            {user ? (
              <>
                <Link href="/dashboard/notifications" className="relative grid size-10 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-text" aria-label="Notifications">
                  <Bell className="size-[18px]" />
                  {unread > 0 ? <span className="absolute right-0.5 top-0.5 grid min-w-[18px] place-items-center rounded-full bg-blaze px-1 text-[10px] font-bold text-white">{unread > 99 ? "99+" : unread}</span> : null}
                </Link>
                <Link href="/dashboard" className="btn btn-solid btn-sm ml-1" aria-label="Dashboard">
                  <LayoutDashboard className="size-4" /> <span className="hidden sm:inline">Dashboard</span>
                </Link>
              </>
            ) : (
              <Link href="/login" className="btn btn-solid btn-sm ml-1">
                <LogIn className="size-4" /> Sign in
              </Link>
            )}
            <button
              onClick={() => setOpen((o) => !o)}
              className="relative z-[70] grid size-10 place-items-center rounded-full text-text transition hover:bg-panel-2 lg:hidden"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
            >
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
            <button
              onClick={() => setOpen((o) => !o)}
              className="ml-0.5 hidden h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-muted transition hover:bg-panel-2 hover:text-text lg:flex"
              aria-expanded={open}
            >
              {open ? <X className="size-4" /> : <Menu className="size-4" />} More
            </button>
          </div>
        </div>
      </header>

      <div ref={sheet} className="fixed inset-0 z-[45] hidden overflow-y-auto bg-void/95 backdrop-blur-2xl" style={{ opacity: 0 }}>
        <div className="mx-auto max-w-6xl px-6 pb-16 pt-28 sm:pt-32">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            {ALL.map((g) => (
              <div key={g.group}>
                <div className="mb-3 text-sm font-medium text-dim" data-menu-item="">
                  {g.group}
                </div>
                <ul>
                  {g.items.map(([href, label]) => {
                    const active = pathname === href;
                    return (
                      <li key={href} data-menu-item="">
                        <Link
                          href={href}
                          className={cn(
                            "group flex items-center justify-between py-1.5 font-display text-2xl font-semibold tracking-tight transition sm:text-[1.7rem]",
                            active ? "text-ember" : "text-text hover:text-ember",
                          )}
                        >
                          {label}
                          <ArrowUpRight className="size-5 opacity-0 transition group-hover:opacity-100" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-12 flex flex-wrap gap-3 border-t border-line pt-8" data-menu-item="">
            {user ? (
              <Link href="/dashboard" className="btn btn-solid">
                <LayoutDashboard className="size-4" /> My dashboard
              </Link>
            ) : (
              <>
                <Link href="/login" className="btn btn-solid">Sign in</Link>
                <Link href="/register" className="btn btn-ghost">Create fan account</Link>
              </>
            )}
            <Link href="/guild/apply" className="btn btn-ghost">Join the guild</Link>
            <SocialLinks links={social} className="sm:ml-auto" />
          </div>
        </div>
      </div>
    </>
  );
}
