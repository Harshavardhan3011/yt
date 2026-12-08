import { CheckCircle2, CircleHelp, ExternalLink, ShieldAlert } from "lucide-react";
import { SocialIcon } from "@/components/site/social-icon";
import { ActionButton, ActionForm } from "@/components/dash/form";
import { YoutubeVerifyButton } from "@/components/dash/youtube-verify-button";
import { isFirebaseConfigured } from "@/lib/firebase/config";
import {
  cancelYoutubeChannelSelectionAction,
  confirmYoutubeChannelSelectionAction,
  disconnectMemberYoutubeAction,
  linkManualYoutubeAction,
  refreshMemberYoutubeAction,
  setMemberYoutubeVisibilityAction,
} from "@/app/actions/youtube-member";
import type { MemberYoutubeConnection, YoutubeChannelSummary } from "@/lib/youtube-member";
import { compact, fmtDateTime, timeAgo } from "@/lib/utils";

const YT_ERRORS: Record<string, string> = {
  cancelled: "YouTube channel connection was cancelled. Your login session was not affected.",
  scope_denied: "Read-only YouTube access (youtube.readonly) is required to verify channel ownership.",
  no_channel: "That Google account does not have an active YouTube channel. Connecting YouTube is optional.",
  channel_taken: "That YouTube channel is already connected to another PAVANI GAMING account.",
  unavailable: "Google OAuth client credentials are not configured on the server.",
  network: "Temporary network issue while verifying YouTube. Your existing website session is still active.",
  oauth_state: "YouTube authorization session expired. Tap Connect YouTube Channel to try again.",
  oauth: "Could not verify your YouTube channel right now. Please try again.",
};

const STATUS_BADGE: Record<MemberYoutubeConnection["status"], { label: string; cls: string }> = {
  connected: { label: "Connected", cls: "chip-ok" },
  needs_reconnect: { label: "Reconnect needed", cls: "chip-warn" },
  revoked: { label: "Authorization revoked", cls: "chip-bad" },
  missing_channel: { label: "Channel missing", cls: "chip-bad" },
  error: { label: "Sync error", cls: "chip-warn" },
  unverified: { label: "Unverified", cls: "chip-warn" },
};

type Props = {
  connection: MemberYoutubeConnection | null;
  pendingSelection?: { rawToken: string; channels: YoutubeChannelSummary[] } | null;
  nextPath?: string;
  ytStatus?: string;
  ytError?: string;
  canShowOnProfile?: boolean;
};

