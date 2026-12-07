import { Bell, Monitor, Smartphone } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { PREF_KEYS, CATEGORIES } from "@/lib/notify";
import { DashHeader, Panel, EmptyNote, Tabs } from "@/components/dash/ui";
import { ActionButton, ActionForm, Toggle } from "@/components/dash/form";
import { PushButton } from "@/components/push-button";
import { clearRead, markAllRead, removePushDevice, savePrefs } from "@/app/actions/me";
import { fmtDateTime, timeAgo, cn } from "@/lib/utils";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ tab?: string; filter?: string }> }) {
  const { tab = "inbox", filter } = await searchParams;
  const { user: u } = await requireUser("/dashboard/notifications");
  const [notes, devices] = await Promise.all([
    sql<{ id: number; category: string; title: string; body: string; url: string | null; image: string | null; read_at: Date | null; created_at: Date }[]>`
      select id, category, title, body, url, image, read_at, created_at from notifications
      where user_id = ${u.id} ${filter === "unread" ? sql`and read_at is null` : sql``}
      order by created_at desc limit 100`,
    sql<{ id: string; user_agent: string | null; created_at: Date; last_success_at: Date | null; failures: number }[]>`
      select id, user_agent, created_at, last_success_at, failures from push_subscriptions where user_id = ${u.id} order by created_at desc`,
  ]);
  const unread = notes.filter((n) => !n.read_at).length;

  return (
    <div>
      <DashHeader eyebrow="Notification center" title="Notifications" desc="Live alerts, new uploads, guild news and more — on this site, as push notifications and on Discord." />
      <Tabs
        active={tab}
        items={[
          { key: "inbox", href: "/dashboard/notifications", label: "Inbox", count: unread },
          { key: "prefs", href: "/dashboard/notifications?tab=prefs", label: "Preferences" },
          { key: "devices", href: "/dashboard/notifications?tab=devices", label: "Devices", count: devices.length },
        ]}
      />

      {tab === "inbox" ? (
        <Panel
          actions={
            <div className="flex flex-wrap gap-2">
              <a href={filter === "unread" ? "/dashboard/notifications" : "/dashboard/notifications?filter=unread"} className="btn btn-ghost btn-sm">
                {filter === "unread" ? "Show all" : "Unread only"}
              </a>
              <ActionButton action={markAllRead}>Mark all read</ActionButton>
              <ActionButton action={clearRead} confirm="Delete all read notifications?">Clear read</ActionButton>
            </div>
          }
        >
          {notes.length ? (
            <ul className="divide-y divide-line">
              {notes.map((n) => (
                <li key={n.id}>
                  <a href={`/dashboard/notifications/open/${n.id}`} className={cn("flex gap-4 py-4 transition hover:bg-text/[0.03]", !n.read_at && "relative")}>
                    {!n.read_at ? <span className="absolute -left-3 top-6 size-2 rounded-full bg-ember" /> : null}
                    {n.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={n.image} alt="" className="h-14 w-24 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ember/10">
                        <Bell className="size-4 text-ember-2" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={cn("font-semibold", n.read_at && "text-muted")}>{n.title}</span>
                        <span className="chip">{CATEGORIES[n.category as keyof typeof CATEGORIES]?.label ?? n.category}</span>
                      </span>
                      {n.body ? <span className="mt-1 block text-sm text-muted">{n.body}</span> : null}
                      <span className="mt-1 block text-xs text-dim" title={fmtDateTime(n.created_at)}>{timeAgo(n.created_at)}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>{filter === "unread" ? "No unread notifications." : "Nothing here yet."}</EmptyNote>
          )}
        </Panel>
      ) : null}

      {tab === "prefs" ? (
        <Panel title="What should we notify you about?" desc="Applies to the website inbox, push notifications and Discord DMs. Security emails (OTP, password reset) are always sent.">
          <ActionForm action={savePrefs} submit="Save preferences">
            <div className="grid gap-3 sm:grid-cols-2">
              {PREF_KEYS.map((p) => (
                <Toggle key={p.key} name={p.key} label={p.label} defaultChecked={u.notification_prefs?.[p.key] ?? p.defaultOn} />
              ))}
            </div>
          </ActionForm>
        </Panel>
      ) : null}

      {tab === "devices" ? (
        <div className="space-y-4">
          <Panel title="This device" desc="Allow browser notifications to get instant alerts even when the site is closed. On iPhone, add the site to your Home Screen first.">
            <PushButton />
          </Panel>
          <Panel title="Registered devices">
            {devices.length ? (
              <ul className="divide-y divide-line">
                {devices.map((d) => {
                  const mobile = /android|iphone|ipad|mobile/i.test(d.user_agent ?? "");
                  const Icon = mobile ? Smartphone : Monitor;
                  return (
                    <li key={d.id} className="flex flex-wrap items-center gap-3 py-3">
                      <Icon className="size-5 text-muted" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm">{describeUa(d.user_agent)}</div>
                        <div className="text-xs text-dim">
                          Added {fmtDateTime(d.created_at)} · {d.last_success_at ? `last delivered ${timeAgo(d.last_success_at)}` : "no deliveries yet"}
                          {d.failures ? ` · ${d.failures} failures` : ""}
                        </div>
                      </div>
                      <ActionButton action={removePushDevice} fields={{ id: d.id }} className="btn btn-ghost btn-sm">Remove</ActionButton>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyNote>No devices yet.</EmptyNote>
            )}
          </Panel>
        </div>
      ) : null}
    </div>
  );
}

function describeUa(ua: string | null) {
  if (!ua) return "Unknown browser";
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return `${b}${os ? ` on ${os}` : ""}`;
}
