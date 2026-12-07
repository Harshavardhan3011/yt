import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { DashHeader, Panel, EmptyNote, Tabs, Avatar, StatusChip } from "@/components/dash/ui";
import { ActionForm } from "@/components/dash/form";
import { moderate, resolveReport } from "@/app/actions/engage";
import { fmtDateTime, timeAgo } from "@/lib/utils";

export default async function CommunityAdmin({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "pending" } = await searchParams;
  await requirePerm("community.moderate", "/dashboard/admin/community");
  const features = await getSetting("features");
  const [counts] = await sql<{ pending: number; reports: number; scheduled: number }[]>`
    select (select count(*)::int from posts where status = 'pending') as pending,
           (select count(*)::int from reports where status = 'open') as reports,
           (select count(*)::int from posts where status = 'scheduled') as scheduled`;
  const posts =
    tab === "pending" || tab === "recent" || tab === "scheduled"
      ? await sql<{ id: string; kind: string; body: string; media_urls: string[]; visibility: string; status: string; pinned: boolean; featured: boolean; created_at: Date; publish_at: Date | null; author: string | null; avatar: string | null }[]>`
          select p.id, p.kind, p.body, p.media_urls, p.visibility, p.status, p.pinned, p.featured, p.created_at, p.publish_at, u.display_name as author, u.avatar_url as avatar
          from posts p left join users u on u.id = p.author_id
          where ${tab === "pending" ? sql`p.status = 'pending'` : tab === "scheduled" ? sql`p.status = 'scheduled'` : sql`p.status in ('published','removed','rejected')`}
          order by p.created_at desc limit 60`
      : [];
  const reports =
    tab === "reports"
      ? await sql<{ id: string; target_type: string; target_id: string; reason: string; created_at: Date; reporter: string | null; preview: string | null }[]>`
          select r.id, r.target_type, r.target_id, r.reason, r.created_at, u.display_name as reporter,
                 case r.target_type when 'post' then (select body from posts where id::text = r.target_id) when 'comment' then (select body from comments where id::text = r.target_id) end as preview
          from reports r left join users u on u.id = r.reporter_id where r.status = 'open' order by r.created_at limit 100`
      : [];

  return (
    <div>
      <DashHeader eyebrow="Moderation" title="Community" desc={`Fan post approval is ${features.fan_posts_need_approval ? "ON" : "OFF"} (change it in Site settings).`} />
      <Tabs
        active={tab}
        items={[
          { key: "pending", label: "Awaiting approval", href: "?tab=pending", count: counts.pending },
          { key: "reports", label: "Reports", href: "?tab=reports", count: counts.reports },
          { key: "scheduled", label: "Scheduled", href: "?tab=scheduled", count: counts.scheduled },
          { key: "recent", label: "Recent posts", href: "?tab=recent" },
        ]}
      />
      {tab === "reports" ? (
        reports.length ? (
          <div className="space-y-3">
            {reports.map((r) => (
              <Panel key={r.id} title={`Reported ${r.target_type}`} desc={`by ${r.reporter ?? "?"} · ${timeAgo(r.created_at)}`}>
                <p className="text-sm"><b>Reason:</b> {r.reason}</p>
                {r.preview ? <blockquote className="mt-2 border-l-2 border-line-2 pl-3 text-sm text-muted">{r.preview.slice(0, 400)}</blockquote> : <p className="mt-2 text-xs text-dim">Content no longer exists.</p>}
                <ActionForm action={resolveReport} className="mt-3">
                  <input type="hidden" name="id" value={r.id} />
                  <div className="flex flex-wrap gap-2">
                    <button name="op" value="remove" className="btn btn-danger btn-sm">Remove content</button>
                    <button name="op" value="resolve" className="btn btn-ghost btn-sm">Resolve (keep)</button>
                    <button name="op" value="dismiss" className="btn btn-ghost btn-sm">Dismiss</button>
                  </div>
                </ActionForm>
              </Panel>
            ))}
          </div>
        ) : (
          <EmptyNote>No open reports. 🎉</EmptyNote>
        )
      ) : posts.length ? (
        <div className="space-y-3">
          {posts.map((p) => (
            <div key={p.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-3">
                <Avatar src={p.avatar} name={p.author ?? "?"} size={32} />
                <div className="flex-1 text-sm">
                  <b>{p.author ?? "Deleted user"}</b> <span className="text-muted">· {p.kind} · {p.visibility} · {fmtDateTime(p.created_at)}</span>
                  {p.status === "scheduled" && p.publish_at ? <span className="text-muted"> · goes live {fmtDateTime(p.publish_at)}</span> : null}
                </div>
                <StatusChip status={p.status} />
                {p.pinned ? <span className="chip chip-fire">pinned</span> : null}
                {p.featured ? <span className="chip chip-fire">featured</span> : null}
              </div>
              {p.body ? <p className="mt-3 whitespace-pre-wrap text-sm">{p.body.slice(0, 800)}</p> : null}
              {p.media_urls.length ? (
                <div className="mt-3 flex gap-2 overflow-x-auto">
                  {p.media_urls.map((m) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <a key={m} href={m} target="_blank" rel="noopener noreferrer"><img src={m} alt="" className="h-28 rounded-lg object-cover" /></a>
                  ))}
                </div>
              ) : null}
              <ActionForm action={moderate} className="mt-3">
                <input type="hidden" name="id" value={p.id} />
                <div className="flex flex-wrap gap-2">
                  {p.status === "pending" ? (
                    <>
                      <button name="op" value="approve" className="btn btn-fire btn-sm">Approve (+XP)</button>
                      <button name="op" value="reject" className="btn btn-ghost btn-sm">Reject</button>
                    </>
                  ) : null}
                  {p.status === "published" ? (
                    <>
                      <button name="op" value={p.pinned ? "unpin" : "pin"} className="btn btn-ghost btn-sm">{p.pinned ? "Unpin" : "Pin"}</button>
                      {!p.featured ? <button name="op" value="feature" className="btn btn-ghost btn-sm">Feature</button> : null}
                    </>
                  ) : null}
                  {p.status !== "removed" ? <button name="op" value="remove" className="btn btn-ghost btn-sm text-bad">Remove</button> : null}
                </div>
              </ActionForm>
            </div>
          ))}
        </div>
      ) : (
        <EmptyNote>Nothing here.</EmptyNote>
      )}
    </div>
  );
}
