"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { Gamepad2 } from "lucide-react";
import { loginAction } from "@/app/actions/auth";
import { FormError, FormOk, PasswordInput } from "@/components/auth-ui";
import { SocialIcon } from "@/components/site/social-icon";
import { cn } from "@/lib/utils";

/** One login for everyone — fans, guildmates (Free Fire UID) and staff. The account decides what opens next. */
export function LoginForm({ next, notice, error, google, discord }: { next: string; notice: string | null; error: string | null; google: boolean; discord: boolean }) {
  const [state, action, pending] = useActionState(loginAction, null);
  const [id, setId] = useState("");
  const looksLikeUid = /^\d[\d\s]{4,19}$/.test(id.trim());

  return (
    <div>
      <h1 className="h-display text-5xl">Login</h1>
      <p className="mt-2 text-muted">Welcome back to the squad.</p>

      <form action={action} className="mt-8 grid gap-4">
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span className="label">Email, username or Free Fire UID</span>
          <input
            name="identifier"
            required
            value={id}
            onChange={(e) => setId(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com or 1234567890"
            className={cn("input", looksLikeUid && "font-mono")}
          />
        </label>
        <label className="field">
          <span className="label flex justify-between">
            Password
            <Link href="/forgot" className="text-ember-2">Forgot?</Link>
          </span>
          <PasswordInput placeholder={looksLikeUid ? "Temporary or your own password" : undefined} />
        </label>
        {looksLikeUid ? (
          <p className="flex items-start gap-2 rounded-2xl border border-line bg-panel px-3.5 py-3 text-xs text-muted">
            <Gamepad2 className="mt-px size-4 shrink-0 text-ember-2" />
            Guildmate? First time, use the temporary password from your guild leader — you&apos;ll set your own right after.
          </p>
        ) : null}
        <FormOk msg={notice} />
        <FormError msg={state?.error ?? error} />
        <button className="btn btn-fire w-full" disabled={pending}>{pending ? "Checking…" : "Login"}</button>
      </form>

      {google || discord ? (
        <>
          <div className="my-6 flex items-center gap-3 text-xs text-dim">
            <span className="h-px flex-1 bg-line" /> or continue with <span className="h-px flex-1 bg-line" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {google ? (
              <a href={`/api/auth/google?next=${encodeURIComponent(next)}`} className="btn btn-ghost">
                <svg viewBox="0 0 24 24" className="size-4" aria-hidden><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"/></svg>
                Google
              </a>
            ) : null}
            {discord ? (
              <a href={`/api/auth/discord?next=${encodeURIComponent(next)}`} className="btn btn-ghost">
                <SocialIcon name="discord" className="size-4 text-[#5865F2]" /> Discord
              </a>
            ) : null}
          </div>
        </>
      ) : null}

      <p className="mt-8 text-center text-sm text-muted">
        New here? <Link href="/register" className="font-semibold text-ember-2">Create a fan account</Link>
      </p>
    </div>
  );
}
