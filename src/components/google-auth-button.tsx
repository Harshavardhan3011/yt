"use client";
import { useEffect, useState } from "react";
import { finishGoogleRedirect, signInWithGoogle } from "@/lib/firebase/client";
import { isFirebaseConfigured } from "@/lib/firebase/config";

type Props = {
  mode?: "login" | "link";
  next?: string;
  label?: string;
  className?: string;
  showIcon?: boolean;
  showErrorInline?: boolean;
  onError?: (msg: string | null) => void;
};

export function GoogleAuthButton({
  mode = "login",
  next = "/dashboard",
  label = "Google",
  className = "btn btn-ghost",
  showIcon = true,
  showErrorInline = false,
  onError,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const configured = isFirebaseConfigured();

  const reportError = (msg: string | null) => {
    if (showErrorInline) setInlineError(msg);
    onError?.(msg);
  };

  useEffect(() => {
    let active = true;
    void finishGoogleRedirect().then((res) => {
      if (!active || !res) return;
      if (res.ok) {
        window.location.assign(res.redirectTo);
      } else if (res.error) {
        reportError(res.error);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onClick() {
    if (busy) return;
    reportError(null);
    if (!configured) {
      reportError("Google sign-in is not configured.");
      return;
    }
    setBusy(true);
    const res = await signInWithGoogle(mode, next);
    if (res.ok) {
      window.location.assign(res.redirectTo);
      return;
    }
    if (res.redirected) return;
    setBusy(false);
    if (res.error) reportError(res.error);
  }

  // Without Firebase settings, use the classic Google OAuth flow (server route) instead of hiding sign-in.
  if (!configured) {
    const href = `/api/auth/google?next=${encodeURIComponent(next)}${mode === "link" ? "&mode=link" : ""}`;
    return (
      <a href={href} className={className}>
        {showIcon ? (
          <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden>
            <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z" />
          </svg>
        ) : null}
        {label}
      </a>
    );
  }

  if (showErrorInline) {
    return (
      <div className="flex flex-col items-end">
        <button type="button" onClick={onClick} disabled={busy} className={className}>
          {showIcon ? (
            <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden>
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
              />
            </svg>
          ) : null}
          {busy ? (mode === "link" ? "Linking…" : "Connecting…") : label}
        </button>
        {inlineError ? (
          <p className="mt-2 text-right text-xs text-bad" role="alert">
            {inlineError}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <button type="button" onClick={onClick} disabled={busy} className={className}>
      {showIcon ? (
        <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden>
          <path
            fill="#EA4335"
            d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
          />
        </svg>
      ) : null}
      {busy ? (mode === "link" ? "Linking…" : "Connecting…") : label}
    </button>
  );
}
