import {
  AdminManagedWorkspace,
  ManagedAccountNotice,
} from "@/components/admin-managed-workspace";
import { PropertyPreview } from "@/components/property-preview";
import { WorkspaceProvider } from "@/components/workspace-provider";

export const metadata = { robots: { index: false, follow: false } };

export default async function Page({
  params,
}: {
  params: Promise<{ ownerId: string; id: string }>;
}) {
  const { ownerId, id } = await params;
  return (
    <WorkspaceProvider>
      <AdminManagedWorkspace ownerId={ownerId}>
        <ManagedAccountNotice />
        <PropertyPreview key={id} id={id} />
      </AdminManagedWorkspace>
    </WorkspaceProvider>
  );
}
