import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import type { ContentItem } from "@/lib/data";
import { DashHeader, Panel, EmptyNote, Tabs } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field, Toggle } from "@/components/dash/form";
import { deleteGuildContent, saveGuildContent, saveGuildInfo } from "@/app/actions/guild";
import { fmtDate } from "@/lib/utils";

const KINDS = [
  { key: "rule", label: "Rules", perm: ["guild.rules", "guild.manage", "content.manage"], hint: "Guild rules members must read & accept. Markdown supported; you can attach a PDF." },
  { key: "resource", label: "Resources & docs", perm: ["guild.rules", "guild.announce", "guild.manage", "content.manage"], hint: "Strategy guides, map notes, documents or links for guildmates." },
  { key: "announcement", label: "Announcements", perm: ["guild.announce", "guild.manage", "content.manage"], hint: "Guild-wide or squad-only announcements. Tick “notify” to alert members." },
];

export default async function GuildContentPage({ searchParams }: { searchParams: Promise<{ tab?: string; edit?: string }> }) {
  const sp = await searchParams;
  const s = await requirePerm(["guild.rules", "guild.announce", "guild.manage", "content.manage"], "/dashboard/manage/guild");
  const u = s.user;
  const kinds = KINDS.filter((k) => k.perm.some((p) => can(u, p)));
  const showInfo = can(u, "guild.manage") || can(u, "site.settings");
  const tab = sp.tab === "info" && showInfo ? "info" : kinds.find((k) => k.key === sp.tab)?.key ?? kinds[0]?.key ?? "info";
  const kind = KINDS.find((k) => k.key === tab);
  const [items, teams, guild] = await Promise.all([
    kind
      ? sql<(ContentItem & { accepted: number })[]>`
          select c.*, (select count(*)::int from rule_acceptances r where r.item_id = c.id) as accepted
          from content_items c where c.kind = ${kind.key} order by c.pinned desc, c.sort, c.created_at desc`
      : Promise.resolve([]),
    sql<{ id: string; name: string }[]>`select id, name from teams where active order by name`,
    getSetting("guild"),
  ]);
  const editing = items.find((i) => i.id === sp.edit);
  const memberCount = (await sql<{ n: number }[]>`select count(distinct user_id)::int as n from user_roles where role_key in ('guild_member','squad_leader','team_manager','co_leader','guild_leader')`)[0].n;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Guild leadership" title="Rules, docs & news" desc="Everything here can be added or updated any time — no rebuild needed." />
      <Tabs
        active={tab}
        items={[
          ...kinds.map((k) => ({ key: k.key, label: k.label, href: `?tab=${k.key}` })),
          ...(showInfo ? [{ key: "info", label: "Guild info", href: "?tab=info" }] : []),
        ]}
      />

      {kind ? (
        <>
          <Panel title={editing ? `Edit: ${editing.title}` : `New ${kind.label.toLowerCase().replace(/s$/, "").replace(/ & docs$/, "")}`} desc={kind.hint}>
            <ActionForm key={editing?.id ?? "new"} action={saveGuildContent} submit={editing ? "Save changes" : "Publish"} resetOnSuccess={!editing}>
              <input type="hidden" name="kind" value={kind.key} />
              {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Title" className="sm:col-span-2"><input name="title" required defaultValue={editing?.title} className="input" /></Field>
                <Field label="Audience">
                  <select name="visibility" defaultValue={editing?.visibility ?? "guild"} className="select">
                    <option value="guild">All guildmates</option>
                    <option value="team">One squad / team</option>
                    <option value="public">Public website</option>
                  </select>
                </Field>
              </div>
              <Field label="Team (when audience is one team)">
                <select name="team_id" defaultValue={editing?.team_id ?? ""} className="select">
                  <option value="">—</option>
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </Field>
              <Field label="Content (Markdown)"><textarea name="body" defaultValue={editing?.body} className="textarea min-h-40 font-mono text-sm" /></Field>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Attach file (PDF / image)"><input type="file" name="file" accept="application/pdf,image/*,video/mp4" className="text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-ember file:px-3 file:py-1.5 file:font-semibold file:text-black" /></Field>
                <Field label="External link"><input name="url" type="url" defaultValue={(editing?.data?.url as string) ?? ""} className="input" /></Field>
                <Field label="Sort order"><input name="sort" type="number" defaultValue={editing?.sort ?? 0} className="input" /></Field>
              </div>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" name="pinned" defaultChecked={editing?.pinned} className="check" /> Pin to top</label>
                {editing?.media_url ? <label className="flex items-center gap-2"><input type="checkbox" name="remove_file" className="check" /> Remove attached file</label> : null}
                <label className="flex items-center gap-2"><input type="checkbox" name="notify" defaultChecked={!editing && kind.key === "announcement"} className="check" /> Notify members (site, push, Discord)</label>
              </div>
            </ActionForm>
          </Panel>

          <Panel title={`Published ${kind.label.toLowerCase()}`}>
            {items.length ? (
              <ul className="divide-y divide-line">
                {items.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{i.pinned ? "📌 " : ""}{i.title}</div>
                      <div className="text-xs text-muted">
                        {i.visibility === "team" ? `Team: ${teams.find((t) => t.id === i.team_id)?.name ?? "?"}` : i.visibility} · {fmtDate(i.created_at)}
                        {kind.key === "rule" ? ` · accepted by ${i.accepted}/${memberCount}` : ""}
                        {i.media_url ? " · file attached" : ""}
                      </div>
                    </div>
                    <a href={`?tab=${kind.key}&edit=${i.id}`} className="btn btn-ghost btn-sm">Edit</a>
                    <ActionButton action={deleteGuildContent} fields={{ id: i.id }} confirm="Delete this item?">Delete</ActionButton>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyNote>Nothing yet.</EmptyNote>
            )}
          </Panel>
        </>
      ) : null}

      {tab === "info" ? (
        <Panel title="Guild information" desc="Shown on the public Guild page. Leave fields empty to hide them.">
          <ActionForm action={saveGuildInfo} submit="Save guild info">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Guild name"><input name="name" defaultValue={guild.name} className="input" /></Field>
              <Field label="Guild ID"><input name="guild_id" defaultValue={guild.guild_id} className="input" /></Field>
              <Field label="Guild level"><input name="level" type="number" defaultValue={guild.level ?? ""} className="input" /></Field>
              <Field label="Max members"><input name="max_members" type="number" defaultValue={guild.max_members} className="input" /></Field>
            </div>
            <Field label="Description"><textarea name="description" defaultValue={guild.description} className="textarea" /></Field>
            <Field label="Joining requirements" hint="One per line."><textarea name="requirements" defaultValue={guild.requirements.join("\n")} className="textarea min-h-24" /></Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Logo"><input type="file" name="logo" accept="image/*" className="text-sm text-muted" /></Field>
              <Field label="Banner"><input type="file" name="banner" accept="image/*" className="text-sm text-muted" /></Field>
              <Field label="Discord invite URL"><input name="discord_url" type="url" defaultValue={guild.discord_url} className="input" /></Field>
            </div>
            <Toggle name="recruitment_open" label="Recruitment open" hint="Shows the application form on the Guild page." defaultChecked={guild.recruitment_open} />
          </ActionForm>
        </Panel>
      ) : null}
    </div>
  );
}
