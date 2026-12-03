import { WorkspaceProvider } from "@/components/workspace-provider";
import { PanelWorkspace } from "@/components/panel-workspace";
export const metadata = { robots: { index: false, follow: false } };
export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <WorkspaceProvider>
      <PanelWorkspace>{children}</PanelWorkspace>
    </WorkspaceProvider>
  );
}
