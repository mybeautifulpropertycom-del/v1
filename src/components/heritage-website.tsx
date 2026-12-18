"use client";
import { PropertyPriceDetails } from "./property-price";
import { EditorialWebsite } from "./editorial-website";
import { PropertySectionLinks } from "./property-section-links";
import { HeritageHeroPhotos } from "./heritage-hero-photos";
import { AgencyWordmark } from "./agency-wordmark";
import { usePropertyContactConversion } from "./property-contact-conversions";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, MapPin, Phone } from "lucide-react";
import { formatPrice, propertyColorScheme, safePhone } from "@/lib/model";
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
  videoUpgradeHref,
  onVideoUpgrade,
  previewBackLink,
}: PropertyWebsiteProps) {
  const [viewing, setViewing] = useState(false);
  const trackContact = usePropertyContactConversion();
  const colorScheme = propertyColorScheme(property);
  const phone = safePhone(profile.phone);
  const isPreview = preview || sample;
  const previewBar = useRef<HTMLDivElement>(null);
  const heroStage = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = previewBar.current;
    const stage = heroStage.current;
    if (!bar || !stage) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const bounds = bar.getBoundingClientRect();
      const visibleHeight = Math.max(0, Math.min(bounds.height, bounds.bottom));
      stage.style.setProperty("--hero-preview-height", `${visibleHeight}px`);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(bar);
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [isPreview]);
  const unit = property.area_unit === "sqm" ? "m²" : "sq ft";
  const size = `${property.area.toLocaleString("ro-RO")} ${unit}`;
  const priceLabel = sample
    ? "Preț exemplificativ"
    : property.transaction === "rent"
      ? "Chirie lunară"
      : "Preț de vânzare";
  const bedrooms = `${property.bedrooms} ${property.bedrooms === 1 ? "dormitor" : "dormitoare"}`;
  const bathrooms = `${property.bathrooms} ${property.bathrooms === 1 ? "baie" : "băi"}`;
  const tourButton = (className = "heritage-button") => (
    <button
      type="button"
      className={className}
      aria-haspopup="dialog"
      onClick={() => setViewing(true)}
    >
      Programează o vizionare <ArrowUpRight size={15} />
    </button>
  );
  return (
    <>
      <div className="property-website website-minimal heritage-website">
        {isPreview && (
          <div className="preview-bar" ref={previewBar}>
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
            ref={heroStage}
            className="heritage-hero-stage"
            data-property-color={colorScheme === "dark" ? "dark" : undefined}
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
                    <AgencyWordmark brand={brand} adaptToBackground />
                  ) : (
                    <span>{profile.agency || profile.name}</span>
                  )}
                </a>
                <nav aria-label="Navigarea proprietății">
                  <PropertySectionLinks property={property} sample={sample} />
                </nav>
                <div className="heritage-nav-actions">
                  {/\d/.test(phone) && (
                    <a
                      className="heritage-nav-call"
                      href={`tel:${phone}`}
                      aria-label={
                        profile.profile_role === "owner"
                          ? "Apelează proprietarul"
                          : "Apelează agentul"
                      }
                      onClick={() => trackContact("phone")}
                    >
                      <Phone size={16} aria-hidden="true" />
                    </a>
                  )}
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
                      <div className="heritage-hero-price property-presentation-price">
                        <dt>
                          <PropertyPriceDetails
                            property={property}
                            label={priceLabel}
                          />
                        </dt>
                        <dd className="property-price-value">
                          {formatPrice(property)}
                        </dd>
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
        videoUpgradeHref={videoUpgradeHref}
        onVideoUpgrade={onVideoUpgrade}
        bodyOnly
      />
      {viewing && (
        <ViewingDialog
          slug={property.slug}
          colorScheme={colorScheme}
          agentName={profile.name}
          preview={isPreview}
          onClose={() => setViewing(false)}
        />
      )}
    </>
  );
}
