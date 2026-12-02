"use client";
import { presentationCopy, propertyInvitation } from "@/lib/presentation-copy";
import { propertyExtraDetail, propertyTypeLabel } from "@/lib/model";
import { PropertyMortgage } from "./property-mortgage";
import { PropertyNeighbourhood } from "./property-neighbourhood";
import { PropertySectionLinks } from "./property-section-links";
import { PropertyImage } from "./property-image";
import { AgentAvatar } from "./agent-avatar";
import { PropertyWhatsAppLink } from "./property-whatsapp-link";
import { PropertyMobileContact } from "./property-mobile-contact";
import { FooterBrand, FooterIdentityLogo } from "./footer-brand";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Asterisk,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Expand,
  Film,
  Mail,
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

function HeritagePhotoMosaic({
  photographs,
  title,
  onOpen,
}: {
  photographs: { src: string; index: number }[];
  title: string;
  onOpen: (index: number) => void;
}) {
  const [selected, setSelected] = useState(0);
  const count = photographs.length;
  if (!count)
    return (
      <div className="heritage-gallery-empty">
        Fotografiile proprietății vor apărea aici.
      </div>
    );

  const current = Math.min(selected, count - 1);
  const featured = photographs[current];
  const tiles = photographs.filter((_, position) => position !== current);
  const move = (offset: number) =>
    setSelected((current + count + offset) % count);
  const photoButton = (photo: (typeof photographs)[number], sizes: string) => (
    <button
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
    <div className="heritage-photo-grid">
      <div className="heritage-photo-top">
        <figure className="heritage-photo-featured">
          {photoButton(featured, "(max-width: 767px) 88vw, 46vw")}
          {count > 1 && (
            <div className="heritage-photo-controls">
              <button
                type="button"
                aria-label="Fotografia anterioară"
                onClick={() => move(-1)}
              >
                <ArrowLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Fotografia următoare"
                onClick={() => move(1)}
              >
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </div>
          )}
          <span
            className="heritage-photo-count"
            aria-live="polite"
            aria-atomic="true"
          >
            {String(current + 1).padStart(2, "0")} / {count}
          </span>
        </figure>
        {tiles.length > 0 && (
          <div className="heritage-photo-side">
            {tiles.slice(0, 3).map((photo, index) => (
              <figure key={photo.index}>
                {photoButton(
                  photo,
                  index === 0
                    ? "(max-width: 767px) 44vw, 35vw"
                    : "(max-width: 767px) 44vw, 18vw",
                )}
              </figure>
            ))}
          </div>
        )}
      </div>
      {tiles.length > 3 && (
        <div className="heritage-photo-bottom">
          {tiles.slice(3).map((photo) => (
            <figure key={photo.index}>
              {photoButton(photo, "(max-width: 767px) 44vw, 17vw")}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}

function HeritageDetailsGallery({
  photographs,
  title,
  onOpen,
}: {
  photographs: { src: string; index: number }[];
  title: string;
  onOpen: (index: number) => void;
}) {
  const [selected, setSelected] = useState(0);
  const thumbnails = useRef<HTMLDivElement>(null);
  const count = photographs.length;
  const index = Math.min(selected, count - 1);
  const photograph = photographs[index];

  if (!photograph)
    return (
      <div className="heritage-details-media">
        <div className="heritage-image-empty">
          Fotografiile proprietății vor apărea aici.
        </div>
      </div>
    );

  const select = (next: number) => {
    setSelected(next);
    const rail = thumbnails.current;
    const thumbnail = rail?.children.item(next);
    if (!rail || !(thumbnail instanceof HTMLElement)) return;
    rail.scrollLeft = Math.min(
      thumbnail.offsetLeft,
      Math.max(
        rail.scrollLeft,
        thumbnail.offsetLeft + thumbnail.offsetWidth - rail.clientWidth,
      ),
    );
  };

  return (
    <div
      className="heritage-details-media"
      role="group"
      aria-label="Fotografiile proprietății"
    >
      <div className="heritage-details-stage">
        <button
          type="button"
          className="heritage-details-image"
          aria-label="Deschide galeria foto a proprietății"
          aria-haspopup="dialog"
          onClick={() => onOpen(photograph.index)}
        >
          <PropertyImage
            src={photograph.src}
            alt={`${title} — fotografia ${photograph.index + 1}`}
            sizes="(max-width: 767px) 88vw, 46vw"
            loading="lazy"
          />
          <span className="heritage-details-photo-control heritage-details-expand">
            <Expand size={17} aria-hidden="true" />
          </span>
        </button>
        {count > 1 && (
          <>
            <button
              type="button"
              className="heritage-details-photo-control heritage-details-previous"
              aria-label="Fotografia anterioară"
              onClick={() => select((index - 1 + count) % count)}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="heritage-details-photo-control heritage-details-next"
              aria-label="Fotografia următoare"
              onClick={() => select((index + 1) % count)}
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </>
        )}
        <span
          className="heritage-details-photo-count"
          aria-live="polite"
          aria-atomic="true"
        >
          {index + 1} / {count}
        </span>
      </div>
      {count > 1 && (
        <div
          ref={thumbnails}
          className="heritage-details-thumbnails"
          role="group"
          aria-label="Miniaturi"
        >
          {photographs.map((photo, photoIndex) => (
            <button
              key={photo.index}
              type="button"
              aria-current={photoIndex === index ? "true" : undefined}
              aria-label={`Afișează fotografia ${photo.index + 1}`}
              onClick={() => select(photoIndex)}
            >
              <PropertyImage
                src={photo.src}
                alt=""
                sizes="(max-width: 767px) 23vw, 10vw"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function HeritageWebsite({
  property,
  profile,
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
  const [highlights, setHighlights] = useState(false);
  const copy = propertyStory(property);
  const introductionField = propertyIntroductionField(property);
  const isPreview = preview || sample;
  const unit = property.area_unit === "sqm" ? "m²" : "sq ft";
  const size = `${property.area.toLocaleString("ro-RO")} ${unit}`;
  const extraDetail = propertyExtraDetail(property);
  const photographs = property.images
    .map((src, index) => ({ src, index }))
    .filter(({ src }) => src);
  const visiblePhotographs = highlights ? photographs.slice(0, 3) : photographs;
  const secondaryPhoto = property.images[1] || property.images[0];
  const facts = [
    [
      formatPrice(property),
      sample
        ? "Preț exemplificativ"
        : property.transaction === "rent"
          ? "Chirie lunară"
          : "Preț de vânzare",
    ],
    [
      String(property.bedrooms),
      property.bedrooms === 1 ? "dormitor" : "dormitoare",
    ],
    [String(property.bathrooms), property.bathrooms === 1 ? "baie" : "băi"],
    [size, "Suprafață locuibilă"],
  ];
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
      <header className="heritage-nav heritage-pad">
        <a className="heritage-wordmark" href="#home">
          <span>{profile.agency || profile.name}</span>
          <Asterisk size={21} strokeWidth={1} />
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
      <main>
        <section
          className="heritage-hero-stage"
          id="home"
          aria-label="Prezentarea proprietății"
        >
          <div className="heritage-hero">
            <div className="heritage-cover">
              {property.images[0] ? (
                <PropertyImage
                  className="heritage-cover-image"
                  src={property.images[0]}
                  alt={`${property.title} — vedere principală`}
                  fetchPriority="high"
                  sizes="100vw"
                />
              ) : (
                <div className="heritage-image-empty">
                  Fotografia de copertă va apărea aici.
                </div>
              )}
            </div>
            {property.images.length > 0 && (
              <button
                type="button"
                className="heritage-hero-photos"
                aria-haspopup="dialog"
                onClick={() => setLightbox(0)}
              >
                {property.images.length === 1
                  ? "Vezi fotografia"
                  : `Vezi cele ${property.images.length} fotografii`}
                <Expand size={16} aria-hidden="true" />
              </button>
            )}
            <div className="heritage-hero-copy">
              <h1>
                <EditableText
                  field="title"
                  value={property.title || "Un plus de personalitate."}
                  onEdit={onEdit}
                />
              </h1>
              <p className="heritage-hero-address">
                <EditableText
                  field="location"
                  value={property.location || "Adresa proprietății tale"}
                  onEdit={onEdit}
                />
              </p>
            </div>
          </div>
          <div className="heritage-hero-summary">
            <dl className="heritage-facts">
              {facts.map(([value, label], index) => (
                <div key={label}>
                  <dd>{value}</dd>
                  <dt className={index === 3 ? "sr-only" : undefined}>
                    {label}
                  </dt>
                </div>
              ))}
            </dl>
            {tourButton("heritage-button heritage-hero-action")}
          </div>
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
              <figcaption>{property.title}</figcaption>
              <span className="heritage-seal">
                <Asterisk size={18} strokeWidth={1} />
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
          className="heritage-gallery heritage-section heritage-pad"
          id="gallery"
        >
          <div className="heritage-section-heading">
            <h2 className="presentation-section-heading">
              {presentationCopy.gallery.title}
              <br />
              <em>{presentationCopy.gallery.accent}</em>
            </h2>
            <p>
              <EditableText
                field="copy.galleryBody"
                value={
                  copy.galleryBody ||
                  "Descoperă fotografiile. Programează o vizionare pentru a vedea detaliile la fața locului."
                }
                onEdit={onEdit}
              />
            </p>
          </div>
          {photographs.length > 3 && (
            <div className="heritage-gallery-tools">
              <div role="group" aria-label="Selecție de fotografii">
                <button
                  type="button"
                  aria-pressed={!highlights}
                  onClick={() => setHighlights(false)}
                >
                  Toate fotografiile
                </button>
                <button
                  type="button"
                  aria-pressed={highlights}
                  onClick={() => setHighlights(true)}
                >
                  Prime impresii
                </button>
              </div>
            </div>
          )}
          <HeritagePhotoMosaic
            key={highlights ? "highlights" : "all"}
            photographs={visiblePhotographs}
            title={property.title}
            onOpen={setLightbox}
          />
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
            <HeritageDetailsGallery
              photographs={photographs}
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
                {profile.agency && <span>{profile.agency}</span>}
              </div>
            </div>
            {profile.bio && <p>{profile.bio}</p>}
            <div className="heritage-agent-links">
              {profile.phone && (
                <a href={`tel:${safePhone(profile.phone)}`}>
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
      <footer className="heritage-footer heritage-pad property-footer">
        <a href="#home" className="footer-identity">
          <FooterIdentityLogo />
          <span className="footer-agent-details">
            <span>{profile.agency || profile.name}</span>
            <span className="footer-mobile-address">{property.location}</span>
          </span>
          <Asterisk size={18} strokeWidth={1} />
        </a>
        <FooterBrand />
      </footer>
      <PropertyMobileContact
        phone={profile.phone}
        location={property.location}
        profileRole={profile.profile_role}
        startSection="gallery"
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
