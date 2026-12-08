import { redirect } from "next/navigation";
import { requirePerm } from "@/lib/auth/session";

export default async function AchievementsRedirect() {
  await requirePerm("xp.manage", "/dashboard/admin/achievements");
  redirect("/dashboard/admin/fan-levels?tab=achievements");
}
