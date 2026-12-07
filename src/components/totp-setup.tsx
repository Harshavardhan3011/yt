"use client";
import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Download } from "lucide-react";
import { beginTotpSetup, confirmTotpSetup } from "@/app/actions/auth";
import { FormError, OtpInput } from "./auth-ui";

export function RecoveryCodes({ codes, done }: { codes: string[]; done?: string }) {
  const text = `PAVANI GAMING — 2FA recovery codes\nEach code works once. Keep them somewhere safe.\n\n${codes.join("\n")}\n`;
  return (
    <div className="grid gap-4">
      <div className="rounded-2xl border border-warn/40 bg-warn/10 p-4 text-sm text-warn">Save these recovery codes now. They are shown only once and let you sign in if you lose your phone.</div>
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-line bg-void/60 p-4 font-mono text-sm">
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigator.clipboard.writeText(text)}>
          <Copy className="size-4" /> Copy
        </button>
        <a className="btn btn-ghost btn-sm" download="pavani-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}>
          <Download className="size-4" /> Download
        </a>
        {done ? <Link href={done} className="btn btn-fire btn-sm ml-auto">I saved them — continue</Link> : null}
      </div>
    </div>
  );
}

export function TotpSetup({ done }: { done: string }) {
  const [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [state, action, pending] = useActionState(confirmTotpSetup, null);
  useEffect(() => {
    beginTotpSetup().then((r) => (r?.ok ? setSetup(r.data) : setErr(r?.error ?? "Couldn't start setup.")));
  }, []);
  if (state?.ok) return <RecoveryCodes codes={state.data.codes} done={done} />;
  return (
    <div className="grid gap-6">
      <ol className="grid gap-2 text-sm text-muted">
        <li>1. Install an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 2FAS…).</li>
        <li>2. Scan the QR code, or enter the setup key manually.</li>
        <li>3. Enter the 6-digit code the app shows.</li>
      </ol>
      {setup ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-panel p-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="2FA QR code" className="size-48 rounded-xl bg-white p-2" />
          <div className="text-center">
            <div className="text-xs text-muted">Setup key</div>
            <div className="select-all font-mono text-sm">{setup.secret}</div>
          </div>
        </div>
      ) : (
        <div className="h-64 animate-pulse rounded-2xl bg-panel" />
      )}
      <form action={action} className="grid gap-4">
        <OtpInput autoFocus={false} />
        <FormError msg={state?.error ?? err} />
        <button className="btn btn-fire" disabled={pending || !setup}>{pending ? "Verifying…" : "Turn on 2FA"}</button>
      </form>
    </div>
  );
}
