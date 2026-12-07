import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { getChannel } from "@/lib/youtube";
import { GradientField } from "@/components/site/gradient-field";
import { ThemeToggle } from "@/components/theme-toggle";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const ch = await getChannel().catch(() => null);
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative m-3 hidden overflow-hidden rounded-[28px] border border-line lg:block">
        <GradientField />
        <div className="relative flex h-full flex-col justify-between p-10 xl:p-12">
          <Link href="/" className="flex items-center gap-3">
            {ch?.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={ch.avatar} alt="" className="size-10 rounded-full ring-1 ring-line-2" />
            ) : null}
            <span className="font-display text-lg font-bold tracking-tight">{ch?.title ?? "PAVANI GAMING"}</span>
          </Link>
          <div>
            <h1 className="h-display text-6xl xl:text-7xl">Squad up.</h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted">Daily XP, live alerts, guild dashboards and squad analytics — one login.</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-dim">
            <ShieldCheck className="size-4" /> Protected with email verification and two-factor sign-in
          </div>
        </div>
      </aside>
      <main className="relative flex items-center justify-center px-5 py-12 sm:px-10">
        <ThemeToggle className="absolute right-4 top-4" />
        <div className="relative w-full max-w-md">
          <Link href="/" className="mb-8 flex items-center gap-3 lg:hidden">
            {ch?.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={ch.avatar} alt="" className="size-10 rounded-full ring-1 ring-line-2" />
            ) : null}
            <span className="font-display font-bold tracking-tight">{ch?.title ?? "PAVANI GAMING"}</span>
          </Link>
          {children}
        </div>
      </main>
    </div>
  );
}
