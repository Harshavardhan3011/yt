"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { registerAction } from "@/app/actions/auth";
import { FormError, PasswordInput } from "@/components/auth-ui";
import { GoogleAuthButton } from "@/components/google-auth-button";
import { SocialIcon } from "@/components/site/social-icon";

export default function RegisterPage() {
  const [state, action, pending] = useActionState(registerAction, null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  return (
    <div>
      <h1 className="h-display text-5xl">Join as a fan</h1>
      <p className="mt-2 text-muted">Earn daily XP, unlock badges, vote in polls and get live alerts.</p>
      <form action={action} className="mt-8 grid gap-4">
        <label className="field">
          <span className="label">Name or username</span>
          <input name="name" required minLength={2} maxLength={40} autoComplete="nickname" className="input" />
        </label>
        <label className="field">
          <span className="label">Email</span>
          <input name="email" type="email" required autoComplete="email" className="input" />
        </label>
        <label className="field">
          <span className="label">Password</span>
          <PasswordInput autoComplete="new-password" minLength={8} placeholder="8+ characters, letters & a number" />
        </label>
        <label className="flex items-start gap-3 text-sm text-muted">
          <input type="checkbox" name="terms" required className="check mt-0.5" />
          <span>
            I agree to the <Link href="/terms" className="text-ember-2 underline">terms</Link> and <Link href="/privacy" className="text-ember-2 underline">privacy policy</Link>.
          </span>
        </label>
        <FormError msg={oauthError ?? state?.error} />
        <button className="btn btn-fire" disabled={pending}>{pending ? "Creating…" : "Create account"}</button>
        <p className="text-xs text-dim">We&apos;ll email you a 6-digit code to verify your address. We never send marketing email.</p>
      </form>
      <div className="my-6 flex items-center gap-3 text-xs text-dim">
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <GoogleAuthButton mode="login" next="/dashboard" onError={setOauthError} />
        <a href="/api/auth/discord" className="btn btn-ghost">
          <SocialIcon name="discord" className="size-4 text-[#5865F2]" /> Discord
        </a>
      </div>
      <p className="mt-8 text-center text-sm text-muted">
        Already have an account? <Link href="/login" className="font-semibold text-ember-2">Login</Link>
      </p>
      <p className="mt-2 text-center text-xs text-dim">Guildmates don&apos;t register — log in with your Free Fire UID and the password from your guild leader.</p>
    </div>
  );
}
