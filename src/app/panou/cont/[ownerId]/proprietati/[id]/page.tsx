import { PropertyEditor } from "@/components/property-editor";
import { templates } from "@/lib/model";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ template?: string }>;
}) {
  const { id } = await params;
  const { template } = await searchParams;
  const initialTemplate = templates.find((item) => item.id === template)?.id;
  return (
    <PropertyEditor
      key={id}
      id={id === "noua" ? undefined : id}
      initialTemplate={initialTemplate}
    />
  );
}
