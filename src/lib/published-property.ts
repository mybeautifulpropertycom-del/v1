import { cache } from "react";
import type { Metadata } from "next";
import { serverSupabase } from "./supabase";
import { publicPath, type PublicProfile, type PublicProperty } from "./model";
import { propertyMetadata } from "./seo";
import {
  isDescriptivePropertyKey,
  isPropertyUrlKey,
  legacyPropertySlug,
} from "./property-url";
import { propertyShareSource, shareImageVersion } from "./property-share-image";
import type { AgencyBrand } from "./white-label";

export const UNAVAILABLE_PAGE_TITLE = "Această pagină nu este disponibilă.";
export const SOLD_PROPERTY_TITLE = "Această proprietate a fost vândută.";

export type PropertySearchParams = Record<
  string,
  string | string[] | undefined
>;

export function publishedPropertyRedirect(
  property: PublicProperty,
  searchParams?: PropertySearchParams,
) {
  const query = new URLSearchParams();
  for (const key of ["gclid", "gbraid", "wbraid"]) {
    const value = searchParams?.[key];
    const clickId = Array.isArray(value) ? value[0] : value;
    if (clickId) query.set(key, clickId);
  }
  const target = publicPath(property);
  return query.size ? `${target}?${query}` : target;
}

const readPublished = cache(
  async (
    slug: string,
  ): Promise<{
    property: PublicProperty;
    profile: PublicProfile;
    brand?: AgencyBrand | null;
    film?: { src: string; poster?: string } | null;
    videoIncluded?: boolean;
  } | null> => {
    const supabase = serverSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase.rpc("get_public_property", {
      property_slug: slug,
    });
    if (error)
      throw new Error("Serviciul de proprietăți este temporar indisponibil.");
    return data;
  },
);

export async function getPublished(slug: string, format?: "descriptive") {
  const valid =
    format === "descriptive"
      ? isDescriptivePropertyKey(slug)
      : legacyPropertySlug.test(slug);
  return valid ? readPublished(slug) : null;
}

export async function publishedMetadata(
  slug: string,
  format?: "descriptive",
): Promise<Metadata> {
  const data = await getPublished(slug, format);
  if (data) {
    const source = propertyShareSource(data.property.images[0]);
    const image = source
      ? `/p/${data.property.slug}/coperta.jpg?v=${shareImageVersion(source)}`
      : undefined;
    return propertyMetadata(data.property, image);
  }

  const title = await unavailablePropertyTitle(slug);
  const description = `${title} Vezi alte proprietăți pe Următoarea Proprietate.`;
  return {
    title: { absolute: title },
    description,
    openGraph: { title, description },
  };
}

export const unavailablePropertyTitle = cache(async (slug: string) => {
  if (!isPropertyUrlKey(slug)) return SOLD_PROPERTY_TITLE;
  const supabase = serverSupabase(undefined, AbortSignal.timeout(2500));
  if (!supabase) return SOLD_PROPERTY_TITLE;
  const { data } = await supabase.rpc("get_unavailable_property_offer", {
    property_slug: slug,
  });
  return data === "rent"
    ? "Această proprietate a fost închiriată."
    : SOLD_PROPERTY_TITLE;
});
