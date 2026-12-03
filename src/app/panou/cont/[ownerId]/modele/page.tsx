import { TemplateCollection } from "@/components/template-collection";

export default async function Page({
  params,
}: {
  params: Promise<{ ownerId: string }>;
}) {
  const { ownerId } = await params;
  return <TemplateCollection ownerId={ownerId} />;
}
