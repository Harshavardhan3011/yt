"use client";
import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type UserCredential,
} from "firebase/auth";
import { firebaseConfig, isFirebaseConfigured } from "./config";

const PENDING_KEY = "pg_firebase_google_pending";

type PendingRedirect = {
  mode: "login" | "link";
  next: string;
  at: number;
};

export type GoogleAuthResult =
  | { ok: true; redirectTo: string }
  | { ok: false; cancelled?: boolean; redirected?: boolean; error?: string };

function getFirebaseAuth(): Auth {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase Google sign-in is not configured.");
  }
  const app: FirebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
  return getAuth(app);
}

function createGoogleProvider() {
  const provider = new GoogleAuthProvider();
  provider.addScope("email");
  provider.addScope("profile");
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}

function mapFirebaseError(err: unknown): { cancelled?: boolean; error: string } {
  const code = typeof err === "object" && err && "code" in err ? String((err as { code?: unknown }).code) : "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return { cancelled: true, error: "Sign-in cancelled." };
  }
  if (code === "auth/unauthorized-domain") {
    return { error: "This domain is not authorized in Firebase Authentication settings." };
  }
  if (code === "auth/operation-not-allowed") {
    return { error: "Google sign-in is not enabled in Firebase Authentication." };
  }
  if (code === "auth/network-request-failed") {
    return { error: "Network error reaching Google. Check your connection and try again." };
  }
  if (code === "auth/user-disabled") {
    return { error: "This Google account is disabled." };
  }
  const msg = err instanceof Error && err.message ? err.message : "";
  if (msg && !msg.startsWith("Firebase:")) return { error: msg };
  return { error: "Google sign-in failed. Please try again." };
}

async function exchangeCredential(cred: UserCredential, mode: "login" | "link", next: string): Promise<GoogleAuthResult> {
  const auth = getFirebaseAuth();
  try {
    const idToken = await cred.user.getIdToken();
    const res = await fetch("/api/auth/firebase", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken, mode, next }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; redirectTo?: string; error?: string };
    if (!res.ok || !data.ok || !data.redirectTo) {
      return { ok: false, error: data.error || "Sign-in with Google failed. Try again." };
    }
    return { ok: true, redirectTo: data.redirectTo };
  } finally {
    await signOut(auth).catch(() => {});
  }
}

export async function signInWithGoogle(mode: "login" | "link", next: string): Promise<GoogleAuthResult> {
  try {
    const auth = getFirebaseAuth();
    const provider = createGoogleProvider();
    try {
      const cred = await signInWithPopup(auth, provider);
      return await exchangeCredential(cred, mode, next);
    } catch (err) {
      const code = typeof err === "object" && err && "code" in err ? String((err as { code?: unknown }).code) : "";
      if (code === "auth/popup-blocked") {
        sessionStorage.setItem(PENDING_KEY, JSON.stringify({ mode, next, at: Date.now() } satisfies PendingRedirect));
        await signInWithRedirect(auth, provider);
        return { ok: false, redirected: true };
      }
      throw err;
    }
  } catch (err) {
    const mapped = mapFirebaseError(err);
    return { ok: false, cancelled: mapped.cancelled, error: mapped.cancelled ? undefined : mapped.error };
  }
}

let inflightRedirect: Promise<GoogleAuthResult | null> | null = null;

export async function finishGoogleRedirect(): Promise<GoogleAuthResult | null> {
  if (!isFirebaseConfigured()) return null;
  let pendingRaw: string | null = null;
  try {
    pendingRaw = sessionStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
  if (!pendingRaw) return null;

  let pending: PendingRedirect;
  try {
    pending = JSON.parse(pendingRaw) as PendingRedirect;
  } catch {
    sessionStorage.removeItem(PENDING_KEY);
    return null;
  }
  if (!pending.at || Date.now() - pending.at > 10 * 60_000) {
    sessionStorage.removeItem(PENDING_KEY);
    return null;
  }

  inflightRedirect ??= (async () => {
    try {
      const auth = getFirebaseAuth();
      const cred = await getRedirectResult(auth);
      sessionStorage.removeItem(PENDING_KEY);
      if (!cred) return null;
      return await exchangeCredential(cred, pending.mode, pending.next);
    } catch (err) {
      sessionStorage.removeItem(PENDING_KEY);
      const mapped = mapFirebaseError(err);
      return { ok: false, cancelled: mapped.cancelled, error: mapped.cancelled ? undefined : mapped.error };
    }
  })();

  return inflightRedirect;
}
