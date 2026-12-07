"use client";
import { useActionState, useState, useTransition } from "react";
import { ShieldCheck } from "lucide-react";
import { logoutAction, sendLoginEmailCode, twoFactorAction } from "@/app/actions/auth";
import { FormError, FormOk, OtpInput, useCooldown } from "@/components/auth-ui";
import { cn } from "@/lib/utils";

export function TwoFactorForm({ next, hasEmail }: { next: string; hasEmail: boolean }) {
  const [method, setMethod] = useState<"totp" | "recovery" | "email">("totp");
  const [state, action, pending] = useActionState(twoFactorAction, null);
  const [cool, setCool] = useCooldown(0);
  const [info, setInfo] = useState<string | null>(null);
  const [sending, start] = useTransition();
  return (
    <div>
      <ShieldCheck className="size-12 text-ember" />
      <h1 className="h-display mt-4 text-4xl">Two-factor check</h1>
      <p className="mt-2 text-muted">
        {method === "totp" ? "Enter the 6-digit code from your authenticator app." : method === "recovery" ? "Enter one of your saved recovery codes." : "Enter the code we emailed you."}
      </p>
      <div className="mt-6 flex flex-wrap gap-2 text-xs">
        {(["totp", "recovery", ...(hasEmail ? ["email"] : [])] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMethod(m as any)} className={cn("chip px-3 py-1.5", method === m && "chip-fire")}>
            {m === "totp" ? "Authenticator" : m === "recovery" ? "Recovery code" : "Email code"}
          </button>
        ))}
      </div>
      <form action={action} className="mt-6 grid gap-4" key={method}>
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="method" value={method} />
        {method === "recovery" ? <input name="code" required placeholder="ABCD-EFGH" className="input text-center font-mono text-lg" autoFocus /> : <OtpInput />}
        {method === "email" ? (
          <button
            type="button"
            disabled={cool > 0 || sending}
            onClick={() =>
              start(async () => {
                const r = await sendLoginEmailCode();
                setInfo(r?.message ?? r?.error ?? null);
                setCool(r?.cooldown ?? 60);
              })
            }
            className="btn btn-ghost btn-sm"
          >
            {cool > 0 ? `Resend in ${cool}s` : "Send code to my email"}
          </button>
        ) : null}
        <FormOk msg={info} />
        <FormError msg={state?.error} />
        <button className="btn btn-fire" disabled={pending}>{pending ? "Verifying…" : "Verify"}</button>
      </form>
      <form action={logoutAction} className="mt-6 text-center">
        <button className="text-sm text-muted underline">Cancel and log out</button>
      </form>
    </div>
  );
}
