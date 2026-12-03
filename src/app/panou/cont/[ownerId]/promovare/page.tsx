import { ManagedPromotionDashboard } from "@/components/promotion-dashboard";

export default async function Page({
  params,
}: {
  params: Promise<{ ownerId: string }>;
}) {
  const { ownerId } = await params;
  return <ManagedPromotionDashboard ownerId={ownerId} />;
}
