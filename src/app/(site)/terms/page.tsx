import { PageHero } from "@/components/site/ui";
import { LegalBody } from "../legal";

export const metadata = { title: "Terms & Conditions" };
export const dynamic = "force-dynamic";

const DEFAULT = `## Using the website
By creating an account you agree to these terms and the community guidelines. Keep your login details private — you're responsible for activity on your account.

## Community rules
- Be respectful. No hate, harassment, threats, cheating promotion, scams or NSFW content.
- Only post content you own or have permission to share. Fan art must credit the original artist.
- Moderators may edit, hide or remove content and suspend accounts that break the rules.

## Guild accounts
Guildmate logins are issued by the guild leadership and can be deactivated or removed at any time. Sharing a guild account is not allowed.

## XP, badges and rewards
XP is earned only through genuine website activity and has no cash value. We may adjust XP that was earned unfairly. Rewards are subject to availability and approval.

## Giveaways, tournaments and scrims
Each event has its own rules and eligibility that apply in addition to these terms.

## Third parties
Free Fire is a trademark of Garena. YouTube and Discord are trademarks of their owners. This is an independent creator website.`;

export default function TermsPage() {
  return (
    <>
      <PageHero eyebrow="Legal" title="Terms & Conditions" />
      <LegalBody page="terms" fallback={DEFAULT} />
    </>
  );
}
