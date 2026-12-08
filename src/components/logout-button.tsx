"use client";
import { useState, useTransition } from "react";
import { LogOut } from "lucide-react";
import { signOutFirebase } from "@/lib/firebase/client";

type Props = {
  action: () => Promise<void>;
  className?: string;
  label?: string;
  confirmText?: string;
  iconOnly?: boolean;
};

/** Clears client Firebase persistence before running the server session-revocation action. */
export function LogoutActionButton({ action, className, label = "Log out", confirmText, iconOnly }: Props) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);

  function onClick() {
    if (pending || busy) return;
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    start(async () => {
      await signOutFirebase();
      await action();
      setBusy(false);
    });
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending || busy}
      className={className}
      aria-label={label}
      title={label}
    >
      {iconOnly ? <LogOut className="size-4" /> : busy || pending ? "Signing out…" : label}
    </button>
  );
}
