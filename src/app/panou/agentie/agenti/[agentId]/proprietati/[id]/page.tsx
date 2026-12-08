import { AgencyPropertyWorkspace } from "@/components/agency-property-workspace";

export default async function Page({
  params,
}: {
  params: Promise<{ agentId: string; id: string }>;
}) {
  const { agentId, id } = await params;
  return (
    <AgencyPropertyWorkspace
      key={`${agentId}/${id}`}
      agentId={agentId}
      id={id}
    />
  );
}
