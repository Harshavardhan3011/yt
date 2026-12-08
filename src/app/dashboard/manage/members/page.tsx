import { ExternalLink } from "lucide-react";
import { SocialIcon } from "@/components/site/social-icon";
import { can, requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { GUILD_ROLE_KEYS } from "@/lib/data";
import { DashHeader, Panel, EmptyNote, StatusChip, Avatar, Stat } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { createGuildAccount, removeFromGuild, resetMemberPassword, setMemberStatus, updateMember } from "@/app/actions/guild";
import { fmtDate, fmtDateTime, timeAgo } from "@/lib/utils";
import { membershipByUser, type MembershipState } from "@/lib/yt-membership";

const ROLE_LABEL: Record<string, string> = { guild_leader: "Guild Leader", co_leader: "Co-Leader", team_manager: "Guild Manager", squad_leader: "Squad Leader", guild_member: "Member" };
const YT_STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  connected: { label: "Connected", cls: "chip-ok" },
  needs_reconnect: { label: "Reconnect needed", cls: "chip-warn" },
  revoked: { label: "Revoked", cls: "chip-bad" },
  missing_channel: { label: "Missing", cls: "chip-bad" },
  error: { label: "Error", cls: "chip-warn" },
  unverified: { label: "Unverified", cls: "chip-warn" },
};

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; yt?: string }>;
}) {
  const { q = "", status = "", yt = "" } = await searchParams;
  const s = await requirePerm(["guild.manage", "guild.members"], "/dashboard/manage/members");
  const me = s.user;
  const canViewYoutube = can(me, "guild.manage");
  const [members, roles, counts, ytCounts] = await Promise.all([
    sql<{
      id: string;
      display_name: string;
      ff_uid: string | null;
      email: string | null;
      avatar_url: string | null;
      status: string;
      must_change_password: boolean;
      created_at: Date;
      ign: string | null;
      featured: boolean | null;
      guild_role_key: string;
      rank: number;
      teams: string[] | null;
      last_seen: Date | null;
      yt_channel_title: string | null;
      yt_channel_url: string | null;
      yt_channel_handle: string | null;
      yt_status: string | null;
      yt_synced_at: Date | null;
      yt_public: boolean | null;
    }[]>`
      select u.id, u.display_name, u.ff_uid, u.email, u.avatar_url, u.status, u.must_change_password, u.created_at, p.ign, p.featured,
             (select ur.role_key from user_roles ur join roles r on r.key = ur.role_key where ur.user_id = u.id and ur.role_key = any(${GUILD_ROLE_KEYS}) order by r.rank desc limit 1) as guild_role_key,
             (select coalesce(max(r.rank),0)::int from user_roles ur join roles r on r.key = ur.role_key where ur.user_id = u.id) as rank,
             (select array_agg(t.name) from team_members tm join teams t on t.id = tm.team_id where tm.user_id = u.id) as teams,
             (select max(last_seen_at) from sessions where user_id = u.id) as last_seen,
             ${canViewYoutube ? sql`yc.channel_title` : sql`null`} as yt_channel_title,
             ${canViewYoutube ? sql`yc.channel_url` : sql`null`} as yt_channel_url,
             ${canViewYoutube ? sql`yc.channel_handle` : sql`null`} as yt_channel_handle,
             ${canViewYoutube ? sql`yc.status` : sql`null`} as yt_status,
             ${canViewYoutube ? sql`yc.last_synced_at` : sql`null`} as yt_synced_at,
             ${canViewYoutube ? sql`yc.public_visible` : sql`null`} as yt_public
      from users u
      left join player_profiles p on p.user_id = u.id
      left join youtube_connections yc on yc.user_id = u.id
      where exists (select 1 from user_roles ur where ur.user_id = u.id and ur.role_key = any(${GUILD_ROLE_KEYS}))
        ${status ? sql`and u.status = ${status}` : sql``}
        ${canViewYoutube && yt === "connected" ? sql`and yc.user_id is not null` : sql``}
        ${canViewYoutube && yt === "unconnected" ? sql`and yc.user_id is null` : sql``}
        ${q ? sql`and (u.display_name ilike ${"%" + q + "%"} or p.ign ilike ${"%" + q + "%"} or u.ff_uid like ${"%" + q + "%"} ${canViewYoutube ? sql`or yc.channel_title ilike ${"%" + q + "%"}` : sql``})` : sql``}
      order by rank desc, coalesce(p.ign, u.display_name)`,
    sql<{ key: string; name: string; rank: number }[]>`select key, name, rank from roles where key = any(${GUILD_ROLE_KEYS}) and rank < ${me.rank} order by rank`,
    sql<{ status: string; n: number }[]>`
      select u.status, count(distinct u.id)::int as n from users u join user_roles ur on ur.user_id = u.id
      where ur.role_key = any(${GUILD_ROLE_KEYS}) group by u.status`,
    canViewYoutube
      ? sql<{ connected: number; total: number }[]>`
          select
            count(distinct u.id) filter (where yc.user_id is not null)::int as connected,
            count(distinct u.id)::int as total
          from users u
          join user_roles ur on ur.user_id = u.id
          left join youtube_connections yc on yc.user_id = u.id
          where ur.role_key = any(${GUILD_ROLE_KEYS})`.then((r) => r[0])
      : Promise.resolve(null),
  ]);
  const c = (k: string) => counts.find((x) => x.status === k)?.n ?? 0;
  const ytMember = canViewYoutube ? await membershipByUser(members.map((m) => m.id)) : new Map<string, MembershipState>();

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Guild leadership" title="Members" desc="Create guildmate accounts (Free Fire UID + temporary password), reset passwords and manage roles." />
      <div className={`grid gap-4 ${canViewYoutube ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-3"}`}>
        <Stat label="Active" value={c("active")} tone="ok" />
        <Stat label="Suspended" value={c("suspended")} tone="warn" />
        <Stat label="Deactivated" value={c("deactivated")} />
        {canViewYoutube && ytCounts ? (
          <Stat
            label="YouTube linked"
            value={ytCounts.connected}
            sub={`${Math.max(0, ytCounts.total - ytCounts.connected)} without channel`}
          />
        ) : null}
      </div>

      <Panel title="Create guildmate account" desc="The guildmate logs in with UID + this temporary password and must set their own password immediately.">
        <ActionForm action={createGuildAccount} submit="Create account" resetOnSuccess>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Free Fire UID"><input name="ff_uid" required inputMode="numeric" pattern="\d{5,14}" className="input" /></Field>
            <Field label="In-game name"><input name="ign" required maxLength={32} className="input" /></Field>
            <Field label="Role">
              <select name="role" className="select" defaultValue="guild_member">
                {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
              </select>
            </Field>
            <Field label="Email (optional)" hint="Lets them reset their own password."><input name="email" type="email" className="input" /></Field>
          </div>
        </ActionForm>
      </Panel>

      <Panel
        title={`Guild roster (${members.length})`}
        actions={
          <form className="flex flex-wrap gap-2">
            <input name="q" defaultValue={q} placeholder="Search IGN, name or UID" className="input min-h-9 w-56 py-1.5 text-sm" />
            <select name="status" defaultValue={status} className="select min-h-9 w-36 py-1.5 text-sm">
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="deactivated">Deactivated</option>
            </select>
            {canViewYoutube ? (
              <select name="yt" defaultValue={yt} className="select min-h-9 w-44 py-1.5 text-sm">
                <option value="">All YouTube states</option>
                <option value="connected">YouTube connected</option>
                <option value="unconnected">No YouTube channel</option>
              </select>
            ) : null}
            <button className="btn btn-ghost btn-sm">Filter</button>
          </form>
        }
      >
        {members.length ? (
          <div className="space-y-2">
            {members.map((m) => {
              const editable = m.rank < me.rank && m.id !== me.id;
              return (
                <details key={m.id} className="group rounded-xl border border-line bg-void/30">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-3">
                    <Avatar src={m.avatar_url} name={m.ign ?? m.display_name} />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{m.ign ?? m.display_name} {m.featured ? <span className="chip chip-fire ml-1">featured</span> : null}</div>
                      <div className="text-xs text-muted">
                        UID {m.ff_uid ?? "—"} · {m.teams?.join(", ") || "no squad"} · last seen {m.last_seen ? timeAgo(m.last_seen) : "never"}
                      </div>
                    </div>
                    <span className="chip">{ROLE_LABEL[m.guild_role_key] ?? m.guild_role_key}</span>
                    {canViewYoutube ? (
                      m.yt_channel_title ? (
                        <span className={`chip ${YT_STATUS_LABEL[m.yt_status ?? "error"]?.cls ?? ""}`}>
                          <SocialIcon name="youtube" className="size-3" /> {m.yt_channel_title}
                        </span>
                      ) : (
                        <span className="chip text-dim">No YouTube</span>
                      )
                    ) : null}
                    {ytMember.get(m.id) === "member" ? (
                      <span className="chip chip-fire" title="Seen as a PAVANI GAMING channel member in YouTube live chat">YT member</span>
                    ) : null}
                    {m.must_change_password ? <span className="chip chip-warn">temp password</span> : null}
                    <StatusChip status={m.status} />
                  </summary>
                  <div className="border-t border-line p-4">
                    {editable ? (
                      <div className="grid gap-6 lg:grid-cols-[1fr_auto]">
                        <ActionForm action={updateMember} submit="Save" submitClass="btn btn-ghost btn-sm">
                          <input type="hidden" name="user_id" value={m.id} />
                          <div className="grid gap-3 sm:grid-cols-3">
                            <Field label="IGN"><input name="ign" defaultValue={m.ign ?? ""} className="input" /></Field>
                            <Field label="UID"><input name="ff_uid" defaultValue={m.ff_uid ?? ""} className="input" /></Field>
                            <Field label="Guild role">
                              <select name="role" defaultValue={m.guild_role_key} className="select">
                                {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                              </select>
                            </Field>
                          </div>
                          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="featured" defaultChecked={!!m.featured} className="check" /> Feature on the public guild page</label>
                        </ActionForm>
                        <div className="flex flex-col gap-2">
                          <ActionForm action={resetMemberPassword} submit="Reset password" submitClass="btn btn-ghost btn-sm" confirm="Generate a new temporary password? Their current sessions will be signed out.">
                            <input type="hidden" name="user_id" value={m.id} />
                          </ActionForm>
                          {m.status === "active" ? (
                            <ActionButton action={setMemberStatus} fields={{ user_id: m.id, status: "suspended" }} confirm="Suspend this member?">Suspend</ActionButton>
                          ) : (
                            <ActionButton action={setMemberStatus} fields={{ user_id: m.id, status: "active" }}>Activate</ActionButton>
                          )}
                          {m.status !== "deactivated" ? (
                            <ActionButton action={setMemberStatus} fields={{ user_id: m.id, status: "deactivated" }} confirm="Deactivate this account?">Deactivate</ActionButton>
                          ) : null}
                          <ActionButton action={removeFromGuild} fields={{ user_id: m.id }} className="btn btn-danger btn-sm" confirm="Remove from the guild? They keep a fan account.">Remove from guild</ActionButton>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-muted">You can&apos;t modify members with an equal or higher role.</p>
                    )}
                    {canViewYoutube ? (
                      <div className="mt-4 rounded-xl border border-line bg-panel/60 p-3 text-xs">
                        {m.yt_channel_title && m.yt_channel_url ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <SocialIcon name="youtube" className="size-4 text-[#FF4E45]" />
                              <span className="font-semibold text-text">{m.yt_channel_title}</span>
                              {m.yt_channel_handle ? <span className="text-muted">({m.yt_channel_handle})</span> : null}
                              <span className={`chip ${YT_STATUS_LABEL[m.yt_status ?? "error"]?.cls ?? ""}`}>
                                {YT_STATUS_LABEL[m.yt_status ?? "error"]?.label ?? m.yt_status}
                              </span>
                              <span className="chip">{m.yt_public ? "Shown on profile" : "Hidden on profile"}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-3">
                              {m.yt_synced_at ? (
                                <span className="text-dim">Last synced {fmtDateTime(m.yt_synced_at)} ({timeAgo(m.yt_synced_at)})</span>
                              ) : null}
                              <a
                                href={m.yt_channel_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-ember-2 hover:underline"
                              >
                                <ExternalLink className="size-3" /> Open channel
                              </a>
                            </div>
                          </div>
                        ) : (
                          <div className="text-muted">No verified YouTube channel linked (optional).</div>
                        )}
                      </div>
                    ) : null}
                    <p className="mt-3 text-xs text-dim">Joined site {fmtDate(m.created_at)}{can(me, "users.manage") && m.email ? ` · ${m.email}` : ""}</p>
                  </div>
                </details>
              );
            })}
          </div>
        ) : (
          <EmptyNote>No members match.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
