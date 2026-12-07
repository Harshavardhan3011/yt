"use client";
import { useActionState } from "react";
import { submitContact } from "@/app/actions/public";

export function ContactForm({ initialKind }: { initialKind: string }) {
  const [state, action, pending] = useActionState(submitContact, null);
  if (state?.ok)
    return (
      <div className="hud border border-ok/40 bg-panel p-8 text-center">
        <div className="font-display text-2xl font-bold">Message sent ✓</div>
        <p className="mt-2 text-muted">Thanks! The team will get back to you.</p>
      </div>
    );
  return (
    <form action={action} className="hud grid gap-4 border border-line bg-panel p-6 sm:p-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="field">
          <span className="label">Name</span>
          <input name="name" required maxLength={80} className="input" autoComplete="name" />
        </label>
        <label className="field">
          <span className="label">Email</span>
          <input name="email" type="email" required maxLength={160} className="input" autoComplete="email" />
        </label>
      </div>
      <label className="field">
        <span className="label">Enquiry type</span>
        <select name="kind" defaultValue={initialKind} className="select">
          <option value="general">General enquiry</option>
          <option value="collaboration">Collaboration</option>
          <option value="sponsorship">Sponsorship</option>
        </select>
      </label>
      <label className="field">
        <span className="label">Subject</span>
        <input name="subject" maxLength={140} className="input" />
      </label>
      <label className="field">
        <span className="label">Message</span>
        <textarea name="message" required minLength={10} maxLength={4000} className="textarea min-h-40" />
      </label>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      {state?.error ? <p className="text-sm text-bad">{state.error}</p> : null}
      <button className="btn btn-fire" disabled={pending}>{pending ? "Sending…" : "Send message"}</button>
    </form>
  );
}
