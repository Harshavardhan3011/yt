"use client";
import { RecoverScreen, useRecover } from "@/components/recover";

// Covers every page and the site/dashboard layouts below the root layout.
export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const { gaveUp, network } = useRecover(error);
  return <RecoverScreen gaveUp={gaveUp} network={network} retry={retry} />;
}
