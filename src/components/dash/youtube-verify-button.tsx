"use client";
import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { finishYoutubeRedirect, getYoutubeAccessToken, type YoutubeTokenResult } from "@/lib/firebase/youtube-link";
import { verifyYoutubeWithGoogleAction } from "@/app/actions/youtube-member";

type Props = { next: string; reconnect?: boolean; className?: string };

/** Firebase Google popup (redirect fallback) → access token → server verifies channels.list(mine=true). */
export function YoutubeVerifyButton({ next, reconnect = false, className }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  async function complete(res: YoutubeTokenResult) {
    if (!res.ok) {
      if (!res.redirected) {
        setBusy(false);
        if (res.error) setError(res.error);
      }
      return;
    }
    const out = await verifyYoutubeWithGoogleAction({ idToken: res.idToken, accessToken: res.accessToken, next: res.next }).catch(() => null);
    if (!out) {
      setBusy(false);
      setError("Couldn't reach the website. Check your connection and try again.");
      return;
    }
    if (!out.ok) {
      setBusy(false);
      setError(out.error);
      if (out.relogin) window.location.assign(`/login?next=${encodeURIComponent(next)}`);
      return;
    }
    // replace(): Back from the result page returns to the page before linking, not into the Google flow.
    window.location.replace(out.redirectTo);
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void finishYoutubeRedirect().then((res) => {
      if (!res) return;
      setBusy(true);
      void complete(res);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onClick() {
    if (busy) return;
    setError(null);
    setBusy(true);
    await complete(await getYoutubeAccessToken(next));
  }

  return (
    <div className="flex flex-col items-start gap-1.5">
      <button type="button" onClick={onClick} disabled={busy} className={className ?? (reconnect ? "btn btn-ghost btn-sm" : "btn btn-fire btn-sm")}>
        {reconnect ? <RefreshCw className="size-3.5" /> : null}
        {busy ? "Verifying with Google…" : reconnect ? "Reconnect" : "Connect with Google"}
      </button>
      {error ? (
        <p className="max-w-xs text-xs text-bad" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
