import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { resolvePostLoginRedirect } from "@/lib/auth/roles";
import { isFirebaseConfigured } from "@/lib/firebase/config";
import { LoginForm } from "./form";

export const metadata = { title: "Login" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; tab?: string; reset?: string; error?: string }> }) {
  const sp = await searchParams;
  const s = await getSession();
  if (s) redirect(resolvePostLoginRedirect(sp.next, s.user.roles));
  const errors: Record<string, string> = {
    oauth: "Sign-in with that provider failed. Try again.",
    oauth_state: "Sign-in expired. Please try again.",
    no_email: "Your account has no verified email we can use.",
    suspended: "This account is suspended.",
    linked_elsewhere: "That account is already linked to another user.",
  };
  return (
    <LoginForm
      next={sp.next ?? "/dashboard"}
      notice={sp.reset ? "Password changed — log in with your new password." : null}
      error={sp.error ? errors[sp.error] ?? "Something went wrong." : null}
      google={isFirebaseConfigured() || !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}
      discord={!!process.env.DISCORD_CLIENT_ID}
    />
  );
}
