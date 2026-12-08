"use client";
import { useActionState, useState } from "react";
import { confirmEmailChange, disableTotp, regenerateRecoveryCodes, startEmailChange } from "@/app/actions/auth";
import { discordLinkCode } from "@/app/actions/me";
import { createYtLinkCode } from "@/app/actions/ytbot";
import { FormError, FormOk, OtpInput, PasswordInput } from "@/components/auth-ui";
import { RecoveryCodes } from "@/components/totp-setup";
import { CopyText } from "@/components/dash/form";

export function EmailChange({ current }: { current: string | null }) {
  const [start, startAct, p1] = useActionState(startEmailChange, null);
  const [conf, confAct, p2] = useActionState(confirmEmailChange, null);
  const [email, setEmail] = useState("");
  if (conf?.ok) return <FormOk msg={conf.message} />;
  if (start?.ok)
    return (
      <form action={confAct} className="grid gap-3">
        <p className="text-sm text-muted">Enter the code sent to <b className="text-text">{start.data.email}</b>.</p>
        <input type="hidden" name="email" value={start.data.email} />
        <OtpInput />
        <FormError msg={conf?.error} />
        <button className="btn btn-fire" disabled={p2}>Confirm new email</button>
      </form>
    );
  return (
    <form action={startAct} className="grid gap-3">
      <p className="text-sm text-muted">Current: {current ?? "none"}</p>
      <input name="email" type="email" required placeholder="new@email.com" value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
      <PasswordInput placeholder="Current password" />
      <FormError msg={start?.error} />
      <div>
        <button className="btn btn-ghost" disabled={p1}>Send code</button>
      </div>
    </form>
  );
}

export function TwoFactorManage({ required }: { required: boolean }) {
  const [regen, regenAct, p1] = useActionState(regenerateRecoveryCodes, null);
  const [dis, disAct, p2] = useActionState(disableTotp, null);
  if (regen?.ok) return <RecoveryCodes codes={regen.data.codes} />;
  if (dis?.ok) return <FormOk msg={dis.message} />;
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <form action={regenAct} className="grid gap-3">
        <div className="text-sm font-semibold">New recovery codes</div>
        <p className="text-xs text-muted">Old codes stop working immediately.</p>
        <OtpInput autoFocus={false} />
        <FormError msg={regen?.error} />
        <button className="btn btn-ghost btn-sm" disabled={p1}>Generate new codes</button>
      </form>
      {required ? (
        <div className="rounded-xl border border-line p-4 text-sm text-muted">Two-factor authentication is mandatory for your role and can&apos;t be turned off.</div>
      ) : (
        <form action={disAct} className="grid gap-3">
          <div className="text-sm font-semibold">Turn off 2FA</div>
          <p className="text-xs text-muted">Enter a current authenticator code.</p>
          <OtpInput autoFocus={false} />
          <FormError msg={dis?.error} />
          <button className="btn btn-danger btn-sm" disabled={p2}>Turn off</button>
        </form>
      )}
    </div>
  );
}

export function DiscordCode() {
  const [st, act, pending] = useActionState(discordLinkCode, null);
  return (
    <form action={act} className="grid gap-3">
      {st?.ok ? (
        <div className="text-sm text-muted">
          In the PAVANI GAMING Discord, run <code className="rounded bg-void px-1.5 py-0.5 text-text">/link {st.data.code}</code> within 10 minutes. <CopyText text={`/link ${st.data.code}`} />
        </div>
      ) : null}
      <FormError msg={st?.error} />
      <div>
        <button className="btn btn-ghost btn-sm" disabled={pending}>{st?.ok ? "New code" : "Get a /link code"}</button>
      </div>
    </form>
  );
}

/** Link a YouTube channel: viewer types !link CODE in PAVANI's live chat (Bujjiii bot verifies it). */
export function YouTubeCode() {
  const [st, act, pending] = useActionState(createYtLinkCode, null);
  return (
    <form action={act} className="grid gap-3">
      {st?.ok ? (
        <div className="text-sm text-muted">
          In PAVANI&apos;s YouTube live chat, type <code className="rounded bg-void px-1.5 py-0.5 text-text">!link {st.data.code}</code> within 15 minutes. <CopyText text={`!link ${st.data.code}`} />
        </div>
      ) : null}
      <FormError msg={st?.error} />
      <div>
        <button className="btn btn-ghost btn-sm" disabled={pending}>{st?.ok ? "New code" : "Get a !link code"}</button>
      </div>
    </form>
  );
}
