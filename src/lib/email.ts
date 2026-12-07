import "server-only";
import { Resend } from "resend";
import { setKv } from "./settings";

// Resend is used ONLY for security email: verification, password reset, email change, login/2FA codes.
// Never for live, video, giveaway or announcement notifications.

const PURPOSE_COPY: Record<string, { subject: string; line: string }> = {
  verify_email: { subject: "Verify your email", line: "Use this code to verify your email address." },
  reset_password: { subject: "Reset your password", line: "Use this code to reset your password." },
  change_email: { subject: "Confirm your new email", line: "Use this code to confirm your new email address." },
  login: { subject: "Your sign-in code", line: "Use this code to finish signing in." },
  two_factor: { subject: "Your security code", line: "Use this code to confirm this security change." },
};

export async function sendOtpEmail(to: string, purpose: string, code: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY missing");
  const copy = PURPOSE_COPY[purpose] ?? PURPOSE_COPY.two_factor;
  const resend = new Resend(key);
  const html = `
  <div style="background:#07060b;padding:32px 0;font-family:Arial,Helvetica,sans-serif">
    <div style="max-width:440px;margin:0 auto;background:#111018;border:1px solid #2a2433;border-radius:16px;padding:32px;color:#f4f1f8">
      <div style="font-weight:800;letter-spacing:3px;color:#ff6a1a;font-size:13px">PAVANI GAMING</div>
      <h1 style="font-size:20px;margin:16px 0 8px">${copy.subject}</h1>
      <p style="color:#b9b2c6;font-size:14px;margin:0 0 20px">${copy.line} It expires in 10 minutes and works once.</p>
      <div style="font-size:34px;font-weight:800;letter-spacing:10px;background:#1b1724;border-radius:12px;padding:16px;text-align:center;color:#fff">${code}</div>
      <p style="color:#7d7590;font-size:12px;margin-top:20px">If you didn't request this, you can ignore this email — your account is safe. Never share this code with anyone, including staff.</p>
    </div>
  </div>`;
  const { error } = await resend.emails.send({
    from: process.env.RESEND_FROM || "PAVANI GAMING <onboarding@resend.dev>",
    to,
    subject: `${code} — ${copy.subject} · PAVANI GAMING`,
    html,
    text: `${copy.subject}\n\n${copy.line}\n\nCode: ${code}\n\nExpires in 10 minutes. If you didn't request this, ignore this email.`,
  });
  await setKv("health:resend", { ok: !error, at: new Date().toISOString(), error: error?.message ?? null }).catch(() => {});
  if (error) throw new Error(error.message);
}
