"use client";
import { presentationCopy, propertyInvitation } from "@/lib/presentation-copy";
import { propertyExtraDetail, propertyTypeLabel } from "@/lib/model";
import { PropertyMortgage } from "./property-mortgage";
import { PropertyNeighbourhood } from "./property-neighbourhood";
import { PropertySectionLinks } from "./property-section-links";
import { PropertyImage } from "./property-image";
import { AgentAvatar } from "./agent-avatar";
import { AgencyWordmark } from "./agency-wordmark";
import { usePropertyContactConversion } from "./property-contact-conversions";
import { PropertyMobileContact } from "./property-mobile-contact";
import { PropertyWhatsAppLink } from "./property-whatsapp-link";
import { FooterBrand } from "./footer-brand";
import { PropertyAgencyLogo } from "./property-agency-logo";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Expand,
  Film,
  Mail,
  MapPin,
  Phone,
  UserRound,
  X,
} from "lucide-react";
import { propertyIntroductionField, propertyStory } from "@/lib/property-story";
import { formatPrice, propertyColorScheme, safePhone } from "@/lib/model";
import type { PropertyWebsiteProps } from "./property-website";
import { EditableText } from "./website-editable-text";
import { ViewingDialog } from "./viewing-dialog";
import { PropertyPhotoDialog } from "./property-photo-dialog";
import { PropertyDetailsGallery } from "./property-details-gallery";
import { EditorialHeroPhotos } from "./editorial-hero-photos";
import { localDateKey, viewingDateLabel } from "@/lib/viewing-date";
import { agencyLogoUrl } from "@/lib/white-label";

/** A completed, browser-playable film supplied by a future video integration. */
export type PropertyFilm = { src: string; poster?: string; captions?: string };

type PresentationHeroControls = {
  openPhoto: (index: number) => void;
  openViewing: () => void;
};

