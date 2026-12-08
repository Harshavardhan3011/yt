import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { inspectSession } from "@/lib/auth/session";
import { LOGGED_OUT_COOKIE } from "@/lib/auth/cookie";
import { resolvePostLoginRedirect } from "@/lib/auth/roles";
import { isFirebaseConfigured } from "@/lib/firebase/config";
import { FirebaseSessionRestorer } from "@/components/firebase-session-restorer";
import { LoginForm } from "./form";

export const metadata = { title: "Login" };
export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; tab?: string; reset?: string; error?: string; reason?: string }>;
}) {
  const sp = await searchParams;
  const insp = await inspectSession();
  const safeNext = sp.next && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/dashboard";

  if (insp.state === "authenticated") {
    redirect(resolvePostLoginRedirect(safeNext, insp.session.user.roles));
  }
  if (insp.state === "mfa_required") {
    redirect(`/login/2fa?next=${encodeURIComponent(safeNext)}`);
  }
  if (insp.state === "password_change_required") {
    redirect("/account/change-password");
  }
  if (insp.state === "setup_2fa_required") {
    redirect("/account/2fa?required=1");
  }

  const jar = await cookies();
  const loggedOutRecently = jar.get(LOGGED_OUT_COOKIE)?.value === "1";

  const errors: Record<string, string> = {
    oauth: "Sign-in with that provider failed. Try again.",
    oauth_state: "Sign-in session expired or did not match. Please try again.",
    no_email: "Your account has no verified email we can use.",
    suspended: "This account is suspended.",
    linked_elsewhere: "That account is already linked to another user.",
    network: "Temporary connection issue while verifying your session. Please try again.",
  };

  const reasonNotices: Record<string, string> = {
    expired: "Your previous session expired after inactivity. Log in again to continue.",
    revoked: "This session was signed out for security. Log in again to continue.",
    signed_out_all: "You have been signed out from all devices.",
  };

  const notice = sp.reset
    ? "Password changed — log in with your new password."
    : sp.reason
      ? reasonNotices[sp.reason] ?? null
      : null;

  const error =
    sp.error
      ? errors[sp.error] ?? "Something went wrong."
      : insp.state === "network_error"
        ? errors.network
        : null;

  const allowFirebaseRestore =
    !loggedOutRecently &&
    !sp.error &&
    sp.reason !== "revoked" &&
    sp.reason !== "signed_out_all" &&
    insp.state !== "revoked" &&
    insp.state !== "suspended" &&
    insp.state !== "network_error";

  return (
    <>
      <FirebaseSessionRestorer enabled={allowFirebaseRestore} next={safeNext} />
      <LoginForm
        next={safeNext}
        notice={notice}
        error={error}
        google={isFirebaseConfigured() || !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}
        discord={!!process.env.DISCORD_CLIENT_ID}
      />
    </>
  );
}
