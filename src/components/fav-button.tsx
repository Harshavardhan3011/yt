"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { toggleFavourite } from "@/app/actions/community";

export function FavButton({ videoId, initial, signedIn }: { videoId: string; initial: boolean; signedIn: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!signedIn) return router.push(`/login?next=/videos/${videoId}`);
        start(async () => {
          const r = await toggleFavourite(videoId);
          if (r.ok) setOn(!!r.on);
        });
      }}
      className="btn btn-ghost btn-sm"
      aria-pressed={on}
    >
      <Heart className={`size-4 ${on ? "fill-blaze text-blaze" : ""}`} />
      {on ? "Saved" : "Save"}
    </button>
  );
}