export function EditorialWebsite({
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
  bodyOnly = false,
  renderHero,
}: PropertyWebsiteProps & {
  bodyOnly?: boolean;
  renderHero?: (controls: PresentationHeroControls) => React.ReactNode;
}) {
  const [viewing, setViewing] = useState(false);
  const [mobileContactOpen, setMobileContactOpen] = useState(false);
  const mobileContactDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!mobileContactOpen) return;
    const dialog = mobileContactDialog.current;
    const trigger = document.activeElement as HTMLElement | null;
    const desktop = matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileContactOpen(false);
    };

    dialog?.showModal();
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      dialog?.close();
      desktop.removeEventListener("change", closeOnDesktop);
      trigger?.focus({ preventScroll: true });
    };
  }, [mobileContactOpen]);

  const [lightbox, setLightbox] = useState<number | null>(null);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    website: "",
  });
  const [calendarToday] = useState(() => new Date());
  const [calendarMonth, setCalendarMonth] = useState(
    () => new Date(calendarToday.getFullYear(), calendarToday.getMonth(), 1),
  );
  const [preferredDate, setPreferredDate] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const sending = useRef(false);
  const calendarMaxDate = new Date(
    calendarToday.getFullYear(),
    calendarToday.getMonth(),
    calendarToday.getDate() + 365,
  );
  const calendarTodayKey = localDateKey(calendarToday);
  const calendarMaxKey = localDateKey(calendarMaxDate);
  const calendarFirstWeekday = (calendarMonth.getDay() + 6) % 7;
  const calendarDays = new Date(
    calendarMonth.getFullYear(),
    calendarMonth.getMonth() + 1,
    0,
  ).getDate();
  const calendarPreviousDisabled =
    calendarMonth.getFullYear() === calendarToday.getFullYear() &&
    calendarMonth.getMonth() === calendarToday.getMonth();
  const calendarNextDisabled =
    calendarMonth.getFullYear() === calendarMaxDate.getFullYear() &&
    calendarMonth.getMonth() === calendarMaxDate.getMonth();
  const trackContact = usePropertyContactConversion();
  const isPreview = preview || sample;
  const showFilm = videoIncluded && (Boolean(film?.src) || isPreview);
  const copy = propertyStory(property);
  const colorScheme = propertyColorScheme(property);
  const isPanorama = property.template === "panorama";
  const showEditorialHero = !bodyOnly && !renderHero;
  const footerAgencyLogo = brand && agencyLogoUrl(brand.logo_path);
  const descriptionField = isPanorama
    ? propertyIntroductionField(property)
    : "storyBody";
  const priceLabel =
    property.transaction === "rent" ? "Chirie lunară" : "Preț de vânzare";
  const unit = property.area_unit === "sqm" ? "m²" : "sq ft";
  const extraDetail = propertyExtraDetail(property);
  const contactSubtitle =
    profile.profile_role === "owner"
      ? "Proprietar"
      : brand?.name || profile.agency;
  const phone = safePhone(profile.phone || "");
  const phoneHref = /\d/.test(phone) ? `tel:${phone}` : undefined;
  const heroPhotos = useMemo(
    () =>
      [
        ...new Set(
          sample
            ? [
                property.images[0],
                "/images/template-property/08-exterior.webp",
                "/images/template-property/34-living.webp",
                "/images/template-property/14-bedroom.webp",
              ]
            : property.images,
        ),
      ].filter(Boolean),
    [property.images, sample],
  );

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || sent) return;
    if (isPreview) {
      setStatus(
        "Aceasta este o previzualizare. Nu a fost trimisă nicio cerere.",
      );
      return;
    }
    if (!preferredDate) {
      setStatus("Alege data preferată pentru vizionare din calendar.");
      return;
    }
    sending.current = true;
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          slug: property.slug,
          preferredDate,
        }),
      });
      const data = await response.json();
      if (!response.ok || data?.success !== true)
        throw new Error(
          data?.error ||
            "Mesajul nu a putut fi trimis. Încearcă din nou sau contactează direct agentul.",
        );
      setSent(true);
      trackContact("viewing");
      setStatus(
        `Cererea pentru ${viewingDateLabel(preferredDate)} a ajuns la agent. Vei fi contactat pentru confirmare.`,
      );
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "Mesajul nu a putut fi trimis.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const viewingButton = (
    label: string,
    className = "estate-button",
    Icon = ArrowUpRight,
  ) => (
    <button
      type="button"
      className={className}
      aria-label={label}
      onClick={() => setViewing(true)}
      aria-haspopup="dialog"
    >
      {className === "estate-nav-cta" ? (
        <>
          <span className="estate-nav-label">{label}</span>
          <span className="estate-nav-short-label" aria-hidden="true">
            Vizionare
          </span>
        </>
      ) : (
        label
      )}
      <Icon size={17} />
    </button>
  );

  const contactContent = (
    <>
      <div className="estate-agent">
        <div className="estate-agent-person">
          <span className="estate-agent-monogram">
            <AgentAvatar profile={profile} />
          </span>
          <div className="estate-agent-identity">
            <h3 id="estate-agent-name">
              {profile.name || "Persoana de contact"}
            </h3>
            {contactSubtitle && <span>{contactSubtitle}</span>}
            <div className="estate-agent-links">
              {phoneHref && (
                <a href={phoneHref} onClick={() => trackContact("phone")}>
                  <Phone size={15} aria-hidden="true" />
                  {profile.phone}
                </a>
              )}
              {profile.email && (
                <a href={`mailto:${profile.email}`}>
                  <Mail size={15} aria-hidden="true" />
                  {profile.email}
                </a>
              )}
            </div>
          </div>
        </div>
      </div>

      <form className="estate-inquiry" onSubmit={submit}>
        <h3>Programează vizionarea</h3>
        <label className="estate-inquiry-field">
          <span>Numele tău</span>
          <UserRound size={16} aria-hidden="true" />
          <input
            required
            name="name"
            autoComplete="name"
            minLength={2}
            maxLength={100}
            placeholder="Numele tău"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <label className="estate-inquiry-field">
          <span>Telefon</span>
          <Phone size={16} aria-hidden="true" />
          <input
            required
            type="tel"
            name="phone"
            autoComplete="tel"
            maxLength={30}
            placeholder="Număr de telefon"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </label>
        <fieldset
          className="viewing-calendar estate-inline-calendar"
          disabled={busy || sent}
        >
          <legend className="sr-only">Data preferată pentru vizionare</legend>
          <div className="viewing-month">
            <button
              type="button"
              disabled={calendarPreviousDisabled}
              aria-label="Luna anterioară"
              onClick={() =>
                setCalendarMonth(
                  new Date(
                    calendarMonth.getFullYear(),
                    calendarMonth.getMonth() - 1,
                    1,
                  ),
                )
              }
            >
              <ChevronLeft size={17} />
            </button>
            <span aria-live="polite">
              {calendarMonth.toLocaleDateString("ro-RO", {
                month: "long",
                year: "numeric",
              })}
            </span>
            <button
              type="button"
              disabled={calendarNextDisabled}
              aria-label="Luna următoare"
              onClick={() =>
                setCalendarMonth(
                  new Date(
                    calendarMonth.getFullYear(),
                    calendarMonth.getMonth() + 1,
                    1,
                  ),
                )
              }
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="viewing-weekdays" aria-hidden="true">
            {["Lu", "Ma", "Mi", "Jo", "Vi", "Sâ", "Du"].map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="viewing-days">
            {Array.from({ length: calendarFirstWeekday }, (_, i) => (
              <span key={`empty-${i}`} />
            ))}
            {Array.from({ length: calendarDays }, (_, i) => {
              const key = localDateKey(
                new Date(
                  calendarMonth.getFullYear(),
                  calendarMonth.getMonth(),
                  i + 1,
                ),
              );
              return (
                <button
                  key={key}
                  type="button"
                  data-date={key}
                  disabled={key < calendarTodayKey || key > calendarMaxKey}
                  aria-label={viewingDateLabel(key)}
                  aria-pressed={preferredDate === key}
                  aria-current={key === calendarTodayKey ? "date" : undefined}
                  onClick={() => {
                    setPreferredDate(key);
                    setStatus("");
                  }}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <p className="viewing-selected" aria-live="polite">
            {preferredDate
              ? viewingDateLabel(preferredDate)
              : "Alege data vizionării"}
          </p>
        </fieldset>
        <div className="honeypot" aria-hidden="true">
          <label>
            Lasă acest câmp gol
            <input
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={(e) => setForm({ ...form, website: e.target.value })}
            />
          </label>
        </div>
        <button
          type="submit"
          className="estate-button estate-inquiry-submit"
          disabled={busy || sent}
        >
          {sent ? <Check size={16} /> : <CalendarDays size={16} />}
          {busy
            ? "Se trimite…"
            : sent
              ? "Cerere primită"
              : "Programează o vizionare"}
        </button>
        <small>
          Prin trimitere, ești de acord să fii contactat de{" "}
          {profile.name || "persoana de contact"} în legătură cu această
          proprietate.
        </small>
        {isPreview && (
          <small>Doar previzualizare. Acest formular nu trimite mesaje.</small>
        )}
        {status && (
          <p className="estate-form-status" role="status">
            {status}
          </p>
        )}
      </form>
      <PropertyWhatsAppLink
        phone={profile.phone}
        location={property.location}
        variant="button"
        className="estate-overview-whatsapp"
      />
    </>
  );

  return (
    <div
      className={`property-website estate-website ${isPanorama ? "website-panorama" : "website-editorial"}`}
      data-property-color={colorScheme === "dark" ? "dark" : undefined}
    >
      {showEditorialHero && isPreview && (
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
              ? "The Editorial · Previzualizare design · Proprietate demonstrativă"
              : "Previzualizarea site-ului salvat · Nu este un link public"}
          </span>
          {sample ? (
            <Link href="/panou/proprietati/noua?template=editorial">
              Folosește acest design <ArrowUpRight size={14} />
            </Link>
          ) : (
            <span>Pentru următorul tău capitol</span>
          )}
        </div>
      )}
      <main>
        {renderHero?.({
          openPhoto: setLightbox,
          openViewing: () => setViewing(true),
        })}
        {showEditorialHero && (
          <section className="estate-hero" id="home">
            <EditorialHeroPhotos
              key={property.id}
              photos={heroPhotos}
              title={property.title}
              shuffle={!sample}
            />
            <header className="estate-nav">
              <a href="#home" className="estate-wordmark">
                {brand ? (
                  <AgencyWordmark brand={brand} adaptToBackground />
                ) : (
                  profile.agency || profile.name
                )}
              </a>
              <nav aria-label="Navigarea proprietății">
                <PropertySectionLinks property={property} sample={sample} />
              </nav>
              {phoneHref && (
                <a
                  className="estate-nav-call"
                  href={phoneHref}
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
              {viewingButton("Programează o vizionare", "estate-nav-cta")}
            </header>
            <div className="estate-hero-content">
              <h1>
                <EditableText
                  field="title"
                  value={property.title || "Un loc căruia să-i spui acasă."}
                  onEdit={onEdit}
                />
              </h1>
              <p className="estate-location property-hero-address">
                <MapPin size={16} aria-hidden="true" />
                <span>
                  <EditableText
                    field="location"
                    value={property.location || "Adresa proprietății tale"}
                    onEdit={onEdit}
                  />
                </span>
              </p>
            </div>
            <div className="estate-hero-actions">
              {viewingButton("Programează o vizionare")}
            </div>
            <div className="estate-hero-bottom">
              <dl className="estate-facts">
                <div className="estate-hero-price">
                  <dd>{formatPrice(property)}</dd>
                  <dt>
                    {sample ? (
                      <>
                        <span className="estate-price-example">
                          Date exemplificative
                        </span>
                        <span className="estate-price-transaction">
                          {priceLabel}
                        </span>
                      </>
                    ) : (
                      priceLabel
                    )}
                  </dt>
                </div>
                <div>
                  <dd>{property.bedrooms}</dd>
                  <dt>{property.bedrooms === 1 ? "dormitor" : "dormitoare"}</dt>
                </div>
                <div>
                  <dd>{property.bathrooms}</dd>
                  <dt>{property.bathrooms === 1 ? "baie" : "băi"}</dt>
                </div>
                <div className="estate-hero-area">
                  <dd>
                    {property.area.toLocaleString("ro-RO")} {unit}
                  </dd>
                  <dt>Suprafață locuibilă</dt>
                </div>
              </dl>
              {property.images.length > 0 && (
                <button
                  type="button"
                  className="estate-photo-count"
                  aria-haspopup="dialog"
                  onClick={() => setLightbox(0)}
                >
                  Vezi fotografiile
                </button>
              )}
            </div>
          </section>
        )}
        <div
          className={
            bodyOnly
              ? "estate-content estate-pad estate-minimal-content"
              : "estate-content estate-pad"
          }
        >
          <div className="estate-main-content">
            <section
              className="estate-details estate-overview-content"
              id="details"
              aria-labelledby="estate-details-title"
            >
              <div className="estate-details-copy">
                <h2 id="estate-details-title">Descrierea proprietății</h2>
                <p>
                  <EditableText
                    field={`copy.${descriptionField}`}
                    value={copy[descriptionField]}
                    onEdit={onEdit}
                  />
                </p>
              </div>

              <div className="estate-overview-gallery">
                <div className="estate-overview-gallery-heading">
                  <h3>Galerie foto</h3>
                  {property.images.some(Boolean) && (
                    <a href="#gallery">
                      Vezi toate fotografiile
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </a>
                  )}
                </div>
                <PropertyDetailsGallery
                  className={
                    isPanorama
                      ? "atelier-details-gallery"
                      : "estate-details-gallery"
                  }
                  id={isPanorama ? "details-gallery" : undefined}
                  imageSizes={
                    isPanorama
                      ? "(max-width: 1000px) 88vw, (max-width: 1700px) 62vw, 1050px"
                      : undefined
                  }
                  showCounterIcon
                  images={property.images}
                  title={property.title}
                  onOpen={setLightbox}
                />
              </div>

              <div>
                <h3 id="estate-specifications-title">Detaliile proprietății</h3>
                <dl
                  className="estate-specifications"
                  aria-labelledby="estate-specifications-title"
                >
                  <div>
                    <dt>Tipul proprietății</dt>
                    <dd>{propertyTypeLabel(property.type)}</dd>
                  </div>
                  <div>
                    <dt>
                      {property.type === "Land"
                        ? "Suprafață teren"
                        : "Suprafață utilă"}
                    </dt>
                    <dd>
                      {property.area.toLocaleString("ro-RO")} {unit}
                    </dd>
                  </div>
                  {extraDetail && (
                    <div>
                      <dt>{extraDetail.label}</dt>
                      <dd>{extraDetail.value}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Dormitoare</dt>
                    <dd>{property.bedrooms}</dd>
                  </div>
                  <div>
                    <dt>Băi</dt>
                    <dd>{property.bathrooms}</dd>
                  </div>
                  {property.construction_year != null && (
                    <div>
                      <dt>Anul de construcție</dt>
                      <dd>{property.construction_year}</dd>
                    </div>
                  )}
                </dl>
              </div>
              {property.amenities.length > 0 && (
                <div>
                  <h3 id="estate-amenities-title">Facilități și dotări</h3>
                  <ul
                    className="estate-amenities"
                    aria-labelledby="estate-amenities-title"
                  >
                    {property.amenities.map((amenity, index) => (
                      <li key={`${amenity}-${index}`}>{amenity}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
            {showFilm && (
              <section
                className="estate-film"
                id="film"
                aria-labelledby="film-title"
              >
                <div className="estate-section-heading">
                  <div>
                    <h2 id="film-title">
                      Videoclip <em>de prezentare</em>
                    </h2>
                  </div>
                  <p>
                    Un alt fel de a descoperi locuința.
                    <br />
                    Mai aproape de o vizită.
                  </p>
                </div>
                {film?.src && videoPanel}
                {film?.src ? (
                  <video
                    controlsList="nodownload"
                    onContextMenu={(event) => event.preventDefault()}
                    className="estate-film-player"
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
                ) : videoPanel ? (
                  videoPanel
                ) : (
                  <div className="estate-film-preview">
                    {property.images[1] || property.images[0] ? (
                      <PropertyImage
                        src={property.images[1] || property.images[0]}
                        alt=""
                        loading="lazy"
                      />
                    ) : null}
                    <div>
                      <Film size={30} strokeWidth={1} />
                      <span>PROPRIETATEA TA PRINDE VIAȚĂ</span>
                      <h3>
                        O poveste care merită <em>văzută.</em>
                      </h3>
                      <p>Filmul proprietății va apărea aici când este gata.</p>
                      <small>
                        Previzualizarea secțiunii video · Nu a fost generat încă
                        niciun film
                      </small>
                    </div>
                    <span className="estate-film-mark">
                      FILMUL PROPRIETĂȚII
                    </span>
                  </div>
                )}
              </section>
            )}
            <PropertyNeighbourhood
              property={property}
              sample={sample}
              colorScheme={colorScheme}
            />
            <PropertyMortgage
              property={property}
              fullWidthSchedule
              eyebrow="SIMULATOR DE CREDIT IPOTECAR"
            />
            <section
              className={
                bodyOnly
                  ? "estate-gallery estate-minimal-gallery"
                  : "estate-gallery"
              }
              id="gallery"
            >
              <div className="estate-section-heading">
                <h2 className="presentation-section-heading">
                  {presentationCopy.gallery.accent}
                </h2>
              </div>
              <div className="estate-gallery-grid">
                {bodyOnly
                  ? Array.from(
                      { length: Math.ceil(property.images.length / 5) },
                      (_, groupIndex) => {
                        const start = groupIndex * 5;
                        const images = property.images.slice(start, start + 5);
                        return (
                          <div
                            key={`minimal-mosaic-${groupIndex}`}
                            className={`estate-minimal-mosaic is-count-${images.length}${groupIndex % 2 ? " is-reversed" : ""}`}
                          >
                            {images.map((image, imageIndex) => {
                              const index = start + imageIndex;
                              return (
                                <button
                                  key={`${image}-${index}`}
                                  type="button"
                                  aria-label={`Mărește fotografia proprietății ${index + 1}`}
                                  onClick={() => setLightbox(index)}
                                >
                                  <PropertyImage
                                    src={image}
                                    alt={`${property.title} — fotografia ${index + 1}`}
                                    loading="lazy"
                                  />
                                  <span>
                                    <Expand size={17} />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      },
                    )
                  : property.images.map((image, index) => (
                      <button
                        key={`${image}-${index}`}
                        type="button"
                        aria-label={`Mărește fotografia proprietății ${index + 1}`}
                        onClick={() => setLightbox(index)}
                      >
                        <PropertyImage
                          src={image}
                          alt={`${property.title} — fotografia ${index + 1}`}
                          loading="lazy"
                        />
                        <span>
                          <Expand size={17} />
                        </span>
                      </button>
                    ))}
              </div>
              {!property.images.length && (
                <p className="estate-gallery-empty">
                  Fotografiile proprietății vor apărea aici.
                </p>
              )}
            </section>
          </div>
          <aside className="estate-contact" id="contact" aria-label="Contact">
            {mobileContactOpen ? (
              <dialog
                ref={mobileContactDialog}
                className="estate-contact-panel estate-mobile-contact-dialog"
                aria-label="Programează vizionarea"
                onCancel={(event) => {
                  event.preventDefault();
                  setMobileContactOpen(false);
                }}
              >
                <button
                  className="estate-mobile-contact-close"
                  type="button"
                  aria-label="Închide formularul de vizionare"
                  onClick={() => setMobileContactOpen(false)}
                >
                  <X size={20} aria-hidden="true" />
                </button>
                {contactContent}
              </dialog>
            ) : (
              <div className="estate-contact-panel">{contactContent}</div>
            )}
          </aside>
        </div>
        <section className="estate-invitation estate-pad">
          {property.images[0] && (
            <PropertyImage
              className="estate-invitation-image"
              src={property.images[0]}
              alt=""
              loading="lazy"
            />
          )}
          <div className="estate-invitation-content">
            <span className="estate-eyebrow">
              {presentationCopy.invitation.eyebrow}
            </span>
            <h2 className="presentation-invitation-heading">
              {presentationCopy.invitation.title}
              <br />
              <em>{presentationCopy.invitation.accent}</em>
            </h2>
            <p className="estate-invitation-copy">
              {propertyInvitation(property.location)}
            </p>
            {viewingButton("Programează o vizionare privată")}
            <span className="estate-invitation-note">
              <CalendarDays size={15} />
              {presentationCopy.invitation.note}
            </span>
            <p className="estate-invitation-price">{formatPrice(property)}</p>
          </div>
        </section>
      </main>
      <footer
        className="estate-footer estate-pad property-footer"
        data-white-label={brand ? true : undefined}
      >
        <div className="footer-identity">
          {brand && footerAgencyLogo ? (
            <a
              href="#home"
              className="footer-agency-link"
              aria-label={brand.name}
            >
              <PropertyAgencyLogo
                key={footerAgencyLogo}
                src={footerAgencyLogo}
                alt=""
                width={24}
                height={24}
                className="agency-footer-logo"
              />
            </a>
          ) : (
            <div className="footer-agent-details">
              <a href="#home">
                {brand?.name || profile.agency || profile.name}
              </a>
              {isPanorama && (
                <span className="footer-mobile-address">
                  {property.location}
                </span>
              )}
            </div>
          )}
        </div>
        <FooterBrand />
      </footer>
      <PropertyMobileContact
        phone={profile.phone}
        location={property.location}
        profileRole={profile.profile_role}
        startSection={isPanorama ? "details-gallery" : "details"}
        onOpenForm={() => setMobileContactOpen(true)}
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
