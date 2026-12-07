"use client";
import { useActionState } from "react";
import Link from "next/link";
import { changePasswordAction } from "@/app/actions/auth";
import { FormError, FormOk, PasswordInput } from "./auth-ui";

export function ChangePasswordForm({ forced }: { forced?: boolean }) {
  const [state, action, pending] = useActionState(changePasswordAction, null);
  return (
    <form action={action} className="grid gap-4">
      <label className="field">
        <span className="label">{forced ? "Temporary password" : "Current password"}</span>
        <PasswordInput name="current" />
      </label>
      <label className="field">
        <span className="label">New password</span>
        <PasswordInput name="password" autoComplete="new-password" minLength={8} />
      </label>
      <label className="field">
        <span className="label">Confirm new password</span>
        <PasswordInput name="confirm" autoComplete="new-password" minLength={8} />
      </label>
      <FormError msg={state?.error} />
      <FormOk msg={state?.message} />
      {state?.ok && forced ? (
        <Link href="/dashboard" className="btn btn-fire">Continue to dashboard</Link>
      ) : (
        <button className="btn btn-fire" disabled={pending}>{pending ? "Saving…" : "Update password"}</button>
      )}
    </form>
  );
}
