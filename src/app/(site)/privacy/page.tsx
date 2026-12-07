import { PageHero } from "@/components/site/ui";
import { LegalBody } from "../legal";

export const metadata = { title: "Privacy Policy" };
export const dynamic = "force-dynamic";

const DEFAULT = `## What we collect
- Fan accounts: name/username, email, password (stored hashed), profile picture and notification preferences.
- Guildmates: Free Fire UID, in-game name, rank/level, gameplay roles and verified match statistics entered by authorised staff.
- Guild applications: the details you submit, including an optional profile screenshot.
- Technical data: sign-in sessions (IP address and device type) and web-push subscription tokens.

## How we use it
- To run your account, the guild and the community features.
- Email is used ONLY for security: verification codes, password reset, email change and two-factor codes. We never send marketing or announcement emails.
- Notifications are delivered on the website, through web push (if you enable it) and on Discord (if you link your account).

## Sharing
We don't sell your data. Discord receives only what's needed for account linking and role sync. YouTube data shown on the site is public channel data.

## Your choices
- Change notification categories or remove devices anytime in Dashboard → Notifications.
- Unlink Discord or Google in Dashboard → Security.
- Ask us to delete your account through the Contact page.

## Security
Passwords are hashed, sessions can be revoked, staff accounts require two-factor authentication, and secret keys are never shown in the website.`;

export default function PrivacyPage() {
  return (
    <>
      <PageHero eyebrow="Legal" title="Privacy Policy" />
      <LegalBody page="privacy" fallback={DEFAULT} />
    </>
  );
}
