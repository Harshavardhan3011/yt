"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { registerForEvent } from "@/app/actions/events";

export function EventRegister({ eventId, signedIn, entered, label }: { eventId: string; signedIn: boolean; entered: boolean; label: string }) {
  const [done, setDone] = useState(entered);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!signedIn) return <Link href="/login" className="btn btn-fire">Login to {label.toLowerCase()}</Link>;
  if (done) return <span className="chip chip-ok">You&apos;re registered ✓</span>;
  return (
    <div>
      <button
        className="btn btn-fire"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await registerForEvent(eventId);
            if (r.ok) setDone(true);
            else setMsg(r.error ?? "Couldn't register.");
          })
        }
      >
        {pending ? "Registering…" : label}
      </button>
      {msg ? <p className="mt-2 text-sm text-bad">{msg}</p> : null}
    </div>
  );
}
