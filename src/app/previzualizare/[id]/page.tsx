import { WorkspaceProvider } from "@/components/workspace-provider";
import { PropertyPreview } from "@/components/property-preview";
export const metadata = { robots: { index: false, follow: false } };
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { id } = await params;
  const { from } = await searchParams;
  return (
    <WorkspaceProvider>
      <PropertyPreview id={id} backToPanel={from === "intake"} />
    </WorkspaceProvider>
  );
}
