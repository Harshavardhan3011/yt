import { ComingSoonPage } from "../coming-soon";

export const metadata = { title: "Giveaways" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <ComingSoonPage kind="giveaway" />;
}
