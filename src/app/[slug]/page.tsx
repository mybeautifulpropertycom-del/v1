import { notFound, redirect } from "next/navigation";
import { PublicPropertyPage } from "@/components/public-property-page";
import {
  getPublished,
  publishedMetadata,
  publishedPropertyRedirect,
  type PropertySearchParams,
} from "@/lib/published-property";

export const dynamic = "force-dynamic";
type Props = {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<PropertySearchParams>;
};
export async function generateMetadata({ params }: Props) {
  return publishedMetadata((await params).slug);
}
export default async function Page({ params, searchParams }: Props) {
  const { slug } = await params;
  const data = await getPublished(slug);
  if (!data?.property.address_slug) notFound();
  // Temporary redirects avoid cached redirect loops if an agent restores an earlier address.
  if (slug !== data.property.address_slug)
    redirect(publishedPropertyRedirect(data.property, await searchParams));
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
