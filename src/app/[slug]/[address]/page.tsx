import { notFound } from "next/navigation";
import { PublicPropertyPage } from "@/components/public-property-page";
import { isDescriptivePropertyKey } from "@/lib/property-url";
import { getPublished, publishedMetadata } from "@/lib/published-property";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string; address: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug, address } = await params;
  const key = `${slug}/${address}`;
  return isDescriptivePropertyKey(key)
    ? publishedMetadata(key, "descriptive")
    : {};
}

export default async function Page({ params }: Props) {
  const { slug, address } = await params;
  const key = `${slug}/${address}`;
  const data = await getPublished(key, "descriptive");
  if (data?.property.address_slug !== key) notFound();
  return (
    <PublicPropertyPage
      property={data.property}
      profile={data.profile}
      brand={data.brand}
      film={data.film ?? undefined}
      videoIncluded={data.videoIncluded}
    />
  );
}
