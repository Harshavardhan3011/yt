"use client";
import { useActionState } from "react";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { forgotAction } from "@/app/actions/auth";
import { FormError } from "@/components/auth-ui";

export default function ForgotPage() {
  const [state, action, pending] = useActionState(forgotAction, null);
  return (
    <div>
      <KeyRound className="size-12 text-ember" />
      <h1 className="h-display mt-4 text-4xl">Forgot password</h1>
      <p className="mt-2 text-muted">Enter your email, username or Free Fire UID. We&apos;ll email a reset code to the linked address.</p>
      <form action={action} className="mt-8 grid gap-4">
        <input name="identifier" required placeholder="you@example.com or UID" className="input" autoComplete="username" />
        <FormError msg={state?.error} />
        <button className="btn btn-fire" disabled={pending}>{pending ? "Sending…" : "Send reset code"}</button>
      </form>
      <p className="mt-6 text-sm text-muted">Guildmate without an email? Ask your guild leader to reset your password from the leader dashboard.</p>
      <Link href="/login" className="mt-6 block text-center text-sm text-ember-2">Back to login</Link>
    </div>
  );
}
