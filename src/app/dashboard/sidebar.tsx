"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import {
  Award,
  Bell,
  Bookmark,
  Bot,
  Calendar,
  CalendarClock,
  Castle,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Contact,
  Crosshair,
  DollarSign,
  FilePen,
  FileText,
  Gift,
  Home,
  Inbox,
  Key,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  MessageSquare,
  Plug,
  Radio,
  Scan,
  Scroll,
  Search,
  Settings,
  Share2,
  Shield,
  Sparkles,
  SquarePlay,
  Swords,
  Trophy,
  User,
  Users,
  UsersRound,
  Vote,
  X,
} from "lucide-react";
import type { NavGroup } from "@/lib/dash-nav";
import type { RoleDisplayMeta } from "@/lib/auth/roles";
import { logoutAction } from "@/app/actions/auth";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "layout-dashboard": LayoutDashboard,
  bell: Bell,
  trophy: Trophy,
  award: Award,
  bookmark: Bookmark,
  "file-text": FileText,
  user: User,
  shield: Shield,
  castle: Castle,
  crosshair: Crosshair,
  users: Users,
  contact: Contact,
  inbox: Inbox,
  swords: Swords,
  "clipboard-check": ClipboardCheck,
  scroll: Scroll,
  chart: ChartColumn,
  "file-pen": FilePen,
  youtube: SquarePlay,
  "users-round": UsersRound,
  key: Key,
  "message-square": MessageSquare,
  vote: Vote,
  bot: Bot,
  share: Share2,
  sparkles: Sparkles,
  gift: Gift,
  calendar: Calendar,
  megaphone: Megaphone,
  mail: Mail,
  plug: Plug,
  scan: Scan,
  settings: Settings,
  lightbulb: Lightbulb,
  "calendar-clock": CalendarClock,
  dollar: DollarSign,
  radio: Radio,
};

const ROLE_CHIP_STYLE: Record<RoleDisplayMeta["tone"], string> = {
  owner: "border-ember/50 bg-ember/15 text-ember-2",
  admin: "border-warn/45 bg-warn/10 text-warn",
  mod: "border-ok/45 bg-ok/10 text-ok",
  guild: "border-line-2 bg-panel-2 text-text",
  fan: "border-line bg-panel-2 text-muted",
};

type SidebarProps = {
  groups: NavGroup[];
  user: { name: string; avatar: string | null };
  unread: number;
  roleLabel: string;
  roleTone?: RoleDisplayMeta["tone"];
};

