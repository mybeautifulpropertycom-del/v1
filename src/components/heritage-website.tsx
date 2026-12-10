"use client";
import { presentationCopy, propertyInvitation } from "@/lib/presentation-copy";
import { propertyExtraDetail, propertyTypeLabel } from "@/lib/model";
import { PropertyMortgage } from "./property-mortgage";
import { PropertyNeighbourhood } from "./property-neighbourhood";
import { PropertySectionLinks } from "./property-section-links";
import { PropertyImage } from "./property-image";
import { HeritageHeroPhotos } from "./heritage-hero-photos";
import { AgentAvatar } from "./agent-avatar";
import { AgencyWordmark } from "./agency-wordmark";
import { PropertyWhatsAppLink } from "./property-whatsapp-link";
import { usePropertyContactConversion } from "./property-contact-conversions";
import { PropertyMobileContact } from "./property-mobile-contact";
import { FooterBrand, FooterIdentityLogo } from "./footer-brand";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Film,
  Mail,
  MapPin,
  Menu,
  Phone,
} from "lucide-react";
import { formatPrice, safePhone } from "@/lib/model";
import { propertyIntroductionField, propertyStory } from "@/lib/property-story";
import type { PropertyWebsiteProps } from "./property-website";
import { EditableText } from "./website-editable-text";
import { PropertyPhotoDialog } from "./property-photo-dialog";
import { ViewingDialog } from "./viewing-dialog";
import { HeritageContactForm } from "./heritage-contact-form";
import { PropertyDetailsGallery } from "./property-details-gallery";

