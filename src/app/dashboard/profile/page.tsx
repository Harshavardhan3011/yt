import { requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { isGuildmate } from "@/lib/dash-nav";
import { DashHeader, Panel, Avatar } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { updatePlayerProfile, updateProfile } from "@/app/actions/me";

export default async function ProfilePage() {
  const { user: u } = await requireUser("/dashboard/profile");
  const guild = isGuildmate(u);
  const [p, rec] = await Promise.all([
    guild
      ? sql<{ ign: string; ff_level: number | null; current_rank: string | null; highest_rank: string | null; game_roles: string[]; bio: string | null; guild_role: string }[]>`
          select ign, ff_level, current_rank, highest_rank, game_roles, bio, guild_role from player_profiles where user_id = ${u.id}`.then((r) => r[0])
      : Promise.resolve(undefined),
    getSetting("recruitment"),
  ]);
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
        </Panel>
      ) : null}
    </div>
  );
}
