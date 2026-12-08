import { ExternalLink } from "lucide-react";
import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { EXTERNAL, PLATFORMS, normalizeSocial, validLink } from "@/lib/social";
import { DashHeader, EmptyNote, Panel } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { SocialIcon } from "@/components/site/social-icon";
import { saveSocialLinks } from "@/app/actions/social";
import { fmtDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

const WHERE = [
  ["Website", "Header menu, footer, home page, About (creator profile), Contact, Guild page, fan & guild dashboards"],
  ["Discord bot", "/socials /instagram /discord /youtube channel /website · !socials !insta !discord !youtube !website · AI replies"],
  ["YouTube chat bot", "!socials !insta !instagram !discord !youtube !website · {instagram} {discord} {youtube} {website} in commands & timers · AI replies · promo timers"],
];

export default async function SocialLinksPage() {
  await requirePerm(["site.settings", "content.manage"], "/dashboard/admin/socials");
  const [raw, history] = await Promise.all([
    getSetting("social").then((v) => (v ?? {}) as Record<string, string>),
    sql<{ created_at: Date; meta: { changed?: string[] }; name: string | null }[]>`
      select a.created_at, a.meta, u.display_name as name from audit_log a left join users u on u.id = a.actor_id
      where a.action = 'settings.social' order by a.created_at desc limit 6`.catch(() => []),
  ]);
  const live = normalizeSocial(raw);
  const invalid = PLATFORMS.filter((p) => raw[p.key] && !validLink(p.key, raw[p.key]));

  return (
    <div className="space-y-6">
      <DashHeader
        eyebrow="Owner & admin"
        title="Social links"
        desc="The official links used everywhere — website, Discord bot and YouTube live chat bot. Saving updates them live: no rebuild, no bot restart."
      />

      {invalid.length ? (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn" role="alert">
          Hidden because they aren&apos;t valid links: {invalid.map((p) => p.label).join(", ")}. Fix or clear them below.
        </p>
      ) : null}

      <Panel title="Official links" desc="Leave a field empty to hide that platform. Links open in a new tab everywhere on the site.">
        <ActionForm action={saveSocialLinks} submit="Save links">
          <div className="grid gap-4 sm:grid-cols-2">
            {PLATFORMS.filter((p) => p.primary).map((p) => (
              <Field key={p.key} label={p.label} hint={p.hint}>
                <input name={p.key} type="url" inputMode="url" defaultValue={raw[p.key] ?? ""} placeholder={p.placeholder} className="input" />
              </Field>
            ))}
            <Field label="Discord server ID" hint="Optional — the server the invite belongs to (17–20 digits)">
              <input name="discord_server_id" inputMode="numeric" pattern="\d{17,20}" defaultValue={raw.discord_server_id ?? ""} placeholder="123456789012345678" className="input font-mono" />
            </Field>
          </div>
          <details className="rounded-xl border border-line bg-void/30 px-4 py-3">
            <summary className="cursor-pointer text-sm font-semibold">More platforms</summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {PLATFORMS.filter((p) => !p.primary).map((p) => (
                <Field key={p.key} label={p.label}>
                  <input name={p.key} type="url" inputMode="url" defaultValue={raw[p.key] ?? ""} placeholder={p.placeholder} className="input" />
                </Field>
              ))}
            </div>
          </details>
        </ActionForm>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Live preview" desc="What visitors and bots get right now. Click to test each link.">
          {Object.keys(live).length ? (
            <div className="grid gap-2">
              {PLATFORMS.filter((p) => live[p.key]).map((p) => (
                <a key={p.key} href={live[p.key]} {...EXTERNAL} className="flex items-center gap-3 rounded-xl border border-line bg-void/40 px-4 py-3 text-sm transition hover:border-ember/60">
                  <SocialIcon name={p.key} className="size-4 shrink-0 text-ember" />
                  <span className="w-24 shrink-0 font-semibold">{p.label}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{live[p.key]}</span>
                  <ExternalLink className="size-3.5 shrink-0 text-dim" />
                </a>
              ))}
              {live.instagram_handle || live.discord_server_id ? (
                <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted">
                  {live.instagram_handle ? <span className="chip">Instagram {live.instagram_handle}</span> : null}
                  {live.discord_server_id ? <span className="chip font-mono">Server {live.discord_server_id}</span> : null}
                </div>
              ) : null}
            </div>
          ) : (
            <EmptyNote>No links yet.</EmptyNote>
          )}
        </Panel>

        <Panel title="Where they're used">
          <dl className="grid gap-3 text-sm">
            {WHERE.map(([k, v]) => (
              <div key={k}>
                <dt className="font-semibold">{k}</dt>
                <dd className="text-muted">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 border-t border-line pt-4">
            <div className="mb-2 text-xs font-semibold text-muted">Recent changes</div>
            {history.length ? (
              <ul className="grid gap-1.5 text-sm">
                {history.map((h, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2">
                    <span>{h.name ?? "Admin"} · {h.meta?.changed?.length ? h.meta.changed.join(", ") : "no change"}</span>
                    <span className="text-xs text-dim">{fmtDateTime(h.created_at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-dim">No changes recorded yet.</p>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
