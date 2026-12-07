"use client";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type R = { ok?: boolean; error?: string; message?: string; data?: any } | null;
type Act = (prev: R, form: FormData) => Promise<R>;

/** Form bound to a server action with inline success / error feedback. */
export function ActionForm({
  action,
  children,
  className,
  submit,
  submitClass = "btn btn-fire",
  confirm,
  resetOnSuccess,
  render,
}: {
  action: Act;
  children?: ReactNode;
  className?: string;
  submit?: string;
  submitClass?: string;
  confirm?: string;
  resetOnSuccess?: boolean;
  render?: (state: R) => ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={ref}
      action={formAction}
      className={cn("grid gap-4", className)}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      {state?.error ? <p className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad" role="alert">{state.error}</p> : null}
      {state?.ok && state.message ? <p className="rounded-xl border border-ok/40 bg-ok/10 px-3 py-2 text-sm text-ok" role="status">{state.message}</p> : null}
      {state?.ok && state.data?.password ? (
        <div className="grid gap-2 rounded-xl border border-ember/50 bg-ember/10 p-4 text-sm">
          <div className="font-semibold text-ember-2">One-time login details</div>
          {state.data.uid ? <div className="flex flex-wrap items-center gap-2">Free Fire UID: <CopyText text={String(state.data.uid)} /></div> : null}
          <div className="flex flex-wrap items-center gap-2">Temporary password: <CopyText text={String(state.data.password)} /></div>
          <div className="text-xs text-muted">They log in with their Free Fire UID on the normal login page, then must set a new password.</div>
        </div>
      ) : null}
      {render ? render(state) : null}
      {submit ? (
        <div>
          <button className={submitClass} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {submit}
          </button>
        </div>
      ) : null}
    </form>
  );
}

/** One-click action button (hidden fields + optional confirm). Errors show inline next to it. */
export function ActionButton({
  action,
  fields = {},
  children,
  className = "btn btn-ghost btn-sm",
  confirm,
  title,
}: {
  action: Act;
  fields?: Record<string, string | number | boolean | null | undefined>;
  children: ReactNode;
  className?: string;
  confirm?: string;
  title?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form
      action={formAction}
      className="inline-flex items-center gap-2"
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {Object.entries(fields).map(([k, v]) => (v === null || v === undefined ? null : <input key={k} type="hidden" name={k} value={String(v)} />))}
      <button className={className} disabled={pending} title={title}>
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
        {children}
      </button>
      {state?.error ? <span className="text-xs text-bad">{state.error}</span> : null}
    </form>
  );
}

export function Toggle({ name, defaultChecked, label, hint }: { name: string; defaultChecked?: boolean; label: string; hint?: string }) {
  const [on, setOn] = useState(!!defaultChecked);
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-line bg-void/40 px-4 py-3">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
      <input type="hidden" name={name} value={on ? "on" : "off"} />
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => setOn((v) => !v)}
        className={cn("relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition", on ? "bg-ember" : "bg-line-2")}
      >
        <span className={cn("absolute top-0.5 size-5 rounded-full bg-white transition-all", on ? "left-[22px]" : "left-0.5")} />
      </button>
    </label>
  );
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cn("field", className)}>
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="text-xs text-dim">{hint}</span> : null}
    </label>
  );
}

/** Copy-to-clipboard text (used for one-time temp passwords and link codes). */
export function CopyText({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-2 rounded-lg border border-line-2 bg-void/60 px-3 py-1.5 font-mono text-sm"
      onClick={() => {
        navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {text} <span className="text-xs text-muted">{done ? "copied" : "copy"}</span>
    </button>
  );
}
