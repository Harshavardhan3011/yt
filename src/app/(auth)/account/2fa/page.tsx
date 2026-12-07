import { redirect } from "next/navigation";
import { getRawSession } from "@/lib/auth/session";
import { TotpSetup } from "@/components/totp-setup";

export const metadata = { title: "Two-factor authentication" };

export default async function TwoFaSetupPage({ searchParams }: { searchParams: Promise<{ required?: string }> }) {
  const { required } = await searchParams;
  const s = await getRawSession();
  if (!s) redirect("/login");
  if (s.user.totp_enabled && !s.mfaPassed) redirect("/login/2fa");
  if (s.user.must_change_password) redirect("/account/change-password");
  if (s.user.totp_enabled) redirect("/dashboard/security");
  return (
    <div>
      <h1 className="h-display text-4xl">Set up 2FA</h1>
      <p className="mt-2 text-muted">
        {required || s.user.requires2fa
          ? "Your role requires two-factor authentication. Set it up to open your dashboard."
          : "Add an authenticator app for extra protection."}
      </p>
      <div className="mt-8">
        <TotpSetup done="/dashboard" />
      </div>
    </div>
  );
}
