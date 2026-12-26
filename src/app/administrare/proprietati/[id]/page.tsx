import { WorkspaceProvider } from "@/components/workspace-provider";
import { AdminProperty } from "@/components/admin-property";
import { FeaturedPromotionsProvider } from "@/components/featured-promotion";
export const metadata = { robots: { index: false, follow: false } };
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <WorkspaceProvider>
      <FeaturedPromotionsProvider>
        <AdminProperty id={id} />
      </FeaturedPromotionsProvider>
    </WorkspaceProvider>
  );
}
