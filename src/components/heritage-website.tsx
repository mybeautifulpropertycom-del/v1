"use client";
import { EditorialWebsite } from "./editorial-website";
import { PropertySectionLinks } from "./property-section-links";
import { HeritageHeroPhotos } from "./heritage-hero-photos";
import { AgencyWordmark } from "./agency-wordmark";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, MapPin, Menu } from "lucide-react";
import { formatPrice } from "@/lib/model";
import type { PropertyWebsiteProps } from "./property-website";
import { ViewingDialog } from "./viewing-dialog";
import { EditableText } from "./website-editable-text";

export function HeritageWebsite({
  property,
  profile,
  brand,
  preview = false,
  sample = false,
  onEdit,
  film,
  videoPanel,
  videoIncluded = true,
  previewBackLink,
}: PropertyWebsiteProps) {
  const [viewing, setViewing] = useState(false);
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const isPreview = preview || sample;
  const unit = property.area_unit === "sqm" ? "m²" : "sq ft";
  const size = `${property.area.toLocaleString("ro-RO")} ${unit}`;
  const priceLabel = sample
    ? "Preț exemplificativ"
    : property.transaction === "rent"
      ? "Chirie lunară"
      : "Preț de vânzare";
  const bedrooms = `${property.bedrooms} ${property.bedrooms === 1 ? "dormitor" : "dormitoare"}`;
  const bathrooms = `${property.bathrooms} ${property.bathrooms === 1 ? "baie" : "băi"}`;
  const openViewing = () => {
    if (mobileMenu.current) mobileMenu.current.open = false;
    setViewing(true);
  };
  const tourButton = (className = "heritage-button") => (
    <button
      type="button"
      className={className}
      aria-haspopup="dialog"
      onClick={openViewing}
    >
      Programează o vizionare <ArrowUpRight size={15} />
    </button>
  );
  return (
    <>
      <div className="property-website website-minimal heritage-website">
        {isPreview && (
          <div className="preview-bar">
            <Link
              href={
                previewBackLink?.href ||
                (sample ? "/panou/modele" : `/panou/proprietati/${property.id}`)
              }
            >
              <ArrowLeft size={15} />
              {previewBackLink?.label ||
                (sample ? "Înapoi la colecție" : "Înapoi la editor")}
            </Link>
            <span>
              {sample
                ? "The Heritage · Previzualizare design · Proprietate demonstrativă"
                : "Previzualizarea site-ului salvat · Nu este un link public"}
            </span>
            {sample && (
              <Link href="/panou/proprietati/noua?template=minimal">
                Folosește acest design <ArrowUpRight size={14} />
              </Link>
            )}
          </div>
        )}
        <main>
          <section
            className="heritage-hero-stage"
            id="home"
            aria-label="Prezentarea proprietății"
          >
            <HeritageHeroPhotos
              images={property.images}
              title={property.title}
              sample={sample}
            >
              <header className="heritage-nav">
                <a className="heritage-wordmark" href="#home">
                  {brand ? (
                    <AgencyWordmark brand={brand} />
                  ) : (
                    <span>{profile.agency || profile.name}</span>
                  )}
                </a>
                <nav aria-label="Navigarea proprietății">
                  <PropertySectionLinks property={property} sample={sample} />
                </nav>
                <div className="heritage-nav-actions">
                  <details
                    className="heritage-mobile-menu"
                    ref={mobileMenu}
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && event.currentTarget.open) {
                        event.currentTarget.open = false;
                        event.currentTarget.querySelector("summary")?.focus();
                      }
                    }}
                  >
                    <summary aria-label="Meniu">
                      <Menu size={18} aria-hidden="true" />
                    </summary>
                    <nav aria-label="Navigarea proprietății">
                      <PropertySectionLinks
                        property={property}
                        sample={sample}
                        onNavigate={() => {
                          if (mobileMenu.current)
                            mobileMenu.current.open = false;
                        }}
                      />
                    </nav>
                  </details>
                  {tourButton("heritage-nav-tour")}
                </div>
              </header>
              <div className="heritage-hero">
                <div className="heritage-hero-copy">
                  <h1>
                    <EditableText
                      field="title"
                      value={property.title || "Un plus de personalitate."}
                      onEdit={onEdit}
                    />
                  </h1>
                  <p className="heritage-hero-address property-hero-address">
                    <MapPin size={16} aria-hidden="true" />
                    <span>
                      <EditableText
                        field="location"
                        value={property.location || "Adresa proprietății tale"}
                        onEdit={onEdit}
                      />
                    </span>
                  </p>
                  <div className="heritage-hero-summary">
                    <dl className="heritage-facts">
                      <div className="heritage-hero-price">
                        <dt>{priceLabel}</dt>
                        <dd>{formatPrice(property)}</dd>
                      </div>
                      <div>
                        <dt className="sr-only">Dormitoare</dt>
                        <dd>{bedrooms}</dd>
                      </div>
                      <div>
                        <dt className="sr-only">Băi</dt>
                        <dd>{bathrooms}</dd>
                      </div>
                      <div>
                        <dt className="sr-only">Suprafață locuibilă</dt>
                        <dd>{size}</dd>
                      </div>
                    </dl>
                    {tourButton("heritage-button heritage-hero-action")}
                  </div>
                </div>
              </div>
            </HeritageHeroPhotos>
          </section>
        </main>
      </div>
      <EditorialWebsite
        property={property}
        profile={profile}
        brand={brand}
        preview={preview}
        sample={sample}
        onEdit={onEdit}
        film={film}
        videoPanel={videoPanel}
        videoIncluded={videoIncluded}
        bodyOnly
      />
      {viewing && (
        <ViewingDialog
          slug={property.slug}
          agentName={profile.name}
          preview={isPreview}
          onClose={() => setViewing(false)}
        />
      )}
    </>
  );
}
