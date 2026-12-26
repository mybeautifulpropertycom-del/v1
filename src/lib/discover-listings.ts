import { cache } from "react";
import { serverSupabase } from "./supabase";
import {
  discoveryPath,
  parseDiscoveryCategory,
  type DiscoveryCategory,
  type DiscoveryFilters,
  type ListingKind,
} from "./property-discovery";
import { formatPrice, publicPath, type Property } from "./model";
import { PLACE_ID } from "./property-location";
import type { AgencyListingFilters } from "./agency-public-page";
import type { AgencyBrand } from "./white-label";

export type DiscoveryListing = Pick<
  Property,
  | "slug"
  | "address_slug"
  | "title"
  | "location"
  | "price"
  | "currency"
  | "transaction"
  | "area"
  | "area_unit"
> &
  Partial<
    Pick<Property, "bedrooms" | "bathrooms" | "amenities" | "google_place_id">
  > & {
    verified?: boolean;
    is_featured?: boolean;
    city: string | null;
    image: string | null;
    kind: Exclude<ListingKind, "toate"> | null;
  };
export type DiscoveryResult = {
  total: number;
  city: string | null;
  items: DiscoveryListing[];
};

function discoveryDatabase() {
  return serverSupabase(undefined, AbortSignal.timeout(8000));
}

export const findPublicListings = cache(
  async (
    transaction: DiscoveryCategory["transaction"],
    kind: ListingKind,
    rooms: DiscoveryCategory["rooms"],
    city: string | undefined,
    min: number | undefined,
    max: number | undefined,
    currency: DiscoveryFilters["currency"],
    page: number,
  ): Promise<DiscoveryResult | null> => {
    const db = discoveryDatabase();
    if (!db) return { total: 0, city: null, items: [] };
    const { error, data } = await db.rpc("find_public_listings", {
      offer: transaction,
      kind_filter: kind === "toate" ? null : kind,
      // The existing RPC reserves -8 for a minimum of eight bedrooms.
      room_filter: rooms === "8+" ? -8 : (rooms ?? null),
      city_filter: city ?? null,
      budget_min: min ?? null,
      budget_max: max ?? null,
      budget_currency: currency ?? null,
      result_page: page,
    });
    if (
      error ||
      !data ||
      !Number.isSafeInteger(data.total) ||
      !Array.isArray(data.items)
    )
      return null;
    return data;
  },
);

export async function listingCategoryPaths() {
  const db = discoveryDatabase();
  if (!db) return [];
  const { error, data } = await db.rpc("get_public_listing_categories");
  if (error || !Array.isArray(data))
    throw new Error("Discovery categories are unavailable");
  return data.flatMap((row) => {
    if (row.transaction !== "sale" && row.transaction !== "rent") return [];
    const category = parseDiscoveryCategory([
      row.transaction === "sale" ? "de-vanzare" : "de-inchiriat",
      row.kind ?? "toate",
      ...(row.rooms ? [`${row.rooms}-camere`] : []),
      ...(row.city_slug ? [row.city_slug] : []),
    ]);
    return category ? [discoveryPath(category)] : [];
  });
}

export function discoveryMapListings(items: DiscoveryListing[]) {
  return items.flatMap((item) =>
    item.google_place_id && PLACE_ID.test(item.google_place_id)
      ? [
          {
            placeId: item.google_place_id,
            slug: item.slug,
            href: publicPath(item),
            title: item.title,
            price: formatPrice(item),
            location: item.location || item.city || "",
            image: item.image,
            bedrooms: item.kind === "terenuri" ? undefined : item.bedrooms,
            bathrooms: item.bathrooms,
            area:
              item.area_unit === "sqft" ? item.area * 0.09290304 : item.area,
          },
        ]
      : [],
  );
}

export type AgencyListingResult = {
  agency: AgencyBrand & { slug: string };
  total: number;
  items: DiscoveryListing[];
};
export const findPublicAgencyListings = cache(
  async (
    slug: string,
    offer: AgencyListingFilters["offer"],
    kind: AgencyListingFilters["kind"],
    page: number,
  ): Promise<AgencyListingResult | null> => {
    const db = discoveryDatabase();
    if (!db) return null;
    const { data, error } = await db.rpc("find_public_agency_listings", {
      agency_slug: slug,
      offer: offer ?? null,
      kind_filter: kind ?? null,
      result_page: page,
    });
    if (error?.code === "PGRST202") return null;
    if (error)
      throw new Error("Proprietățile agenției sunt temporar indisponibile.");
    if (data === null) return null;
    if (
      !data ||
      !data.agency ||
      data.agency.slug !== slug ||
      typeof data.agency.name !== "string" ||
      !Number.isSafeInteger(data.total) ||
      data.total < 0 ||
      !Array.isArray(data.items) ||
      data.items.length > 24
    )
      throw new Error("Invalid public agency listings");
    return data;
  },
);
