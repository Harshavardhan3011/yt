import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Mail } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { missingLinks } from "@/lib/dash-nav";
import { SocialIcon } from "@/components/site/social-icon";
import { DiscordCode, EmailChange } from "@/app/dashboard/security/parts";

export const metadata = { title: "Connect your accounts" };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  linked_elsewhere: "That Discord account is already linked to another PAVANI GAMING user.",
  oauth: "Discord sign-in failed. Try again.",
  cancelled: "Discord linking was cancelled.",
};

export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const { user: u } = await requireUser("/account/connect");
  const need = missingLinks(u);
  const emailDone = !need?.email;
  const discordDone = !need?.discord;

  if (!need && !sp.error) redirect("/dashboard");

  return (
    <div>
      <div className="eyebrow mb-3">Guildmate setup</div>
      <h1 className="h-display text-4xl">Connect your accounts</h1>
      <p className="mt-2 text-muted">
        Every TEAM PG guildmate links an email and their Discord. Email lets you log in and reset your password; Discord syncs your guild roles in the server.
      </p>
      {sp.error ? <p className="mt-4 rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{ERRORS[sp.error] ?? "Something went wrong."}</p> : null}

      <ol className="mt-8 grid gap-4">
        <li className="card p-5">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl border border-line-2 bg-panel-2"><Mail className="size-5 text-ember" /></span>
            <div className="flex-1">
              <div className="font-semibold">1 · Email</div>
              <div className="text-xs text-muted">{emailDone ? u.email : "Add an email and confirm it with a 6-digit code."}</div>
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
            <span className="grid size-10 place-items-center rounded-xl bg-[#5865F2]"><SocialIcon name="discord" className="size-5 text-white" /></span>
            <div className="flex-1">
              <div className="font-semibold">2 · Discord</div>
              <div className="text-xs text-muted">{discordDone ? `@${u.discord_username ?? "linked"}` : "Link the Discord account you use in the PAVANI GAMING server."}</div>
            </div>
            {discordDone ? (
              <CheckCircle2 className="size-5 text-ok" />
            ) : (
              <a href={`/api/auth/discord?mode=link&next=${encodeURIComponent("/account/connect")}`} className="btn btn-fire btn-sm">Link Discord</a>
            )}
          </div>
          {discordDone ? null : (
            <details className="mt-4 rounded-xl border border-line p-4">
              <summary className="cursor-pointer text-sm font-semibold">Or link from inside Discord</summary>
              <div className="mt-3"><DiscordCode /></div>
            </details>
          )}
        </li>
      </ol>

      <div className="mt-8">
        {need ? (
          <p className="text-sm text-dim">Finish both steps to open your dashboard.</p>
        ) : (
          <Link href="/dashboard" className="btn btn-fire">Continue to dashboard</Link>
        )}
      </div>
    </div>
  );
}
