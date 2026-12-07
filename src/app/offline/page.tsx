export const metadata = { title: "Offline" };

export default function Offline() {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <div className="eyebrow">No connection</div>
        <h1 className="h-display mt-3 text-5xl text-fire">You&apos;re offline</h1>
        <p className="mt-4 text-muted">Check your internet and try again.</p>
      </div>
    </main>
  );
}
