import { AdminManagedWorkspace } from "@/components/admin-managed-workspace";

export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ ownerId: string }>;
}) {
  const { ownerId } = await params;
  return (
    <AdminManagedWorkspace ownerId={ownerId}>{children}</AdminManagedWorkspace>
  );
}
