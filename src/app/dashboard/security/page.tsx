import Link from "next/link";
import { Monitor, ShieldCheck, ShieldAlert } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel } from "@/components/dash/ui";
import { ActionButton } from "@/components/dash/form";
import { ChangePasswordForm } from "@/components/change-password-form";
import { GoogleAuthButton } from "@/components/google-auth-button";
import { LogoutActionButton } from "@/components/logout-button";
import { SocialIcon } from "@/components/site/social-icon";
import { revokeAllSessionsAction, revokeMySession, revokeOtherSessions, unlinkProvider } from "@/app/actions/auth";
import { DiscordCode, EmailChange, TwoFactorManage, YouTubeCode } from "./parts";
import { unlinkYoutube } from "@/app/actions/ytbot";
import { getMemberYoutubeConnection, getPendingYoutubeSelection } from "@/lib/youtube-member";
import { YoutubeConnectCard } from "@/components/dash/youtube-connect-card";
import { getYoutubeIdentity } from "@/lib/yt-membership";
import { isGuildmate } from "@/lib/dash-nav";
import { fmtDateTime, timeAgo } from "@/lib/utils";

const ERRORS: Record<string, string> = {
  linked_elsewhere: "That account is already linked to another PAVANI GAMING user.",
  oauth: "The provider sign-in failed. Try again.",
  cancelled: "Linking was cancelled.",
};

