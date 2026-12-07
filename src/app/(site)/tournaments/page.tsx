import { ComingSoonPage } from "../coming-soon";

export const metadata = { title: "Tournaments" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <ComingSoonPage kind="tournament" />;
}
