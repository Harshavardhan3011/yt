"use client";
import { useActionState, useState, useTransition, use } from "react";
import { MailCheck } from "lucide-react";
import { resendOtpAction, verifyEmailAction } from "@/app/actions/auth";
import { FormError, FormOk, OtpInput, useCooldown } from "@/components/auth-ui";

export default function VerifyPage({ searchParams }: { searchParams: Promise<{ email?: string; next?: string }> }) {
  const { email = "", next = "/dashboard" } = use(searchParams);
  const [state, action, pending] = useActionState(verifyEmailAction, null);
  const [cool, setCool] = useCooldown(60);
  const [info, setInfo] = useState<string | null>(null);
  const [sending, start] = useTransition();
  return (
    <div>
      <MailCheck className="size-12 text-ember" />
      <h1 className="h-display mt-4 text-4xl">Check your email</h1>
      <p className="mt-2 text-muted">
        We sent a 6-digit code to <b className="text-text">{email || "your email"}</b>. It expires in 10 minutes.
      </p>
      <form action={action} className="mt-8 grid gap-4">
        <input type="hidden" name="email" value={email} />
        <input type="hidden" name="next" value={next} />
        <OtpInput />
        <FormOk msg={info} />
        <FormError msg={state?.error} />
        <button className="btn btn-fire" disabled={pending}>{pending ? "Verifying…" : "Verify email"}</button>
      </form>
      <button
        className="btn btn-ghost btn-sm mt-4 w-full"
        disabled={cool > 0 || sending || !email}
        onClick={() =>
          start(async () => {
            const r = await resendOtpAction(email, "verify_email");
            setInfo(r?.message ?? null);
            if (r?.error) setInfo(r.error);
            setCool(r?.cooldown ?? 60);
          })
        }
      >
        {cool > 0 ? `Resend code in ${cool}s` : "Resend code"}
      </button>
      <p className="mt-4 text-center text-xs text-dim">Can&apos;t find it? Check spam/promotions.</p>
    </div>
  );
}
