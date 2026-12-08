import { SiteNav } from "@/components/site/nav";
import { SiteFooter } from "@/components/site/footer";
import { ScrollFX } from "@/components/site/scroll-fx";
import { getChannel, getLiveState } from "@/lib/youtube";
import { getSettings } from "@/lib/settings";
import { getSession, isStaff } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { kickJobs } from "@/lib/kick";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [ch, live, settings, session] = await Promise.all([
    getChannel().catch(() => null),
    getLiveState().catch(() => null),
    getSettings(["social", "features"]).catch(() => ({ social: {}, features: null }) as any),
    getSession().catch(() => null),
  ]);
  const unread = session
    ? await sql<{ n: number }[]>`select count(*)::int as n from notifications where user_id = ${session.user.id} and read_at is null`
        .then((r) => r[0]?.n ?? 0)
        .catch(() => 0)
    : 0;
  kickJobs();

  if (settings.features?.maintenance && !isStaff(session?.user)) {
    return (
      <main className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <div className="eyebrow">Maintenance</div>
          <h1 className="h-display mt-3 text-5xl text-fire">Back soon</h1>
          <p className="mt-4 text-muted">The website is being upgraded. Catch the latest on YouTube meanwhile.</p>
          <a className="btn btn-fire mt-6" href="https://www.youtube.com/@PAVANI_GAMING">Open YouTube</a>
        </div>
      </main>
    );
  }

  return (
    <>
      <ScrollFX />
      <SiteNav
        live={live?.status ?? "offline"}
        avatar={ch?.avatar ?? null}
        user={session ? { name: session.user.display_name, avatar: session.user.avatar_url } : null}
        unread={unread}
      />
      <main id="main">{children}</main>
      <SiteFooter social={settings.social ?? {}} channelTitle={ch?.title ?? "PAVANI GAMING"} avatar={ch?.avatar ?? null} />
    </>
  );
}