export function YoutubeConnectCard({
  connection,
  pendingSelection,
  nextPath = "/dashboard/security",
  ytStatus,
  ytError,
  canShowOnProfile = true,
}: Props) {
  const googleReady = isFirebaseConfigured();
  const unverified = connection?.status === "unverified";
  const showManual = !pendingSelection && (!connection || unverified);

  return (
    <div id="youtube" className="mt-4 rounded-xl border border-line bg-void/40 p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#FF0000]/15 text-[#FF4E45]">
          <SocialIcon name="youtube" className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">YouTube Channel</span>
            {connection ? (
              <span className={`chip ${STATUS_BADGE[connection.status].cls}`}>
                {STATUS_BADGE[connection.status].label}
              </span>
            ) : null}
            {connection?.status === "connected" ? (
              <span className="chip chip-ok">
                <CheckCircle2 className="size-3" /> Verified Owner
              </span>
            ) : null}
          </div>
          <p className="text-xs text-muted">
            {unverified
              ? "Linked by channel URL only — not verified. Connect with Google to prove you own it and get the verified badge."
              : connection
                ? "Ownership checked once with Google (read-only). No YouTube passwords or tokens are stored. Separate from login, analytics and chatbot credentials."
                : "Optional. Connect with Google (read-only) to prove you own your channel and show a verified badge. Your website login is not changed."}
          </p>
        </div>

        {googleReady && !pendingSelection && (!connection || unverified) ? (
          <YoutubeVerifyButton next={nextPath} />
        ) : null}
      </div>

      {showManual ? (
        <details className="rounded-xl border border-line bg-panel/40 p-3 text-sm" open={!googleReady || undefined}>
          <summary className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <CircleHelp className="size-3.5" /> {unverified ? "Change the linked channel URL" : "Can't use Google? Link by channel URL (unverified)"}
          </summary>
          <ActionForm action={linkManualYoutubeAction} submit="Link channel" submitClass="btn btn-ghost btn-sm" className="mt-3 gap-2">
            <input
              name="channel_url"
              className="input"
              placeholder="https://www.youtube.com/@yourchannel"
              inputMode="url"
              autoComplete="off"
              required
              maxLength={200}
            />
            <p className="text-xs text-dim">
              Shown as <b>Unverified</b>. It doesn&apos;t give the verified badge or live chat identity, and a verified owner of the same channel replaces it.
            </p>
          </ActionForm>
        </details>
      ) : null}

      {ytError ? (
        <p className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad" role="alert">
          {YT_ERRORS[ytError] ?? YT_ERRORS.oauth}
        </p>
      ) : null}

      {ytStatus === "connected" ? (
        <p className="rounded-xl border border-ok/40 bg-ok/10 px-3 py-2 text-xs text-ok" role="status">
          YouTube channel ownership verified with Google. You stayed signed in with your existing account.
        </p>
      ) : null}

      {pendingSelection ? (
        <div className="space-y-3 rounded-xl border border-ember/40 bg-ember/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold">Select your preferred YouTube channel</div>
              <p className="text-xs text-muted">
                Google returned {pendingSelection.channels.length} channels. Choose which channel to connect to your account.
              </p>
            </div>
            <form action={cancelYoutubeChannelSelectionAction.bind(null, pendingSelection.rawToken)}>
              <button className="btn btn-ghost btn-sm">Cancel</button>
            </form>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {pendingSelection.channels.map((ch) => (
              <div key={ch.channelId} className="flex items-center gap-3 rounded-xl border border-line bg-panel p-3">
                {ch.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={ch.avatarUrl} alt="" className="size-11 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[#FF0000]/15 text-[#FF4E45]">
                    <SocialIcon name="youtube" className="size-5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{ch.channelTitle}</div>
                  <div className="truncate text-xs text-muted">
                    {ch.channelHandle || ch.channelId}
                    {!ch.hiddenSubscriberCount && ch.subscriberCount !== null
                      ? ` · ${compact(ch.subscriberCount)} subs`
                      : " · subs hidden"}
                  </div>
                </div>
                <ActionForm action={confirmYoutubeChannelSelectionAction} submit="Select" submitClass="btn btn-fire btn-sm">
                  <input type="hidden" name="selection_token" value={pendingSelection.rawToken} />
                  <input type="hidden" name="channel_id" value={ch.channelId} />
                </ActionForm>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {connection ? (
        <div className="space-y-4">
          {connection.lastError ? (
            <div className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" />
              <span>{connection.lastError}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-panel p-4">
            {connection.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={connection.avatarUrl} alt={connection.channelTitle} className="size-14 shrink-0 rounded-full object-cover ring-2 ring-[#FF4E45]/40" />
            ) : (
              <span className="grid size-14 shrink-0 place-items-center rounded-full bg-[#FF0000]/15 text-[#FF4E45]">
                <SocialIcon name="youtube" className="size-6" />
              </span>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="truncate font-display text-lg font-bold">{connection.channelTitle}</div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                {connection.channelHandle ? <span>{connection.channelHandle}</span> : null}
                <span className="font-mono text-dim">{connection.channelId}</span>
              </div>
              <div className="truncate text-xs">
                <a
                  href={connection.channelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-ember-2 hover:underline"
                >
                  {connection.channelUrl}
                </a>
              </div>
            </div>
            <a
              href={connection.channelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-fire btn-sm"
            >
              <ExternalLink className="size-3.5" /> Visit Channel
            </a>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-line bg-panel/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-dim">Subscribers</div>
              <div className="mt-1 font-display text-xl font-bold">
                {connection.hiddenSubscriberCount
                  ? "Hidden"
                  : connection.subscriberCount !== null
                    ? compact(connection.subscriberCount)
                    : "Unavailable"}
              </div>
            </div>
            <div className="rounded-xl border border-line bg-panel/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-dim">Total views</div>
              <div className="mt-1 font-display text-xl font-bold">
                {connection.viewCount !== null ? compact(connection.viewCount) : "Unavailable"}
              </div>
            </div>
            <div className="col-span-2 rounded-xl border border-line bg-panel/60 p-3 sm:col-span-1">
              <div className="text-[11px] uppercase tracking-wider text-dim">Public videos</div>
              <div className="mt-1 font-display text-xl font-bold">
                {connection.videoCount !== null ? compact(connection.videoCount) : "Unavailable"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-dim">
            <span>Connected {fmtDateTime(connection.connectedAt)}</span>
            <span>
              Last synced {fmtDateTime(connection.lastSyncedAt)} ({timeAgo(connection.lastSyncedAt)})
            </span>
          </div>

          {canShowOnProfile && connection.status === "connected" ? (
            <div className="rounded-xl border border-line bg-panel/40 p-3">
              <ActionForm
                action={setMemberYoutubeVisibilityAction}
                submit="Save visibility"
                submitClass="btn btn-ghost btn-sm"
                className="gap-3"
              >
                <label className="flex items-start gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    name="public_visible"
                    defaultChecked={connection.publicVisible}
                    className="check mt-0.5"
                  />
                  <span>
                    <span className="font-medium text-text">Show on my public gaming profile</span>
                    <span className="block text-xs text-muted">
                      Displays your verified YouTube channel card &amp; Verified YouTube badge on your guild profile page.
                    </span>
                  </span>
                </label>
              </ActionForm>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <ActionForm action={refreshMemberYoutubeAction} submit="Refresh" submitClass="btn btn-ghost btn-sm" className="gap-2">
              <span className="sr-only">Refresh YouTube channel statistics</span>
            </ActionForm>
            {googleReady && !unverified ? <YoutubeVerifyButton next={nextPath} reconnect /> : null}
            <ActionButton
              action={disconnectMemberYoutubeAction}
              className="btn btn-ghost btn-sm text-bad"
              confirm="Disconnect this YouTube channel from your account? Your website login session stays active."
            >
              Disconnect
            </ActionButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
