"use client";
import { useActionState, useState, useTransition, use } from "react";
import { resendOtpAction, resetPasswordAction } from "@/app/actions/auth";
import { FormError, FormOk, OtpInput, PasswordInput, useCooldown } from "@/components/auth-ui";

export default function ResetPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email: initial = "" } = use(searchParams);
  const [email, setEmail] = useState(initial);
  const [state, action, pending] = useActionState(resetPasswordAction, null);
  const [cool, setCool] = useCooldown(60);
  const [info, setInfo] = useState<string | null>(null);
  const [sending, start] = useTransition();
  return (
    <div>
      <h1 className="h-display text-4xl">Reset password</h1>
      <p className="mt-2 text-muted">If an account matches, a 6-digit code was sent{initial ? <> to <b className="text-text">{initial.replace(/(.{2}).+(@.+)/, "$1•••$2")}</b></> : ""}.</p>
      <form action={action} className="mt-8 grid gap-4">
        {initial ? <input type="hidden" name="email" value={email} /> : (
          <label className="field">
            <span className="label">Email</span>
            <input name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
          </label>
        )}
        <span className="label">Code</span>
        <OtpInput />
        <label className="field">
          <span className="label">New password</span>
          <PasswordInput autoComplete="new-password" minLength={8} />
        </label>
        <FormOk msg={info} />
        <FormError msg={state?.error} />
        <button className="btn btn-fire" disabled={pending}>{pending ? "Saving…" : "Set new password"}</button>
      </form>
      <button
        className="btn btn-ghost btn-sm mt-4 w-full"
        disabled={cool > 0 || sending || !email}
        onClick={() => start(async () => { const r = await resendOtpAction(email, "reset_password"); setInfo(r?.message ?? r?.error ?? null); setCool(r?.cooldown ?? 60); })}
      >
        {cool > 0 ? `Resend code in ${cool}s` : "Resend code"}
      </button>
    </div>
  );
}
