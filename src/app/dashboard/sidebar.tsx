"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Bell, Bookmark, Calendar, Castle, ChartColumn, ClipboardCheck, Contact, Crosshair, FilePen, FileText, Gift, Inbox, Key, LayoutDashboard,
  LogOut, Mail, Megaphone, Menu, MessageSquare, Plug, Scan, Scroll, Settings, Shield, Sparkles, Swords, Trophy, User, Users, UsersRound, Vote, X, SquarePlay, Home, Bot, Share2, Lightbulb, CalendarClock,
} from "lucide-react";
import type { NavGroup } from "@/lib/dash-nav";
import { logoutAction } from "@/app/actions/auth";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "layout-dashboard": LayoutDashboard, bell: Bell, trophy: Trophy, bookmark: Bookmark, "file-text": FileText, user: User, shield: Shield,
  castle: Castle, crosshair: Crosshair, users: Users, contact: Contact, inbox: Inbox, swords: Swords, "clipboard-check": ClipboardCheck,
  scroll: Scroll, chart: ChartColumn, "file-pen": FilePen, youtube: SquarePlay, "users-round": UsersRound, key: Key, "message-square": MessageSquare,
  vote: Vote, bot: Bot, share: Share2, sparkles: Sparkles, gift: Gift, calendar: Calendar, megaphone: Megaphone, mail: Mail, plug: Plug, scan: Scan, settings: Settings,
  lightbulb: Lightbulb, "calendar-clock": CalendarClock,
};

export function Sidebar({ groups, user, unread, roleLabel }: { groups: NavGroup[]; user: { name: string; avatar: string | null }; unread: number; roleLabel: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const active = (href: string) => (href === "/dashboard" ? path === href : path === href || path.startsWith(href + "/"));

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-4 py-4">
        <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-full py-1 pl-1 pr-3 transition hover:bg-panel-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/api/brand/icon?size=64" alt="" className="size-8 rounded-full" />
          <span className="truncate font-display text-[15px] font-bold tracking-tight">PAVANI GAMING</span>
        </Link>
        <ThemeToggle className="hidden lg:grid" />
      </div>
      <div className="thin-scroll flex-1 space-y-6 overflow-y-auto overscroll-contain px-3 pb-6 pt-2">
        {groups.map((g) => (
          <div key={g.title}>
            <div className="px-3 pb-1.5 text-xs font-medium text-dim">{g.title}</div>
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const Icon = ICONS[it.icon] ?? LayoutDashboard;
                const on = active(it.href);
                return (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      aria-current={on ? "page" : undefined}
                      className={cn(
                        "group flex items-center gap-3 rounded-full px-3 py-2 text-sm font-medium transition",
                        on ? "bg-text text-void" : "text-muted hover:bg-panel-2 hover:text-text",
                      )}
                    >
                      <Icon className={cn("size-4 shrink-0", on ? "text-void" : "text-dim group-hover:text-text")} />
                      <span className="truncate">{it.label}</span>
                      {it.href === "/dashboard/notifications" && unread > 0 ? (
                        <span className={cn("ml-auto rounded-full px-1.5 text-[0.68rem] font-bold", on ? "bg-void text-text" : "bg-ember text-[var(--pg-on-ember)]")}>{unread > 99 ? "99+" : unread}</span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className="p-3">
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-panel p-2">
          {user.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={user.avatar} alt="" className="size-9 rounded-full object-cover" />
          ) : (
            <span className="grid size-9 place-items-center rounded-full bg-ember font-display font-bold text-[var(--pg-on-ember)]">{user.name.slice(0, 1).toUpperCase()}</span>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{user.name}</div>
            <div className="truncate text-xs text-muted">{roleLabel}</div>
          </div>
          <form action={logoutAction}>
            <button className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-bad" aria-label="Log out" title="Log out">
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </nav>
  );

  return (
    <>
      <header className="glass sticky top-0 z-40 flex items-center justify-between border-b border-line px-4 py-3 lg:hidden">
        <button onClick={() => setOpen(true)} className="grid size-10 place-items-center rounded-full border border-line-2" aria-label="Open menu">
          <Menu className="size-5" />
        </button>
        <span className="font-display text-[15px] font-bold tracking-tight">Dashboard</span>
        <div className="flex gap-2">
          <ThemeToggle />
          <Link href="/dashboard/notifications" className="relative grid size-10 place-items-center rounded-full border border-line-2" aria-label="Notifications">
            <Bell className="size-4" />
            {unread > 0 ? <span className="absolute -right-1 -top-1 size-4 rounded-full bg-ember text-center text-[0.6rem] font-bold leading-4 text-[var(--pg-on-ember)]">{unread > 9 ? "9+" : unread}</span> : null}
          </Link>
        </div>
      </header>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[17.5rem] border-r border-line bg-ink lg:block">{nav}</aside>
      <div className={cn("fixed inset-0 z-50 lg:hidden", open ? "pointer-events-auto" : "pointer-events-none")}>
        <div className={cn("absolute inset-0 bg-black/50 transition-opacity", open ? "opacity-100" : "opacity-0")} onClick={() => setOpen(false)} />
        <div className={cn("absolute inset-y-2 left-2 w-[86%] max-w-80 overflow-hidden rounded-[24px] border border-line bg-ink shadow-2xl transition-transform duration-300", open ? "translate-x-0" : "-translate-x-[110%]")}>
          <div className="absolute right-3 top-4 z-10 flex gap-1">
            <Link href="/" className="grid size-9 place-items-center rounded-full text-muted hover:bg-panel-2" aria-label="Website">
              <Home className="size-4" />
            </Link>
            <button onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-full text-muted hover:bg-panel-2" aria-label="Close menu">
              <X className="size-5" />
            </button>
          </div>
          {nav}
        </div>
      </div>
    </>
  );
}
