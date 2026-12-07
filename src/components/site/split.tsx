import { cn } from "@/lib/utils";

/** Headline whose words rise out of a line mask as it scrolls in (ScrollFX animates `.w`). Server-safe. */
export function Split({ text, className, delay, as: Tag = "span" }: { text: string; className?: string; delay?: number; as?: "span" | "h1" | "h2" | "h3" | "div" }) {
  const words = text.split(" ");
  return (
    <Tag className={cn("inline-block", className)} data-split="" data-delay={delay} aria-label={text}>
      {words.map((w, wi) => (
        <span key={wi} className="inline-block overflow-hidden pb-[0.12em] -mb-[0.12em] align-bottom" aria-hidden>
          <span className="w inline-block will-change-transform">
            {w}
            {wi < words.length - 1 ? " " : ""}
          </span>
        </span>
      ))}
    </Tag>
  );
}
