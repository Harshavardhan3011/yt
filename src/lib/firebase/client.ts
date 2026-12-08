"use client";
import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type UserCredential,
} from "firebase/auth";
import { firebaseConfig, isFirebaseConfigured } from "./config";

const PENDING_KEY = "pg:fb:pending";
const RESTORE_BLOCK_KEY = "pg:fb:restore_blocked";

export type GoogleAuthResult =
  | { ok: true; redirectTo: string; redirected?: false }
  | { ok: false; redirected?: boolean; transient?: boolean; error?: string };

function getFirebaseApp(): FirebaseApp {
  if (!getApps().length) {
    return initializeApp(firebaseConfig);
  }
  return getApp();
}

export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}

/** Prefer IndexedDB persistence (keeps tokens out of localStorage while persisting across browser restarts). */
async function ensurePersistence(auth: Auth) {
  try {
    await setPersistence(auth, indexedDBLocalPersistence);
  } catch {
    await setPersistence(auth, browserLocalPersistence).catch(() => {});
  }
}

function makeProvider() {
  const provider = new GoogleAuthProvider();
  provider.addScope("email");
  provider.addScope("profile");
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}

function readPending(): { mode: "login" | "link"; next: string; at: number } | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_KEY);
    const parsed = JSON.parse(raw) as { mode?: "login" | "link"; next?: string; at?: number };
    if (!parsed.at || Date.now() - parsed.at > 15 * 60_000) return null;
    return { mode: parsed.mode === "link" ? "link" : "login", next: parsed.next || "/dashboard", at: parsed.at };
  } catch {
    return null;
  }
}

function savePending(mode: "login" | "link", next: string) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ mode, next, at: Date.now() }));
  } catch {}
}

export async function signOutFirebase() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
    sessionStorage.removeItem(RESTORE_BLOCK_KEY);
  } catch {}
  if (!isFirebaseConfigured()) return;
  try {
    const auth = getFirebaseAuth();
    await signOut(auth);
  } catch {
    /* ignore */
  }
}

async function exchangeCredential(
  cred: UserCredential,
  mode: "login" | "link" | "restore",
  next: string,
): Promise<GoogleAuthResult> {
  const auth = getFirebaseAuth();
  try {
    const idToken = await cred.user.getIdToken();
    const res = await fetch("/api/auth/firebase", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ idToken, mode, next }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; redirectTo?: string; error?: string };
    if (!res.ok || !data.ok || !data.redirectTo) {
      if (res.status >= 500) {
        return { ok: false, transient: true, error: data.error || "Temporary server issue. Try again shortly." };
      }
      if (res.status === 401 || res.status === 403 || res.status === 409) {
        await signOut(auth).catch(() => {});
      }
      return { ok: false, error: data.error || "Sign-in with Google failed. Try again." };
    }
    try {
      sessionStorage.removeItem(RESTORE_BLOCK_KEY);
    } catch {}
    return { ok: true, redirectTo: data.redirectTo };
  } catch {
    return { ok: false, transient: true, error: "Temporary network error while verifying Google sign-in." };
  }
}

function humanError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return "Google sign-in was cancelled.";
  }
  if (code === "auth/account-exists-with-different-credential") {
    return "An account already exists with this email using a different sign-in method.";
  }
  if (code === "auth/network-request-failed") {
    return "Network error while contacting Google. Check your connection and try again.";
  }
  if (code === "auth/unauthorized-domain") {
    return "This domain is not authorized in Firebase Authentication.";
  }
  return "Google sign-in failed. Please try again.";
}

function shouldFallbackToRedirect(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? "";
  return (
    code === "auth/popup-blocked" ||
    code === "auth/operation-not-supported-in-this-web-storage-environment" ||
    code === "auth/internal-error"
  );
}

/** Completes any in-flight redirect sign-in on page load. Returns null when there was no pending redirect. */
export async function finishGoogleRedirect(): Promise<GoogleAuthResult | null> {
  if (!isFirebaseConfigured()) return null;
  try {
    const auth = getFirebaseAuth();
    await ensurePersistence(auth);
    const cred = await getRedirectResult(auth);
    const pending = readPending();
    if (!cred) return null;
    return await exchangeCredential(cred, pending?.mode ?? "login", pending?.next ?? "/dashboard");
  } catch (err) {
    readPending();
    return { ok: false, error: humanError(err) };
  }
}

/** Restores website session from persisted Firebase Google Auth on site reopen without overwriting an existing website session. */
export async function restoreFirebaseSession(next = "/dashboard"): Promise<GoogleAuthResult | null> {
  if (!isFirebaseConfigured()) return null;
  try {
    if (sessionStorage.getItem(RESTORE_BLOCK_KEY) === "1") return null;
  } catch {}

  try {
    const auth = getFirebaseAuth();
    await ensurePersistence(auth);
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) return null;
    const isGoogle = user.providerData.some((p) => p.providerId === "google.com");
    if (!isGoogle) return null;

    const idToken = await user.getIdToken();
    const res = await fetch("/api/auth/firebase", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ idToken, mode: "restore", next }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      redirectTo?: string;
      restored?: boolean;
      error?: string;
    };
    if (res.status >= 500) {
      return { ok: false, transient: true, error: "Temporary connection issue while restoring your session." };
    }
    if (!res.ok || !data.ok) {
      try {
        sessionStorage.setItem(RESTORE_BLOCK_KEY, "1");
      } catch {}
      if (res.status === 403 || res.status === 401) {
        await signOut(auth).catch(() => {});
      }
      return { ok: false, error: data.error };
    }
    if (!data.redirectTo) return null;
    return { ok: true, redirectTo: data.redirectTo };
  } catch {
    return { ok: false, transient: true, error: "Temporary connection issue while checking Google session." };
  }
}

/** Starts Firebase Google sign-in/linking (popup first with persistent IndexedDB/local auth, redirect fallback). */
export async function signInWithGoogle(mode: "login" | "link" = "login", next = "/dashboard"): Promise<GoogleAuthResult> {
  if (!isFirebaseConfigured()) {
    return { ok: false, error: "Firebase Google authentication is not configured." };
  }
  const auth = getFirebaseAuth();
  await ensurePersistence(auth);
  const provider = makeProvider();

  try {
    const cred = await signInWithPopup(auth, provider);
    return await exchangeCredential(cred, mode, next);
  } catch (err) {
    if (shouldFallbackToRedirect(err)) {
      savePending(mode, next);
      await signInWithRedirect(auth, provider);
      return { ok: false, redirected: true };
    }
    return { ok: false, error: humanError(err) };
  }
}
