import "@/styles/agent-crm.css";
import { AgencyAgentWorkspace } from "@/components/agency-agent-workspace";

export default async function Page({
  params,
}: {
  params: Promise<{ agentId: string }>;
}) {
  const { agentId } = await params;
  return <AgencyAgentWorkspace key={agentId} agentId={agentId} />;
}
