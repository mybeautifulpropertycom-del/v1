import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { AgencyWordmark } from "./agency-wordmark";
import { WhatsAppContactLink } from "./whatsapp-contact-link";
import { publicAgencyWhatsAppNumber } from "@/lib/agency-public-contact.server";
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
import { DISCOVERY_PAGE_SIZE } from "@/lib/property-discovery";
import { serializeJsonLd } from "@/lib/seo";
import { agencyJsonLd, agencyMetadata } from "@/lib/agency-seo";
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
  return agencyMetadata(result, filters);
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
  const whatsapp = await publicAgencyWhatsAppNumber(slug);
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
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(agencyJsonLd(result, filters, whatsapp)),
        }}
      />
      <header className="discovery-header discovery-platform-header agency-public-header">
        <Link
          className="discovery-brand"
          href={agencyPublicPath(slug)}
          aria-label={agency.name}
        >
          <AgencyWordmark brand={agency} adaptToBackground />
        </Link>
        {whatsapp && (
          <div className="agency-public-header-actions">
            <WhatsAppContactLink
              phone={whatsapp}
              message="Bună ziua! Vreau să vând / închiriez o proprietate. Mă puteți îndruma?"
            >
              Vinzi sau Închiriezi?
            </WhatsAppContactLink>
          </div>
        )}
      </header>
      <main
        className="discovery-shell discovery-results"
        data-has-listings={items.length > 0 || undefined}
      >
        <div className="discovery-results-column" key={`column:${path}`}>
          <header className="discovery-results-intro">
            <h1>{agency.name}</h1>
            <p className="discovery-result-count">
              {title} · {count}
            </p>
            <p className="agency-public-description">
              {total > 0
                ? `Explorează proprietățile publicate de ${agency.name}: fotografii, prețuri și detalii pentru fiecare ofertă.`
                : whatsapp
                  ? `Vrei să vinzi sau să închiriezi? Contactează ${agency.name} pentru informații și îndrumare.`
                  : `Pagina agenției ${agency.name}. Aici vor fi afișate proprietățile publicate de agenție.`}
            </p>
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
          </div>
          <section
            className="discovery-results-list"
            id="rezultate"
            aria-label="Lista proprietăților"
            tabIndex={-1}
          >
            {items.length > 0 ? (
              <>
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
