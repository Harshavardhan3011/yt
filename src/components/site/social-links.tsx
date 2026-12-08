import { ArrowUpRight } from "lucide-react";
import { SocialIcon } from "@/components/site/social-icon";
import { cn } from "@/lib/utils";

export type SocialEntry = { key: string; url: string; label: string };

const BLURB: Record<string, string> = {
  youtube: "Live streams, videos & Shorts",
  instagram: "Reels, clips & updates",
  discord: "Chat, alerts & the community",
  website: "Everything PAVANI in one place",
  x: "Quick updates",
  facebook: "Posts & videos",
  whatsapp: "Channel updates",
  telegram: "Channel updates",
  threads: "Posts & chats",
};

/**
 * Official social links (from lib/social → settings["social"]). Every link opens in a new tab with
 * rel="noopener noreferrer". Variants: round icons (footer, menu), pill buttons (heroes), cards (contact, dashboards).
 */
export function SocialLinks({
  links,
  variant = "icons",
  className,
  handles = {},
}: {
  links: SocialEntry[];
  variant?: "icons" | "buttons" | "cards";
  className?: string;
  /** extra line under a card, e.g. { instagram: "@pavanigaming_27" } */
  handles?: Record<string, string | undefined>;
}) {
  if (!links.length) return null;
  if (variant === "icons")
    return (
      <div className={cn("flex flex-wrap gap-1.5", className)}>
        {links.map((l) => (
          <a key={l.key} href={l.url} target="_blank" rel="noopener noreferrer" aria-label={`PAVANI GAMING on ${l.label} (opens in a new tab)`} title={l.label}
            className="grid size-10 place-items-center rounded-full border border-line-2 text-muted transition hover:border-ember/60 hover:text-text">
            <SocialIcon name={l.key} />
          </a>
        ))}
      </div>
    );
  if (variant === "buttons")
    return (
      <div className={cn("flex flex-wrap gap-2", className)}>
        {links.map((l) => (
          <a key={l.key} href={l.url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
            <SocialIcon name={l.key} className="size-4" /> {l.label}
          </a>
        ))}
      </div>
    );
  return (
    // callers that set their own grid columns (narrow sidebars, wide dashboards) replace the default
    <div className={cn("grid gap-3", !className?.includes("grid-cols") && "sm:grid-cols-2", className)}>
      {links.map((l) => (
        <a key={l.key} href={l.url} target="_blank" rel="noopener noreferrer"
          className="group card flex items-center gap-4 p-4 transition hover:border-ember/50">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ember/10 text-ember">
            <SocialIcon name={l.key} className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{l.label}</span>
            <span className="block truncate text-sm text-muted">{handles[l.key] ?? BLURB[l.key] ?? l.url}</span>
          </span>
          <ArrowUpRight className="size-4 shrink-0 text-dim transition group-hover:text-ember" />
        </a>
      ))}
    </div>
  );
}
