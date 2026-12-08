"use client";
import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  initializeAuth,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type UserCredential,
} from "firebase/auth";
import { firebaseConfig, isFirebaseConfigured } from "./config";

/**
 * YouTube channel verification runs in its OWN Firebase app instance. The website's Google login lives in the
 * default instance, so choosing a different Google account here can never replace the signed-in identity
 * or the website session. This instance keeps nothing beyond the tab and is signed out right after use.
 */
const APP_NAME = "pg-youtube-verify";
const PENDING_KEY = "pg:yt:pending";
export const YT_READONLY_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

export type YoutubeTokenResult =
  | { ok: true; idToken: string; accessToken: string; next: string }
  | { ok: false; redirected?: boolean; cancelled?: boolean; error?: string };

function ytApp(): FirebaseApp {
  return getApps().find((a) => a.name === APP_NAME) ?? initializeApp(firebaseConfig, APP_NAME);
}

let authInstance: Auth | null = null;
function ytAuth(): Auth {
  if (authInstance) return authInstance;
  const app = ytApp();
  try {
    authInstance = initializeAuth(app, {
      persistence: browserSessionPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    authInstance = getAuth(app); // already initialized (hot reload)
  }
  return authInstance;
}

function provider() {
  const p = new GoogleAuthProvider();
  p.addScope("openid"); // lets the server match the access token to the same Google account as the ID token
  p.addScope(YT_READONLY_SCOPE);
  // Always show the account chooser so members can pick the Google account (or brand account) that owns the channel.
  p.setCustomParameters({ prompt: "select_account" });
  return p;
}

async function takeToken(cred: UserCredential, next: string): Promise<YoutubeTokenResult> {
  const accessToken = GoogleAuthProvider.credentialFromResult(cred)?.accessToken ?? null;
  const idToken = await cred.user.getIdToken().catch(() => null);
  await signOut(ytAuth()).catch(() => {});
  if (!accessToken || !idToken) return { ok: false, error: "Google didn't return YouTube access. Tap Connect again." };
  return { ok: true, idToken, accessToken, next };
}

function humanError(err: unknown): YoutubeTokenResult {
  const code = (err as { code?: string })?.code ?? "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request" || code === "auth/user-cancelled") {
    return { ok: false, cancelled: true, error: "YouTube connection was cancelled. You're still signed in." };
  }
  if (code === "auth/network-request-failed") return { ok: false, error: "Network error while contacting Google. Try again." };
  if (code === "auth/unauthorized-domain") return { ok: false, error: "This website domain isn't authorized in Firebase Authentication." };
  if (code === "auth/operation-not-allowed") return { ok: false, error: "Google sign-in is disabled in Firebase Authentication." };
  return { ok: false, error: "Couldn't connect to Google. Try again, or use the channel link option." };
}

function needsRedirect(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? "";
  return (
    code === "auth/popup-blocked" ||
    code === "auth/operation-not-supported-in-this-web-storage-environment" ||
    code === "auth/web-storage-unsupported"
  );
}

/** Popup first; falls back to a full-page redirect where popups are blocked (in-app browsers, some mobile setups). */
export async function getYoutubeAccessToken(next: string): Promise<YoutubeTokenResult> {
  if (!isFirebaseConfigured()) return { ok: false, error: "Google sign-in is not configured." };
  const auth = ytAuth();
  try {
    const cred = await signInWithPopup(auth, provider());
    return await takeToken(cred, next);
  } catch (err) {
    if (needsRedirect(err)) {
      try {
        sessionStorage.setItem(PENDING_KEY, JSON.stringify({ next, at: Date.now() }));
      } catch {}
      await signInWithRedirect(auth, provider());
      return { ok: false, redirected: true };
    }
    return humanError(err);
  }
}

/** Completes a redirect started by getYoutubeAccessToken. Returns null when nothing was pending. */
export async function finishYoutubeRedirect(): Promise<YoutubeTokenResult | null> {
  if (!isFirebaseConfigured()) return null;
  let pending: { next?: string; at?: number } | null = null;
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_KEY);
    pending = JSON.parse(raw) as { next?: string; at?: number };
  } catch {
    return null;
  }
  if (!pending?.at || Date.now() - pending.at > 15 * 60_000) return null;
  try {
    const cred = await getRedirectResult(ytAuth());
    if (!cred) return { ok: false, error: "Google didn't finish the connection. Tap Connect again." };
    return await takeToken(cred, pending.next || "/dashboard/security");
  } catch (err) {
    return humanError(err);
  }
}
