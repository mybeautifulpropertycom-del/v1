import { listingKinds, type ListingKind } from "./property-discovery";

export type AgencyListingFilters = {
  offer?: "sale" | "rent";
  kind?: Exclude<ListingKind, "toate">;
  page: number;
};

export function isAgencyPublicSlug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 110 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
    value !== "de-vanzare" &&
    value !== "de-inchiriat"
  );
}

export function parseAgencyListingFilters(
  query: Record<string, string | string[] | undefined>,
): AgencyListingFilters | null {
  if (
    (query.oferta !== undefined &&
      query.oferta !== "vanzare" &&
      query.oferta !== "inchiriere") ||
    (query.tip !== undefined &&
      (typeof query.tip !== "string" ||
        !Object.hasOwn(listingKinds, query.tip))) ||
    (query.pagina !== undefined &&
      (typeof query.pagina !== "string" ||
        !/^\d{1,4}$/.test(query.pagina) ||
        Number(query.pagina) < 1 ||
        Number(query.pagina) > 5000))
  )
    return null;
  return {
    offer:
      query.oferta === "vanzare"
        ? "sale"
        : query.oferta === "inchiriere"
          ? "rent"
          : undefined,
    kind:
      query.tip && query.tip !== "toate"
        ? (query.tip as AgencyListingFilters["kind"])
        : undefined,
    page: Number(query.pagina ?? 1),
  };
}

export function agencyPublicPath(
  slug: string,
  filters: AgencyListingFilters = { page: 1 },
) {
  if (!isAgencyPublicSlug(slug)) throw new Error("Invalid agency public slug");
  const query = new URLSearchParams();
  if (filters.offer)
    query.set("oferta", filters.offer === "sale" ? "vanzare" : "inchiriere");
  if (filters.kind) query.set("tip", filters.kind);
  if (filters.page > 1) query.set("pagina", String(filters.page));
  return `/agentie-imobiliara/${slug}${query.size ? `?${query}` : ""}`;
}

export function legacyAgencyRedirect(
  slug: string,
  query: Record<string, string | string[] | undefined>,
): string | null {
  const filters = parseAgencyListingFilters(query);
  if (!isAgencyPublicSlug(slug) || !filters) return null;
  const target = new URL(
    agencyPublicPath(slug, filters),
    "https://example.com",
  );
  for (const name of [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
    "utm_id",
    "gclid",
    "gbraid",
    "wbraid",
    "fbclid",
  ]) {
    const value = query[name];
    if (typeof value === "string") target.searchParams.set(name, value);
  }
  return target.pathname + target.search;
}
