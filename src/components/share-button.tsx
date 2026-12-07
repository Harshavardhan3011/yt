"use client";
import { useState } from "react";
import { Share2, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export function ShareButton({ url, title, className }: { url: string; title: string; className?: string }) {
  const [done, setDone] = useState(false);
  async function share() {
    const full = url.startsWith("http") ? url : `${location.origin}${url}`;
    try {
      if (navigator.share) await navigator.share({ title, url: full });
      else {
        await navigator.clipboard.writeText(full);
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }
    } catch {
      /* cancelled */
    }
  }
  return (
    <button onClick={share} className={cn("btn btn-ghost btn-sm", className)} type="button">
      {done ? <Check className="size-4" /> : <Share2 className="size-4" />}
      {done ? "Link copied" : "Share"}
    </button>
  );
}