function SidebarInner({ groups, user, unread, roleLabel, roleTone = "fan" }: SidebarProps) {
  const path = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const g of groups) {
      init[g.id] = g.defaultOpen === false;
    }
    return init;
  });

  useEffect(() => setOpen(false), [path, searchParams]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const currentSearch = searchParams.toString();
  const active = (href: string) => {
    const cleanPath = href.split("#")[0];
    const [base, qs] = cleanPath.split("?");
    if (base === "/dashboard") return path === "/dashboard";
    if (qs) {
      if (path !== base) return false;
      const wanted = new URLSearchParams(qs);
      for (const [k, v] of wanted.entries()) {
        if (searchParams.get(k) !== v) return false;
      }
      return true;
    }
    if (path === base && currentSearch && groups.some((g) => g.items.some((i) => i.href.startsWith(base + "?") && activeQueryMatch(i.href)))) {
      return false;
    }
    return path === base || path.startsWith(base + "/");
  };

  function activeQueryMatch(href: string) {
    const [base, qs] = href.split("#")[0].split("?");
    if (path !== base || !qs) return false;
    const wanted = new URLSearchParams(qs);
    for (const [k, v] of wanted.entries()) {
      if (searchParams.get(k) !== v) return false;
    }
    return true;
  }

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (i) => i.label.toLowerCase().includes(q) || g.title.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [groups, query]);

  const toggleGroup = (id: string) => setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));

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

      <div className="px-3 pb-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-dim" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Quick jump..."
            aria-label="Search dashboard navigation"
            className="w-full rounded-full border border-line bg-panel px-8 py-1.5 text-xs text-text placeholder:text-dim focus:border-ember focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-dim hover:text-text"
              aria-label="Clear search"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="thin-scroll flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 pb-6 pt-1">
        {filteredGroups.map((g) => {
          const hasActiveChild = g.items.some((it) => active(it.href));
          const isExpanded = query.trim().length > 0 || hasActiveChild || !collapsed[g.id];
          return (
            <div key={g.id} className="space-y-0.5">
              <button
                type="button"
                onClick={() => toggleGroup(g.id)}
                className="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-dim transition hover:text-text"
              >
                <span>{g.title}</span>
                {isExpanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
              </button>
              {isExpanded ? (
                <ul className="space-y-0.5">
                  {g.items.map((it) => {
                    const Icon = ICONS[it.icon] ?? LayoutDashboard;
                    const on = active(it.href);
                    return (
                      <li key={it.href + it.label}>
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
                            <span
                              className={cn(
                                "ml-auto rounded-full px-1.5 text-[0.68rem] font-bold",
                                on ? "bg-void text-text" : "bg-ember text-[var(--pg-on-ember)]",
                              )}
                            >
                              {unread > 99 ? "99+" : unread}
                            </span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          );
        })}
        {!filteredGroups.length ? (
          <div className="px-3 py-6 text-center text-xs text-muted">No navigation item matches “{query}”.</div>
        ) : null}
      </div>

      <div className="p-3">
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-panel p-2.5">
          {user.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={user.avatar} alt="" className="size-9 rounded-full object-cover" />
          ) : (
            <span className="grid size-9 place-items-center rounded-full bg-ember font-display font-bold text-[var(--pg-on-ember)]">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{user.name}</div>
            <span className={cn("mt-0.5 inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold", ROLE_CHIP_STYLE[roleTone])}>
              {roleLabel}
            </span>
          </div>
          <form action={logoutAction}>
            <button
              className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-bad"
              aria-label="Log out"
              title="Log out"
            >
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
        <button
          onClick={() => setOpen(true)}
          className="grid size-10 place-items-center rounded-full border border-line-2"
          aria-label="Open menu"
        >
          <Menu className="size-5" />
        </button>
        <span className="font-display text-[15px] font-bold tracking-tight">Dashboard</span>
        <div className="flex gap-2">
          <ThemeToggle />
          <Link href="/dashboard/notifications" className="relative grid size-10 place-items-center rounded-full border border-line-2" aria-label="Notifications">
            <Bell className="size-4" />
            {unread > 0 ? (
              <span className="absolute -right-1 -top-1 size-4 rounded-full bg-ember text-center text-[0.6rem] font-bold leading-4 text-[var(--pg-on-ember)]">
                {unread > 9 ? "9+" : unread}
              </span>
            ) : null}
          </Link>
        </div>
      </header>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[17.5rem] border-r border-line bg-ink lg:block">{nav}</aside>
      <div className={cn("fixed inset-0 z-50 lg:hidden", open ? "pointer-events-auto" : "pointer-events-none")}>
        <div
          className={cn("absolute inset-0 bg-black/50 transition-opacity", open ? "opacity-100" : "opacity-0")}
          onClick={() => setOpen(false)}
        />
        <div
          className={cn(
            "absolute inset-y-2 left-2 w-[86%] max-w-80 overflow-hidden rounded-[24px] border border-line bg-ink shadow-2xl transition-transform duration-300",
            open ? "translate-x-0" : "-translate-x-[110%]",
          )}
        >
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

export function Sidebar(props: SidebarProps) {
  return (
    <Suspense fallback={<aside className="fixed inset-y-0 left-0 z-30 hidden w-[17.5rem] border-r border-line bg-ink lg:block" />}>
      <SidebarInner {...props} />
    </Suspense>
  );
}
