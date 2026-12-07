import { requireUser, can } from "@/lib/auth/session";
import { notFound } from "next/navigation";
import { getSettings } from "@/lib/settings";
import { DashHeader, Panel, Tabs } from "@/components/dash/ui";
import { ActionForm, Field, Toggle } from "@/components/dash/form";
import { saveCreator, saveDiscord, saveFeatures, saveLists, saveSocial } from "@/app/actions/admin";

const FEATURES: { key: string; label: string; hint: string }[] = [
  { key: "maintenance", label: "Maintenance mode", hint: "Public pages show a maintenance screen. Dashboards keep working." },
  { key: "recruitment", label: "Guild recruitment", hint: "Application form on the Guild page." },
  { key: "community", label: "Community feed", hint: "Fan posts, comments and reactions." },
  { key: "fan_posts_need_approval", label: "Fan posts need approval", hint: "Moderators approve before posts go public." },
  { key: "polls", label: "Polls", hint: "Public and guild polls." },
  { key: "fan_xp", label: "Fan XP", hint: "Daily login XP, streaks and action XP." },
  { key: "rewards", label: "Reward claims", hint: "Fans can claim rewards with XP." },
  { key: "web_push", label: "Web Push", hint: "Browser notification sign-up buttons." },
  { key: "discord", label: "Discord integration", hint: "Bot alerts, linking and role sync." },
  { key: "giveaways", label: "Giveaways", hint: "Off = Coming soon page with Notify me." },
  { key: "tournaments", label: "Tournaments", hint: "Off = Coming soon page with Notify me." },
  { key: "scrims", label: "Scrims", hint: "Off = Coming soon page with Notify me." },
];

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "features" } = await searchParams;
  const { user: u } = await requireUser("/dashboard/admin/settings");
  const tabs = [
    can(u, "site.settings") && { key: "features", label: "Features", href: "?tab=features" },
    (can(u, "site.settings") || can(u, "content.manage")) && { key: "creator", label: "Creator & socials", href: "?tab=creator" },
    (can(u, "site.settings") || can(u, "guild.manage")) && { key: "lists", label: "Ranks, roles & team types", href: "?tab=lists" },
    (can(u, "site.settings") || can(u, "discord.manage")) && { key: "discord", label: "Discord", href: "?tab=discord" },
  ].filter(Boolean) as { key: string; label: string; href: string }[];
  if (!tabs.length) notFound();
  const active = tabs.find((t) => t.key === tab)?.key ?? tabs[0].key;
  const { features, creator, social, recruitment, team_types, discord } = await getSettings(["features", "creator", "social", "recruitment", "team_types", "discord"]);

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Configuration" title="Site settings" desc="Everything is stored in the database — changes apply within seconds, no rebuild." />
      <Tabs active={active} items={tabs} />

      {active === "features" ? (
        <Panel title="Feature toggles">
          <ActionForm action={saveFeatures} submit="Save toggles">
            <div className="grid gap-3 sm:grid-cols-2">
              {FEATURES.map((f) => <Toggle key={f.key} name={f.key} label={f.label} hint={f.hint} defaultChecked={!!features[f.key as keyof typeof features]} />)}
            </div>
            <Field label="Guild application screenshot" className="max-w-xs">
              <select name="application_screenshot" defaultValue={features.application_screenshot} className="select">
                <option value="off">Off</option><option value="optional">Optional</option><option value="required">Required</option>
              </select>
            </Field>
          </ActionForm>
        </Panel>
      ) : null}

      {active === "creator" ? (
        <>
          <Panel title="Creator profile" desc="Shown on Home and About. Leave a field empty to hide its section.">
            <ActionForm action={saveCreator} submit="Save profile">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Creator name"><input name="name" defaultValue={creator.name} className="input" /></Field>
                <Field label="Tagline"><input name="tagline" defaultValue={creator.tagline} className="input" /></Field>
              </div>
              <Field label="Intro"><textarea name="intro" defaultValue={creator.intro} className="textarea" /></Field>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Gaming journey"><textarea name="journey" defaultValue={creator.journey} className="textarea" /></Field>
                <Field label="Streaming journey"><textarea name="streaming_journey" defaultValue={creator.streaming_journey} className="textarea" /></Field>
                <Field label="Gameplay style"><textarea name="gameplay" defaultValue={creator.gameplay} className="textarea" /></Field>
              </div>
              <Field label="Content categories" hint="Comma separated"><input name="categories" defaultValue={creator.categories.join(", ")} className="input" /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Business email"><input name="business_email" type="email" defaultValue={creator.business_email} className="input" /></Field>
                <Field label="Contact email"><input name="contact_email" type="email" defaultValue={creator.contact_email} className="input" /></Field>
                <Field label="Collaboration info"><textarea name="collab_info" defaultValue={creator.collab_info} className="textarea min-h-20" /></Field>
                <Field label="Sponsorship info"><textarea name="sponsor_info" defaultValue={creator.sponsor_info} className="textarea min-h-20" /></Field>
              </div>
            </ActionForm>
          </Panel>
          <Panel title="Social links">
            <ActionForm action={saveSocial} submit="Save links">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {["youtube", "discord", "instagram", "x", "facebook", "whatsapp", "telegram", "threads"].map((k) => (
                  <Field key={k} label={k[0].toUpperCase() + k.slice(1)}><input name={k} type="url" defaultValue={social[k] ?? ""} className="input" /></Field>
                ))}
              </div>
            </ActionForm>
          </Panel>
        </>
      ) : null}

      {active === "lists" ? (
        <Panel title="Recruitment options & team types" desc="One per line. Used by the application form, player profiles and team builder.">
          <ActionForm action={saveLists} submit="Save">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Game roles"><textarea name="roles" defaultValue={recruitment.roles.join("\n")} className="textarea min-h-48" /></Field>
              <Field label="Play styles"><textarea name="play_styles" defaultValue={recruitment.play_styles.join("\n")} className="textarea min-h-48" /></Field>
              <Field label="Ranks"><textarea name="ranks" defaultValue={recruitment.ranks.join("\n")} className="textarea min-h-48" /></Field>
              <Field label="Team types"><textarea name="team_types" defaultValue={team_types.join("\n")} className="textarea min-h-48" /></Field>
            </div>
            <Field label="Minimum Free Fire level to apply" className="max-w-xs"><input name="min_level" type="number" min={0} defaultValue={recruitment.min_level} className="input" /></Field>
          </ActionForm>
        </Panel>
      ) : null}

      {active === "discord" ? (
        <Panel title="Discord configuration" desc="Paste channel and role IDs (Discord → Developer Mode → right-click → Copy ID). The bot reads these from the website — no bot restart needed.">
          <ActionForm action={saveDiscord} submit="Save Discord settings">
            <div className="label">Alert channels</div>
            <div className="grid gap-4 sm:grid-cols-3">
              {[["live", "Live & upcoming streams"], ["videos", "New videos & Shorts"], ["announcements", "Announcements"], ["guild", "Guild updates"], ["events", "Giveaways / tournaments"], ["polls", "Polls"]].map(([k, l]) => (
                <Field key={k} label={l}><input name={`ch_${k}`} defaultValue={discord.channels?.[k] ?? ""} inputMode="numeric" className="input font-mono" /></Field>
              ))}
            </div>
            <div className="label mt-2">Roles (pinged / synced)</div>
            <div className="grid gap-4 sm:grid-cols-3">
              {[["live_ping", "Ping on live"], ["notify", "Ping on uploads"], ["fan", "Linked fan"], ["guild_member", "Guild member"], ["squad_leader", "Squad leader"], ["team_manager", "Team manager"], ["co_leader", "Co-leader"], ["guild_leader", "Guild leader"], ["moderator", "Moderator"]].map(([k, l]) => (
                <Field key={k} label={l}><input name={`role_${k}`} defaultValue={discord.roles?.[k] ?? ""} inputMode="numeric" className="input font-mono" /></Field>
              ))}
            </div>
            <div className="label mt-2">Stat channels (voice channels renamed with live numbers)</div>
            <div className="grid gap-4 sm:grid-cols-3">
              {[["subscribers", "Subscribers"], ["live_status", "Live status"], ["live_viewers", "Live viewers"], ["videos", "Video count"], ["guild_members", "Guild members"]].map(([k, l]) => (
                <Field key={k} label={l}><input name={`stat_${k}`} defaultValue={discord.stat_channels?.[k] ?? ""} inputMode="numeric" className="input font-mono" /></Field>
              ))}
            </div>
          </ActionForm>
        </Panel>
      ) : null}
    </div>
  );
}
