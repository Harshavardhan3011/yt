import { ComingSoonPage } from "../coming-soon";

export const metadata = { title: "Scrims" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <ComingSoonPage kind="scrim" />;
}
