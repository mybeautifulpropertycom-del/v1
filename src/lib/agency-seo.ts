import type { Metadata } from "next";
import type { AgencyListingResult } from "./discover-listings";
import {
  agencyPublicPath,
  type AgencyListingFilters,
} from "./agency-public-page";
import { agencyLogoUrl } from "./white-label";
import { publicPath } from "./model";
import { DISCOVERY_PAGE_SIZE } from "./property-discovery";
import { publicRobots, siteUrl } from "./seo";

export function agencySeoCopy(name: string, hasListings: boolean, page = 1) {
  const brand = name.replace(/\s+/gu, " ").trim();
  const title = `${brand} | Agenție imobiliară${page > 1 ? ` · Pagina ${page}` : ""}`;
  const descriptions = hasListings
    ? [
        `${brand}: proprietăți de vânzare și de închiriat. Vezi fotografii, prețuri și detalii și contactează agenția pe Următoarea Proprietate.`,
        `${brand}: proprietăți de vânzare și de închiriat. Fotografii, prețuri, detalii și contactul agenției.`,
        `${brand}: proprietăți și contact.`,
      ]
    : [
        `Contactează ${brand} pentru vânzarea sau închirierea unei proprietăți. Vezi pagina agenției pe Următoarea Proprietate.`,
        `${brand}: contactează agenția pentru vânzarea sau închirierea unei proprietăți.`,
        `${brand}: pagina și contactul agenției.`,
      ];
  return {
    title,
    description:
      descriptions.find((text) => text.length <= 160) ?? descriptions.at(-1)!,
  };
}

export function agencyMetadata(
  result: AgencyListingResult,
  filters: AgencyListingFilters,
): Metadata {
  const { agency } = result;
  const { title, description } = agencySeoCopy(
    agency.name,
    result.total > 0,
    filters.page,
  );
  const canonical = siteUrl(agencyPublicPath(agency.slug, filters));
  const logo = agencyLogoUrl(agency.logo_path);
  const image =
    logo || (result.items[0]?.image ? siteUrl(result.items[0].image) : null);
  const images = image ? [{ url: image, alt: agency.name }] : [];
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    robots:
      !filters.offer && !filters.kind
        ? publicRobots()
        : { index: false, follow: true },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: agency.name,
      locale: "ro_RO",
      type: "website",
      images,
    },
    twitter: {
      card: logo || !image ? "summary" : "summary_large_image",
      title,
      description,
      images,
    },
  };
}

export function agencyJsonLd(
  result: AgencyListingResult,
  filters: AgencyListingFilters,
  phone: string | null,
) {
  const { agency, items } = result;
  const url = siteUrl(agencyPublicPath(agency.slug, filters));
  const agencyUrl = siteUrl(agencyPublicPath(agency.slug));
  const agencyId = `${agencyUrl}#agency`;
  const listId = `${url}#properties`;
  const logo = agencyLogoUrl(agency.logo_path);
  const copy = agencySeoCopy(agency.name, result.total > 0, filters.page);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "RealEstateAgent",
        "@id": agencyId,
        name: agency.name,
        url: agencyUrl,
        ...(logo && { logo }),
        ...(phone && { telephone: `+${phone}` }),
      },
      {
        "@type": "CollectionPage",
        "@id": `${url}#webpage`,
        url,
        name: copy.title,
        description: copy.description,
        inLanguage: "ro-RO",
        about: { "@id": agencyId },
        mainEntity: { "@id": items.length ? listId : agencyId },
      },
      ...(items.length
        ? [
            {
              "@type": "ItemList",
              "@id": listId,
              name: `Proprietățile agenției ${agency.name}`,
              numberOfItems: result.total,
              itemListElement: items.map((item, index) => ({
                "@type": "ListItem",
                position: (filters.page - 1) * DISCOVERY_PAGE_SIZE + index + 1,
                name: item.title,
                url: siteUrl(publicPath(item)),
              })),
            },
          ]
        : []),
    ],
  };
}
