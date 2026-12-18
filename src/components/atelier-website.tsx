"use client";

import Link from "next/link";
import { PropertyVatNote } from "./property-price";
import { ArrowLeft, ArrowUpRight, Expand, MapPin, Phone } from "lucide-react";
import {
  formatPrice,
  propertyTypeLabel,
  propertyVatLabel,
  safePhone,
} from "@/lib/model";
import { propertyStory } from "@/lib/property-story";
import { AgencyWordmark } from "./agency-wordmark";
import { EditorialWebsite } from "./editorial-website";
import { usePropertyContactConversion } from "./property-contact-conversions";
import { PropertyImage } from "./property-image";
import type { PropertyWebsiteProps } from "./property-website";
import { EditableText } from "./website-editable-text";
import { PropertySectionLinks } from "./property-section-links";

export function AtelierWebsite(props: PropertyWebsiteProps) {
  const {
    property,
    profile,
    brand,
    preview,
    sample = false,
    onEdit,
    previewBackLink,
  } = props;
  const trackContact = usePropertyContactConversion();
  const isPreview = preview || sample;
  const side = property.images.slice(1, 7);
  const unit = property.area_unit === "sqm" ? "m²" : "sq ft";
  const { captions } = propertyStory(property);
  const phone = safePhone(profile.phone || "");
  const phoneHref = /\d/.test(phone) ? `tel:${phone}` : undefined;

  return (
    <EditorialWebsite
      {...props}
      renderHero={({ openPhoto, openViewing }) => {
        const tour = (className: string) => (
          <button
            type="button"
            className={className}
            onClick={openViewing}
            aria-haspopup="dialog"
          >
            Programează o vizionare <ArrowUpRight size={17} />
          </button>
        );
        const photo = (src: string, index: number) => (
          <button
            type="button"
            key={`${src}-${index}`}
            onClick={() => openPhoto(index)}
            aria-label={`Mărește fotografia proprietății ${index + 1}`}
          >
            <PropertyImage
              src={src}
              alt={
                captions[index] || `${property.title} — fotografia ${index + 1}`
              }
              loading="lazy"
            />
            <span className="atelier-expand">
              <Expand size={17} />
            </span>
          </button>
        );

        return (
          <div className="atelier-website">
            {isPreview && (
              <div className="preview-bar">
                <Link
                  href={
                    previewBackLink?.href ||
                    (sample
                      ? "/panou/modele"
                      : `/panou/proprietati/${property.id}`)
                  }
                >
                  <ArrowLeft size={15} />
                  {previewBackLink?.label ||
                    (sample ? "Înapoi la colecție" : "Înapoi la editor")}
                </Link>
                <span>
                  {sample
                    ? "Previzualizare design · Proprietate demonstrativă"
                    : "Previzualizarea site-ului salvat · Nu este un link public"}
                </span>
                {sample && (
                  <Link href="/panou/proprietati/noua?template=panorama">
                    Folosește acest design <ArrowUpRight size={14} />
                  </Link>
                )}
              </div>
            )}
            <header className="atelier-nav" id="home">
              <a className="atelier-brand" href="#home">
                {brand ? (
                  <AgencyWordmark brand={brand} adaptToBackground />
                ) : (
                  profile.agency || profile.name || "Agentul tău"
                )}
              </a>
              <nav aria-label="Navigarea proprietății">
                <PropertySectionLinks property={property} sample={sample} />
              </nav>
              <div className="atelier-nav-actions">
                {phoneHref && (
                  <a
                    className="atelier-nav-call"
                    href={phoneHref}
                    aria-label={
                      profile.profile_role === "owner"
                        ? "Apelează proprietarul"
                        : "Apelează agentul"
                    }
                    onClick={() => trackContact("phone")}
                  >
                    <Phone size={15} aria-hidden="true" />
                  </a>
                )}
                {tour("atelier-button atelier-nav-tour")}
              </div>
            </header>
            <section
              className="atelier-hero-stage"
              aria-label="Prezentarea proprietății"
            >
              <section
                className={`atelier-mosaic ${side.length ? "" : "atelier-mosaic-single"}`}
                aria-label="Fotografiile proprietății"
              >
                {property.images[0] ? (
                  <button
                    className="atelier-cover"
                    onClick={() => openPhoto(0)}
                    aria-label="Mărește prima fotografie a proprietății"
                  >
                    <PropertyImage
                      src={property.images[0]}
                      alt={`${property.title} — fotografie de copertă`}
                      fetchPriority="high"
                      sizes="100vw"
                    />
                    <span className="atelier-cover-label">
                      {propertyTypeLabel(property.type)}
                      <span>
                        {property.transaction === "rent"
                          ? "DE ÎNCHIRIAT"
                          : "DE VÂNZARE"}
                      </span>
                    </span>
                    <span className="atelier-cover-note">
                      O primă privire. <ArrowUpRight size={18} />
                    </span>
                  </button>
                ) : (
                  <div className="atelier-no-photo">
                    Aici vor apărea fotografiile proprietății tale.
                  </div>
                )}
                {side.length > 0 && (
                  <div
                    className="atelier-mosaic-side"
                    style={{
                      gridTemplateColumns: `repeat(${Math.ceil(side.length / 2)}, minmax(0,1fr))`,
                    }}
                    data-odd={side.length % 2 === 1}
                    data-count={side.length}
                  >
                    {side.map((src, index) => photo(src, index + 1))}
                  </div>
                )}
                {property.images.length > 0 && (
                  <button
                    className="atelier-all-photos"
                    onClick={() => openPhoto(0)}
                  >
                    <Expand size={14} />
                    Vezi toate cele {property.images.length} fotografii
                  </button>
                )}
              </section>
              <div className="atelier-intro" id="residence">
                <div className="atelier-intro-copy">
                  <h1>
                    <EditableText
                      field="title"
                      value={property.title || "O altă perspectivă."}
                      onEdit={onEdit}
                    />
                  </h1>
                  <p className="atelier-intro-address property-hero-address">
                    <MapPin size={16} aria-hidden="true" />
                    <span>
                      <EditableText
                        field="location"
                        value={property.location || "Adresa proprietății"}
                        onEdit={onEdit}
                      />
                    </span>
                  </p>
                </div>
                <dl className="atelier-facts">
                  <div>
                    <dt>
                      {property.bedrooms === 1 ? "dormitor" : "dormitoare"}
                    </dt>
                    <dd>{property.bedrooms}</dd>
                  </div>
                  <div>
                    <dt>{property.bathrooms === 1 ? "baie" : "băi"}</dt>
                    <dd>{property.bathrooms}</dd>
                  </div>
                  <div>
                    <dt className="atelier-area-label">Suprafață locuibilă</dt>
                    <dd>
                      {property.area.toLocaleString("ro-RO")} {unit}
                    </dd>
                  </div>
                </dl>
                <div className="atelier-intro-price">
                  <p
                    className="atelier-price"
                    aria-label={[
                      formatPrice(property),
                      propertyVatLabel(property),
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    <span>
                      {property.price.toLocaleString("ro-RO", {
                        maximumFractionDigits: 0,
                      })}
                    </span>{" "}
                    <small>{property.currency}</small>
                    {property.transaction === "rent" && (
                      <small className="atelier-price-period">/ lună</small>
                    )}
                    <PropertyVatNote property={property} />
                  </p>
                  <small>
                    {sample
                      ? "Date exemplificative"
                      : property.transaction === "rent"
                        ? "Chirie lunară"
                        : "Preț de vânzare"}
                  </small>
                </div>
                <div className="atelier-intro-action">
                  {tour("atelier-button atelier-hero-tour")}
                </div>
              </div>
            </section>
          </div>
        );
      }}
    />
  );
}
