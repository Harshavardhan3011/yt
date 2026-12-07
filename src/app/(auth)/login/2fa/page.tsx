import { redirect } from "next/navigation";
import { getRawSession } from "@/lib/auth/session";
import { TwoFactorForm } from "./form";

export const metadata = { title: "Two-factor verification" };

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const s = await getRawSession();
  if (!s) redirect("/login");
  if (!s.user.totp_enabled || s.mfaPassed) redirect(next?.startsWith("/") ? next : "/dashboard");
  return <TwoFactorForm next={next ?? "/dashboard"} hasEmail={!!s.user.email} />;
}