function HeritagePhotoGallery({
  photographs,
  title,
  description,
  onOpen,
}: {
  photographs: { src: string; index: number }[];
  title: string;
  description: ReactNode;
  onOpen: (index: number) => void;
}) {
  const [first, second, third, fourth, fifth, ...rest] = photographs;
  const tile = (photo: (typeof photographs)[number], sizes: string) => (
    <button
      key={photo.index}
      className="heritage-gallery-photo"
      type="button"
      aria-haspopup="dialog"
      aria-label={`Mărește fotografia proprietății ${photo.index + 1}`}
      onClick={() => onOpen(photo.index)}
    >
      <PropertyImage
        src={photo.src}
        alt={`${title} — fotografia ${photo.index + 1}`}
        sizes={sizes}
        loading="lazy"
      />
    </button>
  );

  return (
    <section
      className="heritage-gallery heritage-pad"
      id="gallery"
      aria-labelledby="heritage-gallery-title"
    >
      <div className="heritage-gallery-mosaic">
        <div className="heritage-gallery-column heritage-gallery-story">
          <div className="heritage-gallery-intro">
            <h2
              id="heritage-gallery-title"
              className="presentation-section-heading"
            >
              {presentationCopy.gallery.accent}
            </h2>
            <p>{description}</p>
          </div>
          {first ? (
            tile(first, "(max-width: 767px) 88vw, 35vw")
          ) : (
            <p className="heritage-gallery-empty">
              Fotografiile proprietății vor apărea aici.
            </p>
          )}
        </div>
        {second && (
          <div className="heritage-gallery-column heritage-gallery-main">
            {tile(second, "(max-width: 767px) 44vw, 40vw")}
            {third && tile(third, "(max-width: 767px) 44vw, 40vw")}
          </div>
        )}
        {fourth && (
          <div className="heritage-gallery-column heritage-gallery-side">
            {tile(fourth, "(max-width: 767px) 44vw, 24vw")}
            {fifth && tile(fifth, "(max-width: 767px) 44vw, 24vw")}
          </div>
        )}
      </div>
      {rest.length > 0 && (
        <div className="heritage-gallery-more">
          {rest.map((photo) => tile(photo, "(max-width: 767px) 44vw, 22vw"))}
        </div>
      )}
    </section>
  );
}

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
  const [lightbox, setLightbox] = useState<number | null>(null);
  const copy = propertyStory(property);
  const introductionField = propertyIntroductionField(property);
  const isPreview = preview || sample;
  const trackContact = usePropertyContactConversion();
  const unit = property.area_unit === "sqm" ? "m²" : "sq ft";
  const size = `${property.area.toLocaleString("ro-RO")} ${unit}`;
  const extraDetail = propertyExtraDetail(property);
  const photographs = property.images
    .map((src, index) => ({ src, index }))
    .filter(({ src }) => src);
  const secondaryPhoto = property.images[1] || property.images[0];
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
  const detailsTourButton = (
    <button
      type="button"
      className="heritage-button heritage-details-tour"
      aria-haspopup="dialog"
      onClick={openViewing}
    >
      <CalendarDays size={18} aria-hidden="true" />
      <span>Programează o vizionare</span>
      <ChevronRight size={17} aria-hidden="true" />
    </button>
  );

  return (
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
                  <>
                    {sample && (
                      <span
                        className="heritage-wordmark-initials"
                        aria-hidden="true"
                      >
                        {profile.name
                          .trim()
                          .split(/\s+/)
                          .map((name) => name[0])
                          .slice(0, 2)
                          .join("")}
                        <ArrowUpRight size={14} />
                      </span>
                    )}
                    <span>{profile.agency || profile.name}</span>
                  </>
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
                        if (mobileMenu.current) mobileMenu.current.open = false;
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
        <section
          className="heritage-story heritage-section heritage-pad"
          id="story"
        >
          <div className="heritage-story-layout">
            <div className="heritage-story-copy">
              <div className="heritage-story-text">
                <span className="heritage-kicker">O perspectivă nouă</span>
                <h2>
                  <EditableText
                    field="copy.storyTitle"
                    value={copy.storyTitle}
                    onEdit={onEdit}
                  />
                  <br />
                  <em>
                    <EditableText
                      field="copy.storyAccent"
                      value={copy.storyAccent}
                      onEdit={onEdit}
                    />
                  </em>
                </h2>
                <p>
                  <EditableText
                    field={`copy.${introductionField}`}
                    value={copy[introductionField]}
                    onEdit={onEdit}
                  />
                </p>
              </div>
            </div>
            <figure className="heritage-album-photo">
              {secondaryPhoto ? (
                <button
                  type="button"
                  onClick={() => setLightbox(property.images[1] ? 1 : 0)}
                  aria-label="Descoperă fotografia locuinței"
                >
                  <PropertyImage
                    src={secondaryPhoto}
                    alt={`${property.title} — o privire mai atentă`}
                    loading="lazy"
                  />
                </button>
              ) : (
                <div className="heritage-image-empty">
                  Adaugă o fotografie care să spună povestea.
                </div>
              )}
              <span className="heritage-seal">
                <strong>Următorul tău</strong>
                <em>capitol</em>
              </span>
            </figure>
            <div className="heritage-story-action">
              {tourButton("heritage-link")}
            </div>
          </div>
        </section>
        <section
          className="heritage-details heritage-section heritage-pad"
          id="details"
          aria-labelledby="heritage-details-title"
        >
          <div className="heritage-details-summary">
            <div className="heritage-details-copy">
              <h2
                id="heritage-details-title"
                className="presentation-section-heading"
              >
                {presentationCopy.heritageDetails.title}
                <br />
                <em>{presentationCopy.heritageDetails.accent}</em>
              </h2>
            </div>
            <dl className="heritage-details-price">
              <dt>
                {property.transaction === "rent"
                  ? "Chirie lunară"
                  : "Preț solicitat"}
              </dt>
              <dd>{formatPrice(property)}</dd>
            </dl>
            <div className="heritage-details-panel heritage-details-specs">
              <h3>Detalii</h3>
              <dl className="heritage-property-details">
                {[
                  ["Tipul proprietății", propertyTypeLabel(property.type)],
                  ...(property.construction_year != null
                    ? [
                        [
                          "Anul de construcție",
                          String(property.construction_year),
                        ],
                      ]
                    : []),
                  [
                    property.type === "Land"
                      ? "Suprafață teren"
                      : "Suprafață utilă",
                    size,
                  ],
                  ...(extraDetail
                    ? [[extraDetail.label, extraDetail.value]]
                    : []),
                  ["Dormitoare", String(property.bedrooms)],
                  ["Băi", String(property.bathrooms)],
                  ["Adresă", property.location || "—"],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {detailsTourButton}
            </div>
          </div>
          <div className="heritage-details-visuals">
            <PropertyDetailsGallery
              id="details-gallery"
              className="heritage-details-media"
              images={property.images}
              title={property.title}
              onOpen={setLightbox}
            />
            {property.amenities.length > 0 && (
              <div className="heritage-details-panel heritage-details-amenities">
                <h3>Facilități și dotări</h3>
                <ul aria-label="Dotările proprietății">
                  {property.amenities.map((feature, index) => (
                    <li key={`${feature}-${index}`}>{feature}</li>
                  ))}
                </ul>
                {detailsTourButton}
              </div>
            )}
          </div>
        </section>
        {videoIncluded && (film?.src || isPreview) && (
          <section
            className="heritage-film heritage-section heritage-pad"
            id="film"
            aria-labelledby="heritage-film-title"
          >
            <div className="heritage-film-heading">
              <h2 id="heritage-film-title">
                Videoclip <em>de prezentare</em>
              </h2>
              <span className="heritage-kicker">LOCUINȚA PRINDE VIAȚĂ</span>
            </div>
            {film?.src && videoPanel}
            {film?.src ? (
              <>
                <video
                  controlsList="nodownload"
                  onContextMenu={(event) => event.preventDefault()}
                  controls
                  playsInline
                  preload="metadata"
                  poster={film.poster || property.images[0]}
                  aria-label={`${property.title} — filmul proprietății`}
                >
                  <source src={film.src} />
                  {film.captions && (
                    <track
                      default
                      kind="captions"
                      src={film.captions}
                      srcLang="en"
                      label="Engleză"
                    />
                  )}
                  Browserul tău nu poate reda acest videoclip.
                </video>
              </>
            ) : videoPanel ? (
              videoPanel
            ) : (
              <div className="heritage-film-preview">
                {property.images[0] && (
                  <PropertyImage
                    src={property.images[0]}
                    alt=""
                    loading="lazy"
                  />
                )}
                <div>
                  <span className="heritage-kicker">Aici începe o poveste</span>
                  <Film size={28} strokeWidth={1} />
                  <p>Filmul proprietății va apărea aici când este gata.</p>
                  <small>
                    Previzualizarea secțiunii video · Nu a fost generat încă
                    niciun film
                  </small>
                </div>
              </div>
            )}
          </section>
        )}
        <PropertyNeighbourhood property={property} sample={sample} />
        <PropertyMortgage property={property} />
        <HeritagePhotoGallery
          photographs={photographs}
          title={property.title}
          description={
            <EditableText
              field="copy.galleryBody"
              value={
                copy.galleryBody ||
                "Descoperă fotografiile. Programează o vizionare pentru a vedea detaliile la fața locului."
              }
              onEdit={onEdit}
            />
          }
          onOpen={setLightbox}
        />
        <section
          className="heritage-contact heritage-pad"
          id="contact"
          aria-labelledby="heritage-contact-title"
        >
          <div className="heritage-agent landing-agent">
            <span className="heritage-kicker presentation-agent-kicker">
              {presentationCopy.agent.subtitle}
            </span>
            <h2
              className="presentation-agent-heading"
              id="heritage-contact-title"
            >
              {presentationCopy.agent.title}
            </h2>
            <div className="heritage-agent-profile landing-agent-profile">
              <span className="heritage-agent-monogram">
                <AgentAvatar profile={profile} />
              </span>
              <div>
                <strong>{profile.name || "Agentul tău"}</strong>
                {(brand?.name || profile.agency) && (
                  <span>{brand?.name || profile.agency}</span>
                )}
              </div>
            </div>
            {profile.bio && <p>{profile.bio}</p>}
            <div className="heritage-agent-links">
              {profile.phone && (
                <a
                  href={`tel:${safePhone(profile.phone)}`}
                  onClick={() => trackContact("phone")}
                >
                  <Phone size={18} />
                  <span>
                    <small>Telefon</small>
                    {profile.phone}
                  </span>
                  <ArrowUpRight size={17} />
                </a>
              )}
              {profile.email && (
                <a href={`mailto:${profile.email}`}>
                  <Mail size={18} />
                  <span>
                    <small>E-mail</small>
                    {profile.email}
                  </span>
                  <ArrowUpRight size={17} />
                </a>
              )}
              <PropertyWhatsAppLink
                phone={profile.phone}
                location={property.location}
              />
            </div>
          </div>
          <HeritageContactForm
            slug={property.slug}
            agentName={profile.name}
            preview={isPreview}
          />
        </section>
        <section className="heritage-invitation">
          {property.images[0] && (
            <PropertyImage src={property.images[0]} alt="" loading="lazy" />
          )}
          <div>
            <span className="heritage-kicker">
              {presentationCopy.invitation.eyebrow}
            </span>
            <h2 className="presentation-invitation-heading">
              {presentationCopy.invitation.title}
              <br />
              <em>{presentationCopy.invitation.accent}</em>
            </h2>
            <p className="heritage-invitation-copy">
              {propertyInvitation(property.location)}
            </p>
            {tourButton("heritage-button heritage-button-paper")}
            <span className="heritage-invitation-note">
              {presentationCopy.invitation.note}
            </span>
          </div>
        </section>
      </main>
      <footer
        className="heritage-footer heritage-pad property-footer"
        data-white-label={brand ? true : undefined}
      >
        <a href="#home" className="footer-identity">
          <FooterIdentityLogo brand={brand} />
          <span className="footer-agent-details">
            <span>{brand?.name || profile.agency || profile.name}</span>
            <span className="footer-mobile-address">{property.location}</span>
          </span>
        </a>
        <FooterBrand />
      </footer>
      <PropertyMobileContact
        phone={profile.phone}
        location={property.location}
        profileRole={profile.profile_role}
        startSection="details-gallery"
      />
      {viewing && (
        <ViewingDialog
          slug={property.slug}
          agentName={profile.name}
          preview={isPreview}
          onClose={() => setViewing(false)}
        />
      )}
      {lightbox !== null && (
        <PropertyPhotoDialog
          images={property.images}
          title={property.title}
          initial={lightbox}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
