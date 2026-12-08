"use client";
import { RecoverScreen, useRecover } from "@/components/recover";

// Errors in the root layout itself. Renders its own document, so the global stylesheet isn't loaded.
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const { gaveUp, network } = useRecover(error);
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#07060b", color: "#f5f3f8", fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif" }}>
        <title>PAVANI GAMING</title>
        <RecoverScreen gaveUp={gaveUp} network={network} retry={retry} />
      </body>
    </html>
  );
}
