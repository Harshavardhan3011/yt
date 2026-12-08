import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Mail } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { defaultDashboardPath } from "@/lib/auth/roles";
import { missingLinks } from "@/lib/dash-nav";
import { SocialIcon } from "@/components/site/social-icon";
import { GoogleAuthButton } from "@/components/google-auth-button";
import { DiscordCode, EmailChange } from "@/app/dashboard/security/parts";

export const metadata = { title: "Connect your accounts" };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  linked_elsewhere: "That Discord account is already linked to another PAVANI GAMING user.",
  oauth: "Discord linking failed. Try again.",
  oauth_state: "Discord linking session expired. Tap Link Discord again.",
  cancelled: "Discord linking was cancelled.",
  network: "Temporary connection issue. Your existing login session is still safe — try again.",
};

export default async function ConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; linked?: string }>;
}) {
  const sp = await searchParams;
  const { user: u } = await requireUser("/account/connect");
  const need = missingLinks(u);
  const emailDone = !need?.email;
  const discordDone = !need?.discord;
  const completedSteps = (emailDone ? 1 : 0) + (discordDone ? 1 : 0);
  const dashboardHref = defaultDashboardPath(u.roles);

  if (!need && !sp.error && !sp.linked) redirect(dashboardHref);

  return (
    <div>
      <div className="eyebrow mb-3">Guildmate setup · {completedSteps} of 2 verified</div>
      <h1 className="h-display text-4xl">Connect your accounts</h1>
      <p className="mt-2 text-muted">
        Every TEAM PG guildmate links an email and their Discord. Your progress is saved automatically — if you leave mid-setup, you&apos;ll resume right from the remaining step.
      </p>
      {sp.error ? (
        <p className="mt-4 rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">
          {ERRORS[sp.error] ?? "Something went wrong."}
        </p>
      ) : null}
      {sp.linked ? (
        <p className="mt-4 rounded-xl border border-ok/40 bg-ok/10 px-4 py-3 text-sm text-ok">
          {sp.linked === "google" ? "Google" : "Discord"} account verified and saved to your profile.
        </p>
      ) : null}

      <ol className="mt-8 grid gap-4">
        <li className="card p-5">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl border border-line-2 bg-panel-2">
              <Mail className="size-5 text-ember" />
            </span>
            <div className="flex-1">
              <div className="font-semibold">1 · Email</div>
              <div className="text-xs text-muted">
                {emailDone ? `${u.email} (verified)` : "Add an email and confirm it with a 6-digit code."}
              </div>
            </div>
            {emailDone ? <CheckCircle2 className="size-5 text-ok" /> : null}
          </div>
          {emailDone ? null : (
            <div className="mt-4">
              <EmailChange current={u.email} />
            </div>
          )}
        </li>

        <li className="card p-5">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-[#5865F2]">
              <SocialIcon name="discord" className="size-5 text-white" />
            </span>
            <div className="flex-1">
              <div className="font-semibold">2 · Discord</div>
              <div className="text-xs text-muted">
                {discordDone ? `Linked (${u.discord_username || "Discord account"})` : "Link your Discord account to sync guild roles."}
              </div>
            </div>
            {discordDone ? (
              <CheckCircle2 className="size-5 text-ok" />
            ) : (
              <a
                href={`/api/auth/discord?mode=link&next=${encodeURIComponent("/account/connect")}`}
                className="btn btn-fire btn-sm"
              >
                Link Discord
              </a>
            )}
          </div>
          {discordDone ? null : (
            <div className="mt-4 border-t border-line pt-4">
              <DiscordCode />
            </div>
          )}
        </li>

        <li className="card p-5">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl border border-line-2 bg-panel-2 text-sm font-bold">
              G
            </span>
            <div className="flex-1">
              <div className="font-semibold">Optional · Google quick sign-in</div>
              <div className="text-xs text-muted">
                {u.google_id ? "Google account linked for 1-tap persistent login." : "Link Google to restore your session easily on mobile or desktop."}
              </div>
            </div>
            {u.google_id ? (
              <CheckCircle2 className="size-5 text-ok" />
            ) : (
              <GoogleAuthButton
                mode="link"
                next="/account/connect?linked=google"
                label="Link Google"
                className="btn btn-ghost btn-sm"
                showErrorInline
              />
            )}
          </div>
        </li>
      </ol>

      <div className="mt-8">
        {need ? (
          <p className="text-sm text-dim">
            Complete {need.email && need.discord ? "both required steps" : need.email ? "Email verification (Step 1)" : "Discord linking (Step 2)"} above to open your dashboard.
          </p>
        ) : (
          <Link href={dashboardHref} className="btn btn-fire">
            Continue to dashboard
          </Link>
        )}
      </div>
    </div>
  );
}
