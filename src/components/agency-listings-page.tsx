import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { AgencyWordmark } from "./agency-wordmark";
import { ListingCard } from "./discovery-listing-card";
import { DiscoveryResultsMap } from "./discovery-results-map";
import {
  discoveryMapListings,
  findPublicAgencyListings,
} from "@/lib/discover-listings";
import {
  agencyPublicPath,
  isAgencyPublicSlug,
  parseAgencyListingFilters,
} from "@/lib/agency-public-page";
import { DISCOVERY_PAGE_SIZE, listingKinds } from "@/lib/property-discovery";
import { publicPath } from "@/lib/model";
import { publicRobots, serializeJsonLd, siteUrl } from "@/lib/seo";
import "@/styles/discovery-header.css";

type Query = Record<string, string | string[] | undefined>;

async function searchAgency(slug: string, query: Query) {
  const filters = parseAgencyListingFilters(query);
  if (!isAgencyPublicSlug(slug) || !filters) notFound();
  const result = await findPublicAgencyListings(
    slug,
    filters.offer,
    filters.kind,
    filters.page,
  );
  if (!result) notFound();
  const pages = Math.min(
    5000,
    Math.max(1, Math.ceil(result.total / DISCOVERY_PAGE_SIZE)),
  );
  if (filters.page > pages) notFound();
  return { result, filters, pages };
}

export async function agencyListingsMetadata(
  slug: string,
  query: Query,
): Promise<Metadata> {
  const { result, filters } = await searchAgency(slug, query);
  const title = `Caută proprietățile agenției ${result.agency.name}${filters.page > 1 ? ` · Pagina ${filters.page}` : ""}`;
  const description = `Descoperă proprietățile de vânzare și de închiriat oferite de ${result.agency.name}. Compară ofertele pe hartă și contactează agentul pentru detalii sau o vizionare.`;
  const url = siteUrl(agencyPublicPath(slug, { page: filters.page }));
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    robots:
      result.total && !filters.offer && !filters.kind
        ? publicRobots()
        : { index: false, follow: true },
    openGraph: {
      title,
      description,
      url,
      siteName: result.agency.name,
      type: "website",
      images: result.items[0]?.image ? [siteUrl(result.items[0].image)] : [],
    },
  };
}

export async function AgencyListingsPage({
  slug,
  query,
}: {
  slug: string;
  query: Query;
}) {
  const { result, filters, pages } = await searchAgency(slug, query);
  const { agency, items, total } = result;
  const path = agencyPublicPath(slug, filters);
  const title =
    filters.offer === "sale"
      ? "Proprietăți de vânzare"
      : filters.offer === "rent"
        ? "Proprietăți de închiriat"
        : "Proprietățile agenției";
  const count =
    total === 1
      ? "1 proprietate"
      : `${total.toLocaleString("ro-RO")}${total >= 20 ? " de" : ""} proprietăți`;
  const offers = [
    { label: "Toate", value: undefined },
    { label: "De vânzare", value: "sale" },
    { label: "De închiriat", value: "rent" },
  ] as const;
  return (
    <div className="discovery-site discovery-results-site agency-public-site">
      <header className="discovery-header discovery-platform-header agency-public-header">
        <Link
          className="discovery-brand"
          href={agencyPublicPath(slug)}
          aria-label={agency.name}
        >
          <AgencyWordmark brand={agency} adaptToBackground />
        </Link>
        <a className="agency-public-header-link" href="#rezultate">
          Vezi proprietățile <ArrowRight size={16} aria-hidden="true" />
        </a>
      </header>
      <main
        className="discovery-shell discovery-results"
        data-has-listings={items.length > 0 || undefined}
      >
        <div className="discovery-results-column" key={`column:${path}`}>
          <header className="discovery-results-intro">
            <h1>{title}</h1>
            <p className="discovery-result-count">{count}</p>
          </header>
          <div className="discovery-results-controls agency-public-controls">
            <nav
              className="discovery-results-refine"
              aria-label="Tipul ofertei"
            >
              {offers.map(({ label, value }) =>
                value === filters.offer ? (
                  <span
                    key={label}
                    className="discovery-refine-active"
                    aria-current="page"
                  >
                    {label}
                  </span>
                ) : (
                  <Link
                    key={label}
                    href={agencyPublicPath(slug, {
                      ...filters,
                      offer: value,
                      page: 1,
                    })}
                  >
                    {label}
                  </Link>
                ),
              )}
            </nav>
            <form
              className="agency-public-kind"
              action={agencyPublicPath(slug)}
            >
              {filters.offer && (
                <input
                  type="hidden"
                  name="oferta"
                  value={filters.offer === "sale" ? "vanzare" : "inchiriere"}
                />
              )}
              <label>
                <select
                  aria-label="Tipul proprietății"
                  name="tip"
                  defaultValue={filters.kind ?? "toate"}
                >
                  {Object.entries(listingKinds).map(([value, label]) => (
                    <option key={value} value={value}>
                      {value === "toate" ? "Toate tipurile" : label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit">Aplică</button>
            </form>
          </div>
          <section
            className="discovery-results-list"
            id="rezultate"
            aria-label="Lista proprietăților"
            tabIndex={-1}
          >
            {items.length > 0 ? (
              <>
                <script
                  type="application/ld+json"
                  dangerouslySetInnerHTML={{
                    __html: serializeJsonLd({
                      "@context": "https://schema.org",
                      "@type": "ItemList",
                      name: `${agency.name} — ${title}`,
                      itemListElement: items.map((item, index) => ({
                        "@type": "ListItem",
                        position:
                          (filters.page - 1) * DISCOVERY_PAGE_SIZE + index + 1,
                        name: item.title,
                        url: siteUrl(publicPath(item)),
                      })),
                    }),
                  }}
                />
                <div className="discovery-listings">
                  {items.map((item) => (
                    <ListingCard key={item.slug} listing={item} />
                  ))}
                </div>
              </>
            ) : (
              <div className="discovery-empty">
                <h2>
                  {filters.offer || filters.kind
                    ? "Nicio proprietate nu corespunde filtrelor alese."
                    : "Agenția nu are momentan proprietăți publicate."}
                </h2>
                {(filters.offer || filters.kind) && (
                  <Link className="text-button" href={agencyPublicPath(slug)}>
                    Vezi toate proprietățile agenției
                  </Link>
                )}
              </div>
            )}
            {pages > 1 && (
              <nav className="discovery-pagination" aria-label="Paginare">
                {filters.page > 1 && (
                  <Link
                    href={agencyPublicPath(slug, {
                      ...filters,
                      page: filters.page - 1,
                    })}
                  >
                    <ArrowLeft size={16} aria-hidden="true" /> Pagina anterioară
                  </Link>
                )}
                <span>
                  Pagina {filters.page} din {pages}
                </span>
                {filters.page < pages && (
                  <Link
                    href={agencyPublicPath(slug, {
                      ...filters,
                      page: filters.page + 1,
                    })}
                  >
                    Pagina următoare <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                )}
              </nav>
            )}
          </section>
        </div>
        {items.length > 0 && (
          <DiscoveryResultsMap
            key={path}
            listings={discoveryMapListings(items)}
            resultCount={items.length}
          />
        )}
      </main>
    </div>
  );
}
