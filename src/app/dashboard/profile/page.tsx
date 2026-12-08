import { requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { isGuildmate } from "@/lib/dash-nav";
import Link from "next/link";
import { DashHeader, Panel, Avatar } from "@/components/dash/ui";
import { ActionButton, ActionForm, Field } from "@/components/dash/form";
import { RankTiles } from "@/components/site/rank-card";
import { postGameUpdate, removeGameUpdate, updatePlayerProfile, updateProfile, updateShowoff } from "@/app/actions/me";
import { playerUpdates } from "@/lib/data";
import { getMemberYoutubeConnection, getPendingYoutubeSelection } from "@/lib/youtube-member";
import { YoutubeConnectCard } from "@/components/dash/youtube-connect-card";
import { cleanStats, FF_ROLE_BADGES } from "@/lib/player";
import { timeAgo } from "@/lib/utils";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ yt?: string; yt_error?: string; yt_select?: string }>;
}) {
  const sp = await searchParams;
  const { user: u } = await requireUser("/dashboard/profile");
  const guild = isGuildmate(u);
  const [p, rec, updates, ytConn, pendingYt] = await Promise.all([
    guild
      ? sql<{ ign: string; ff_level: number | null; current_rank: string | null; highest_rank: string | null; game_roles: string[]; bio: string | null; guild_role: string; stats: unknown; showcase_url: string | null }[]>`
          select ign, ff_level, current_rank, highest_rank, game_roles, bio, guild_role, stats, showcase_url from player_profiles where user_id = ${u.id}`.then((r) => r[0])
      : Promise.resolve(undefined),
    getSetting("recruitment"),
    guild ? playerUpdates(u.id, { visibility: ["public", "guild"], includePending: true, limit: 10 }) : Promise.resolve([]),
    getMemberYoutubeConnection(u.id).catch(() => null),
    getPendingYoutubeSelection(sp.yt_select, u.id).catch(() => null),
  ]);
  const stats = cleanStats(p?.stats);
  const handle = u.username ?? u.id;
  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Your identity" title="Profile" />
      <Panel title="Public profile">
        <ActionForm action={updateProfile} submit="Save profile">
          <div className="flex items-center gap-4">
            <Avatar src={u.avatar_url} name={u.display_name} size={72} />
            <div className="grid gap-2">
              <input type="file" name="avatar" accept="image/png,image/jpeg,image/webp,image/gif" className="text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-ember file:px-3 file:py-1.5 file:font-semibold file:text-black" />
              {u.avatar_url ? (
                <label className="flex items-center gap-2 text-xs text-muted">
                  <input type="checkbox" name="remove_avatar" className="check" /> Remove photo
                </label>
              ) : null}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Display name">
              <input name="display_name" defaultValue={u.display_name} required minLength={2} maxLength={40} className="input" />
            </Field>
            <Field label="Username" hint="Optional. Can be used to log in.">
              <input name="username" defaultValue={u.username ?? ""} pattern="[a-zA-Z0-9_.]{3,24}" className="input" />
            </Field>
          </div>
        </ActionForm>
      </Panel>

      {guild ? (
        <Panel title="Player profile" desc="Shown on the guild & team pages. Match stats come only from verified results.">
          <ActionForm action={updatePlayerProfile} submit="Save player profile">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="In-game name (IGN)">
                <input name="ign" defaultValue={p?.ign ?? u.display_name} required maxLength={32} className="input" />
              </Field>
              <Field label="Free Fire level">
                <input name="ff_level" type="number" min={1} max={100} defaultValue={p?.ff_level ?? ""} className="input" />
              </Field>
              <Field label="Current rank">
                <select name="current_rank" defaultValue={p?.current_rank ?? ""} className="select">
                  <option value="">—</option>
                  {rec.ranks.map((r) => <option key={r}>{r}</option>)}
                </select>
              </Field>
              <Field label="Highest rank">
                <select name="highest_rank" defaultValue={p?.highest_rank ?? ""} className="select">
                  <option value="">—</option>
                  {rec.ranks.map((r) => <option key={r}>{r}</option>)}
                </select>
              </Field>
            </div>
            <div>
              <div className="label mb-2">Game roles</div>
              <div className="flex flex-wrap gap-2">
                {rec.roles.map((r) => (
                  <label key={r} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm has-[:checked]:border-ember has-[:checked]:bg-ember/10">
                    <input type="checkbox" name="game_roles" value={r} defaultChecked={p?.game_roles.includes(r)} className="check" /> {r}
                  </label>
                ))}
              </div>
            </div>
            <Field label="Bio">
              <textarea name="bio" maxLength={400} defaultValue={p?.bio ?? ""} className="textarea" />
            </Field>
          </ActionForm>
          <YoutubeConnectCard
            connection={ytConn}
            pendingSelection={pendingYt ? { rawToken: sp.yt_select!, channels: pendingYt.channels } : null}
            nextPath="/dashboard/profile"
            ytStatus={sp.yt}
            ytError={sp.yt_error}
            canShowOnProfile={guild}
          />
        </Panel>
      ) : null}

      {guild && p ? (
        <>
          <Panel
            title="Ranks & show-off"
            desc="Your in-game rank card. It's shown on your public player page — keep it updated after every season push."
            actions={<Link href={`/guild/players/${handle}`} className="btn btn-ghost btn-sm">View my player page</Link>}
          >
            <div className="mb-6">
              <RankTiles stats={stats} level={p.ff_level} />
            </div>
            <ActionForm action={updateShowoff} submit="Save show-off card">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Ranked mode">
                  <select name="mode" defaultValue={stats.mode ?? ""} className="select">
                    <option value="">—</option>
                    <option value="BR">Battle Royale</option>
                    <option value="CS">Clash Squad</option>
                  </select>
                </Field>
                <Field label="Rank points">
                  <input name="points" type="number" min={0} max={20000} defaultValue={stats.points ?? ""} className="input" />
                </Field>
                <Field label="Season" hint="e.g. S54">
                  <input name="season" defaultValue={stats.season ?? ""} maxLength={4} className="input" />
                </Field>
                <Field label="Heroic emblem count">
                  <input name="heroic" type="number" min={0} max={999} defaultValue={stats.heroic ?? ""} className="input" />
                </Field>
                <Field label="Role badge">
                  <select name="role" defaultValue={stats.role ?? ""} className="select">
                    <option value="">—</option>
                    {FF_ROLE_BADGES.map((r) => <option key={r}>{r}</option>)}
                  </select>
                </Field>
                <Field label="Role badge level">
                  <input name="role_level" type="number" min={0} max={99} defaultValue={stats.role_level ?? ""} className="input" />
                </Field>
                <Field label="Profile likes">
                  <input name="likes" type="number" min={0} defaultValue={stats.likes ?? ""} className="input" />
                </Field>
                <Field label="Titles" hint="Comma separated, max 6" className="sm:col-span-2">
                  <input name="titles" defaultValue={stats.titles?.join(", ") ?? ""} maxLength={200} placeholder="Headshot Artist, Terminator" className="input" />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-center">
                {p.showcase_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.showcase_url} alt="Your show-off screenshot" className="h-28 w-auto rounded-xl border border-line object-cover" />
                ) : null}
                <div className="grid gap-2">
                  <span className="label">Show-off screenshot (in-game profile, best match…)</span>
                  <input type="file" name="showcase" accept="image/png,image/jpeg,image/webp" className="text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-ember file:px-3 file:py-1.5 file:font-semibold file:text-black" />
                  {p.showcase_url ? (
                    <label className="flex items-center gap-2 text-xs text-muted">
                      <input type="checkbox" name="remove_showcase" className="check" /> Remove screenshot
                    </label>
                  ) : null}
                </div>
              </div>
            </ActionForm>
          </Panel>

          <Panel title="Daily game update" desc="Booyah, new rank, clutch kill, new bundle — share today's game with the guild (up to 3 a day).">
            <ActionForm action={postGameUpdate} submit="Post update" resetOnSuccess>
              <textarea name="body" maxLength={1000} placeholder="Today: pushed to Heroic, 12-kill Booyah on Bermuda 🔥" className="textarea" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Screenshot (optional)">
                  <input type="file" name="media" accept="image/png,image/jpeg,image/webp,image/gif" className="text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-ember file:px-3 file:py-1.5 file:font-semibold file:text-black" />
                </Field>
                <Field label="Who can see it">
                  <select name="visibility" defaultValue="public" className="select">
                    <option value="public">Everyone (public player page)</option>
                    <option value="guild">Guildmates only</option>
                  </select>
                </Field>
              </div>
            </ActionForm>
            {updates.length ? (
              <ul className="mt-6 divide-y divide-line">
                {updates.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-start gap-3 py-3">
                    {x.media_urls[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={x.media_urls[0]} alt="" className="size-16 rounded-lg border border-line object-cover" />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-line break-words text-sm">{x.body || "📸"}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-dim">
                        {timeAgo(x.created_at)}
                        <span className="chip">{x.visibility === "guild" ? "Guild only" : "Public"}</span>
                        {x.status === "pending" ? <span className="chip chip-warn">Awaiting approval</span> : null}
                      </div>
                    </div>
                    <ActionButton action={removeGameUpdate} fields={{ id: x.id }} confirm="Remove this update?">Remove</ActionButton>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
        </>
      ) : null}
    </div>
  );
}
