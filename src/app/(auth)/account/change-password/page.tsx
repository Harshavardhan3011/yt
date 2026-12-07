import { redirect } from "next/navigation";
import { getRawSession } from "@/lib/auth/session";
import { ChangePasswordForm } from "@/components/change-password-form";

export const metadata = { title: "Change password" };

export default async function ChangePasswordPage() {
  const s = await getRawSession();
  if (!s) redirect("/login");
  if (s.user.totp_enabled && !s.mfaPassed) redirect("/login/2fa?next=/account/change-password");
  return (
    <div>
      <h1 className="h-display text-4xl">{s.user.must_change_password ? "Set your password" : "Change password"}</h1>
      <p className="mt-2 text-muted">
        {s.user.must_change_password ? "You're using a temporary password. Choose your own to continue — keep it private." : "Choose a strong password you don't use elsewhere."}
      </p>
      <div className="mt-8">
        <ChangePasswordForm forced={s.user.must_change_password} />
      </div>
    </div>
  );
}