export default async function SecurityPage({
  searchParams,
}: {
  searchParams: Promise<{ linked?: string; error?: string; yt?: string; yt_error?: string; yt_select?: string }>;
}) {
  const sp = await searchParams;
  const s = await requireUser("/dashboard/security");
  const u = s.user;
  const [sessions, codesLeft, ytLink, ytConn, pendingYt, ytIdentity] = await Promise.all([
    sql<{ id: string; ip: string | null; user_agent: string | null; created_at: Date; last_seen_at: Date }[]>`
      select id, ip, user_agent, created_at, last_seen_at from sessions where user_id = ${u.id} and expires_at > now() and revoked_at is null order by last_seen_at desc`,
    sql<{ n: number }[]>`select count(*)::int as n from recovery_codes where user_id = ${u.id} and used_at is null`.then((r) => r[0].n),
    sql<{ display_name: string | null; linked_at: Date }[]>`select display_name, linked_at from ytbot_links where user_id = ${u.id}`.then((r) => r[0] ?? null).catch(() => null),
    getMemberYoutubeConnection(u.id).catch(() => null),
    getPendingYoutubeSelection(sp.yt_select, u.id).catch(() => null),
    getYoutubeIdentity(u.id),
  ]);

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="Account security" title="Security" desc="Password, two-factor authentication, sign-in methods and active sessions." />
      {sp.error ? <p className="rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{ERRORS[sp.error] ?? "Something went wrong."}</p> : null}
      {sp.linked ? <p className="rounded-xl border border-ok/40 bg-ok/10 px-4 py-3 text-sm text-ok">{sp.linked === "google" ? "Google" : "Discord"} account linked.</p> : null}

      <Panel
        title="Two-factor authentication"
        actions={u.totp_enabled ? <span className="chip chip-ok"><ShieldCheck className="size-3" /> On</span> : <span className="chip chip-warn"><ShieldAlert className="size-3" /> Off</span>}
        desc={u.totp_enabled ? `${codesLeft} recovery codes left.` : "Protect your account with an authenticator app."}
      >
        {u.totp_enabled ? <TwoFactorManage required={u.requires2fa} /> : <Link href="/account/2fa" className="btn btn-fire btn-sm">Set up 2FA</Link>}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Change password">
          <ChangePasswordForm />
        </Panel>
        <Panel title="Email address" desc="Used for verification codes and password resets only.">
          <EmailChange current={u.email} />
        </Panel>
      </div>

      <Panel
        title="Linked accounts & sign-in"
        desc="Connect Google or Discord for one-tap login & role sync, and optionally verify your personal YouTube channel (read-only)."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-center gap-3 rounded-xl border border-line bg-void/40 p-4">
            <span className="grid size-10 place-items-center rounded-xl border border-line-2 bg-white font-bold text-black">G</span>
            <div className="flex-1">
              <div className="font-semibold">Google</div>
              <div className="text-xs text-muted">{u.google_id ? "Linked" : "Not linked"}</div>
            </div>
            {u.google_id ? (
              <ActionButton action={unlinkProvider.bind(null, "google")} confirm="Unlink Google?">Unlink</ActionButton>
            ) : (
              <GoogleAuthButton
                mode="link"
                next="/dashboard/security?linked=google"
                className="btn btn-ghost btn-sm"
                label="Link"
                showIcon={false}
                showErrorInline
              />
            )}
          </div>
          <div id="discord" className="flex items-center gap-3 rounded-xl border border-line bg-void/40 p-4">
            <span className="grid size-10 place-items-center rounded-xl bg-[#5865F2]"><SocialIcon name="discord" className="size-5 text-white" /></span>
            <div className="flex-1">
              <div className="font-semibold">Discord</div>
              <div className="text-xs text-muted">{u.discord_id ? `@${u.discord_username}` : "Not linked"}</div>
            </div>
            {u.discord_id ? (
              <ActionButton action={unlinkProvider.bind(null, "discord")} confirm="Unlink Discord? Your server roles will no longer sync.">Unlink</ActionButton>
            ) : (
              <a href={`/api/auth/discord?mode=link&next=${encodeURIComponent("/dashboard/security?linked=discord")}`} className="btn btn-ghost btn-sm">Link</a>
            )}
          </div>
        </div>
        {!u.discord_id ? (
          <div className="mt-4 rounded-xl border border-line p-4">
            <div className="mb-2 text-sm font-semibold">Or link from inside Discord</div>
            <DiscordCode />
          </div>
        ) : null}
        <YoutubeConnectCard
          connection={ytConn}
          pendingSelection={pendingYt ? { rawToken: sp.yt_select!, channels: pendingYt.channels } : null}
          nextPath="/dashboard/security"
          ytStatus={sp.yt}
          ytError={sp.yt_error}
          canShowOnProfile={isGuildmate(u)}
        />
      </Panel>

      <div id="yt-member" className="scroll-mt-24" />
      <Panel
        title="YouTube live chat & channel membership"
        desc="Verify your channel by typing a code in PAVANI's live chat, then your PAVANI GAMING membership is checked automatically from chat. Also unlocks !vote and Bujjiii Coins."
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-void/40 p-4">
            <SocialIcon name="youtube" className="size-5 shrink-0 text-[#FF4E45]" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">
                {ytIdentity.membership === "member"
                  ? "PAVANI GAMING channel member ✓"
                  : ytIdentity.membership === "not_member"
                    ? "Not a channel member"
                    : ytIdentity.linked
                      ? "Membership not checked yet"
                      : "No YouTube channel verified yet"}
              </div>
              <div className="text-xs text-muted">
                {ytIdentity.membership === "unknown"
                  ? ytIdentity.linked
                    ? "Send any message in PAVANI's live chat — YouTube tells us if you're a member."
                    : "Use “Connect YouTube” above or the live-chat code below."
                  : `As of your last live-chat message ${timeAgo(ytIdentity.checkedAt!)}. Updates every time you chat.`}
              </div>
            </div>
            {ytIdentity.membership === "member" ? <span className="chip chip-fire">Member</span> : null}
          </div>

          {ytIdentity.channels.length ? (
            <ul className="space-y-2 text-sm">
              {ytIdentity.channels.map((c) => (
                <li key={c.channelId} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{c.title ?? "YouTube channel"}</span>
                  <span className="font-mono text-xs text-dim">{c.channelId}</span>
                  <span className="text-xs text-muted">
                    verified via {c.via.map((v) => (v === "google" ? "Google" : "live chat")).join(" + ")}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {ytLink ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-muted">Live chat linked{ytLink.display_name ? ` as ${ytLink.display_name}` : ""} · since {fmtDateTime(ytLink.linked_at)}</span>
              <ActionButton action={unlinkYoutube} confirm="Unlink your YouTube channel from live chat?">Unlink chat</ActionButton>
            </div>
          ) : (
            <div className="rounded-xl border border-line p-4">
              <div className="mb-2 text-sm font-semibold">Verify in live chat</div>
              <YouTubeCode />
              <p className="mt-2 text-xs text-dim">Also works from Discord: <code>/youtube verify</code>.</p>
            </div>
          )}
        </div>
      </Panel>

      <Panel
        title="Active sessions"
        actions={
          <div className="flex flex-wrap gap-2">
            {sessions.length > 1 ? (
              <ActionButton action={revokeOtherSessions} confirm="Sign out every other device?">
                Sign out others
              </ActionButton>
            ) : null}
            <LogoutActionButton
              action={revokeAllSessionsAction}
              label="Sign out all devices"
              confirmText="Sign out from ALL devices, including this one?"
              className="btn btn-ghost btn-sm text-bad"
            />
          </div>
        }
      >
        <ul className="divide-y divide-line">
          {sessions.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 py-3">
              <Monitor className="size-5 text-muted" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">
                  {x.user_agent?.slice(0, 90) ?? "Unknown device"} {x.id === s.id ? <span className="chip chip-ok ml-1">This device</span> : null}
                </div>
                <div className="text-xs text-dim">
                  Signed in {fmtDateTime(x.created_at)} · active {timeAgo(x.last_seen_at)}
                </div>
              </div>
              {x.id !== s.id ? <ActionButton action={revokeMySession.bind(null, x.id)}>Sign out</ActionButton> : null}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
