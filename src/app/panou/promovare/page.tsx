import { PromotionDashboard } from "@/components/promotion-dashboard";
import { redirect } from "next/navigation";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  // Keep old payment return URLs available without offering new Google campaigns.
  if (typeof query.order !== "string") redirect("/panou");
  return <PromotionDashboard historyOnly />;
}
