import "server-only";
import { createVerify } from "node:crypto";

const CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

type FirebaseJwtHeader = {
  alg?: unknown;
  kid?: unknown;
};

type FirebaseJwtPayload = {
  aud?: unknown;
  iss?: unknown;
  sub?: unknown;
  exp?: unknown;
  iat?: unknown;
  auth_time?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  picture?: unknown;
  firebase?: {
    sign_in_provider?: unknown;
    identities?: Record<string, unknown>;
  };
};

export type FirebaseGoogleProfile = {
  firebaseUid: string;
  googleId: string;
  candidateIds: string[];
  email: string | null;
  emailVerified: boolean;
  name: string;
  avatar: string | null;
};

let certCache: { certs: Record<string, string>; expiresAt: number } | null = null;

export function isFirebaseServerConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim());
}

function decodeBase64UrlJson<T>(segment: string): T {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as T;
}

async function getCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && certCache && Date.now() < certCache.expiresAt) {
    return certCache.certs;
  }
  const res = await fetch(CERTS_URL, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  if (!certs || typeof certs !== "object" || Object.keys(certs).length === 0) {
    throw new Error("Empty Firebase public key set");
  }
  const cc = res.headers.get("cache-control") ?? "";
  const match = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = Math.max(60, match ? Number.parseInt(match[1], 10) : 3600);
  certCache = { certs, expiresAt: Date.now() + maxAgeSec * 1000 };
  return certs;
}

/** Verifies a Firebase Auth ID token signed with RS256 and ensures it came from Google sign-in. */
export async function verifyFirebaseGoogleToken(idToken: string): Promise<FirebaseGoogleProfile> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (!projectId) {
    throw new Error("Firebase project ID is not configured");
  }

  const parts = idToken.split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) {
    throw new Error("Malformed Firebase token");
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header: FirebaseJwtHeader;
  let payload: FirebaseJwtPayload;
  try {
    header = decodeBase64UrlJson<FirebaseJwtHeader>(headerB64);
    payload = decodeBase64UrlJson<FirebaseJwtPayload>(payloadB64);
  } catch {
    throw new Error("Unreadable Firebase token");
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw new Error("Unsupported Firebase token header");
  }

  let certs = await getCerts(false);
  let cert = certs[header.kid];
  if (!cert) {
    certs = await getCerts(true);
    cert = certs[header.kid];
  }
  if (!cert) {
    throw new Error("Unknown Firebase signing key");
  }

  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  if (!verifier.verify(cert, Buffer.from(sigB64, "base64url"))) {
    throw new Error("Invalid Firebase token signature");
  }

  const now = Math.floor(Date.now() / 1000);
  const skew = 60;
  if (payload.aud !== projectId) throw new Error("Firebase token audience mismatch");
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error("Firebase token issuer mismatch");
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) throw new Error("Invalid Firebase subject");
  if (typeof payload.exp !== "number" || payload.exp <= now) throw new Error("Firebase token expired");
  if (typeof payload.iat !== "number" || payload.iat > now + skew) throw new Error("Invalid Firebase token issued-at time");
  if (typeof payload.auth_time !== "number" || payload.auth_time > now + skew) throw new Error("Invalid Firebase auth_time");

  if (payload.firebase?.sign_in_provider !== "google.com") {
    throw new Error("Expected Google sign-in provider");
  }

  const googleIdentities = payload.firebase?.identities?.["google.com"];
  const googleSub =
    Array.isArray(googleIdentities) && typeof googleIdentities[0] === "string" && googleIdentities[0]
      ? googleIdentities[0]
      : null;

  const firebaseUid = payload.sub;
  const googleId = googleSub ?? firebaseUid;
  const candidateIds = Array.from(new Set([googleId, firebaseUid]));
  const email = typeof payload.email === "string" && payload.email.trim() ? payload.email.trim().toLowerCase() : null;
  const emailVerified = payload.email_verified === true;
  const name = (typeof payload.name === "string" && payload.name.trim()) || email?.split("@")[0] || "Fan";
  const avatar = typeof payload.picture === "string" && payload.picture.startsWith("https://") ? payload.picture : null;

  return {
    firebaseUid,
    googleId,
    candidateIds,
    email,
    emailVerified,
    name,
    avatar,
  };
}
