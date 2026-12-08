import { PageHero } from "@/components/site/ui";
import {
  externalFreeFireStatus,
  FREEFIRE_REGIONS,
  isValidUid,
  normalizeRegion,
  normalizeUid,
  verifyPlayerUid,
} from "@/lib/freefire";
import { UidVerifier } from "./verifier";

export const metadata = {
  title: "Verify UID",
  description: "Verify any Free Fire UID against the live player lookup and PAVANI GAMING official guild roster.",
};

export const dynamic = "force-dynamic";

export default async function VerifyUidPage({
  searchParams,
}: {
  searchParams: Promise<{ uid?: string; region?: string }>;
}) {
  const sp = await searchParams;
  const rawUid = sp.uid ?? "";
  const uid = normalizeUid(rawUid);
  const region = normalizeRegion(sp.region);
  const { hasKey, hasEndpoint } = externalFreeFireStatus();

  let initialResult = null;
  let initialError: string | null = null;
  if (uid) {
    if (isValidUid(uid)) {
      initialResult = await verifyPlayerUid(uid, region).catch(() => null);
      if (!initialResult) initialError = "Could not complete UID verification right now.";
    } else {
      initialError = "Enter a valid Free Fire UID (6 to 13 digits).";
    }
  }

  return (
    <>
      <PageHero
        eyebrow="Free Fire UID checker"
        title="Verify player UID"
        sub={
          hasKey && hasEndpoint
            ? "Check any Free Fire UID against the PAVANI GAMING official guild roster and live Free Fire player lookup."
            : "Check any Free Fire UID against the PAVANI GAMING official guild roster."
        }
      />
      <section className="mx-auto max-w-5xl px-5 pb-24">
        <UidVerifier
          regions={FREEFIRE_REGIONS}
          initialUid={uid}
          initialRegion={region}
          initialResult={initialResult}
          initialError={initialError}
          externalEnabled={hasKey && hasEndpoint}
        />
      </section>
    </>
  );
}
