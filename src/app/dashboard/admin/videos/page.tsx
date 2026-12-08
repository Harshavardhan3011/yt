import Link from "next/link";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getKv } from "@/lib/settings";
import { DashHeader, Panel, EmptyNote, Tabs } from "@/components/dash/ui";
import { ActionButton, ActionForm } from "@/components/dash/form";
import { syncYoutubeNow, updateVideo } from "@/app/actions/admin";
import { compact, fmtDateTime, timeAgo, ytThumb } from "@/lib/utils";

const KINDS = ["all", "video", "short", "replay", "live", "upcoming"];

export default async function VideosAdmin({ searchParams }: { searchParams: Promise<{ kind?: string; q?: string; hidden?: string }> }) {
  const sp = await searchParams;
  await requirePerm("content.manage", "/dashboard/admin/videos");
  const kind = KINDS.includes(sp.kind ?? "") ? sp.kind! : "all";
  const [rows, lastSync] = await Promise.all([
    sql<{ id: string; title: string; thumbnail: string | null; kind: string; views: number | null; published_at: Date | null; featured: boolean; hidden: boolean; categories: string[]; categories_locked: boolean }[]>`
      select id, title, thumbnail, kind, views, published_at, featured, hidden, categories, categories_locked from yt_videos
      where true ${kind !== "all" ? sql`and kind = ${kind}` : sql``} ${sp.q ? sql`and title ilike ${"%" + sp.q + "%"}` : sql``}
        ${sp.hidden === "1" ? sql`and hidden` : sql``}
      order by coalesce(published_at, scheduled_start) desc nulls last limit 80`,
    getKv<{ at: string; count: number }>("yt:last_sync"),
  ]);
  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube library" title="Videos" desc={`Synced automatically from YouTube. Last upload sync: ${lastSync?.at ? timeAgo(lastSync.at) : "never"}. Feature, hide or re-categorise videos here.`}>
        <ActionButton action={syncYoutubeNow} className="btn btn-fire btn-sm">Sync now</ActionButton>
      </DashHeader>
      <Tabs active={kind} items={KINDS.map((k) => ({ key: k, label: k === "all" ? "All" : k[0].toUpperCase() + k.slice(1), href: `?kind=${k}` }))} />
      <Panel
        actions={
          <form className="flex gap-2">
            <input type="hidden" name="kind" value={kind} />
            <input name="q" defaultValue={sp.q} placeholder="Search titles" className="input min-h-9 w-56 py-1.5 text-sm" />
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="hidden" value="1" defaultChecked={sp.hidden === "1"} className="check" /> hidden only</label>
            <button className="btn btn-ghost btn-sm">Search</button>
          </form>
        }
      >
        {rows.length ? (
          <ul className="divide-y divide-line">
            {rows.map((v) => (
              <li key={v.id} className="grid gap-3 py-3 md:grid-cols-[140px_1fr_auto] md:items-center">
                <Link href={`/videos/${v.id}`} target="_blank">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={ytThumb(v.thumbnail ?? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, "sm")} alt="" loading="lazy" className={`aspect-video w-full rounded-lg object-cover ${v.hidden ? "opacity-40" : ""}`} />
                </Link>
                <div className="min-w-0">
                  <div className="line-clamp-2 font-semibold">{v.title}</div>
                  <div className="text-xs text-muted">
                    <span className="">{v.kind}</span> · {compact(v.views)} views · {fmtDateTime(v.published_at)}
                  </div>
                </div>
                <ActionForm action={updateVideo} className="flex flex-wrap items-center gap-3" submit="Save" submitClass="btn btn-ghost btn-sm">
                  <input type="hidden" name="id" value={v.id} />
                  <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="featured" defaultChecked={v.featured} className="check" /> Featured</label>
                  <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="hidden" defaultChecked={v.hidden} className="check" /> Hidden</label>
                  <input name="categories" defaultValue={v.categories.join(", ")} placeholder="categories, comma separated" title={v.categories_locked ? "Manual categories (auto-tagging off)" : "Auto categories"} className="input min-h-9 w-56 py-1 text-xs" />
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote>No videos found.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
