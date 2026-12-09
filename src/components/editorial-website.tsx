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
import { FooterBrand, FooterIdentityLogo } from "./footer-brand";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  Expand,
  Film,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Phone,
  Send,
  UserRound,
  X,
} from "lucide-react";
import { propertyStory } from "@/lib/property-story";
import { formatPrice, safePhone } from "@/lib/model";
import type { PropertyWebsiteProps } from "./property-website";
import { EditableText } from "./website-editable-text";
import { ViewingDialog } from "./viewing-dialog";
import { PropertyPhotoDialog } from "./property-photo-dialog";
import { PropertyDetailsGallery } from "./property-details-gallery";

/** A completed, browser-playable film supplied by a future video integration. */
export type PropertyFilm = { src: string; poster?: string; captions?: string };

const SCROLL_GALLERY_CAPTIONS = [
  ["Imaginează-ți", "cum ar fi să locuiești aici."],
  ["Fă loc", "următorului tău capitol."],
  ["Vino acasă", "în spațiul tău."],
  ["Mai rămâi puțin.", "Privește mai atent."],
  ["O nouă adresă.", "Un nou început."],
  ["Imaginează-ți", "viața de zi cu zi aici."],
] as const;

function ScrollGallery({ images, title }: { images: string[]; title: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const sticky = useRef<HTMLDivElement>(null);
  const requested = useRef(0);
  const [active, setActive] = useState(0);
  const photographs = images
    .filter(Boolean)
    .slice(0, SCROLL_GALLERY_CAPTIONS.length);
  const steps = photographs.length - 1;
  const current = Math.min(active, steps);

  useEffect(() => {
    const root = stage.current;
    const viewport = sticky.current;
    if (steps < 1 || !root || !viewport) return;
    const position = getComputedStyle(viewport).position;
    if (position !== "sticky" && position !== "-webkit-sticky") return;
    const photos = viewport.querySelectorAll("img");
    let frame = 0;
    const visualViewport = window.visualViewport;
    const update = () => {
      frame = 0;
      const bounds = root.getBoundingClientRect();
      const distance = bounds.height - viewport.getBoundingClientRect().height;
      if (distance <= 0) return;
      const progress = -bounds.top / distance;
      const next = Math.max(0, Math.min(steps, Math.round(progress * steps)));
      requested.current = next;
      // Keep the current photograph visible if the next one is still loading.
      const photo = photos[next];
      if (photo?.complete && photo.naturalWidth > 0) setActive(next);
    };
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    visualViewport?.addEventListener("resize", schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      visualViewport?.removeEventListener("resize", schedule);
    };
  }, [images, steps]);

  if (!photographs.length) return null;
  return (
    <section
      className="estate-scroll-gallery"
      aria-label="Descoperă proprietatea în fotografii"
    >
      <div
        className="estate-scroll-stage"
        ref={stage}
        data-pinned={steps > 0 ? "true" : undefined}
        style={{ "--estate-scroll-steps": steps } as CSSProperties}
      >
        <div className="estate-scroll-sticky" ref={sticky}>
          <div
            className="estate-scenes"
            role="group"
            aria-label="Fotografiile proprietății"
          >
            {photographs.map((image, index) => {
              const caption = SCROLL_GALLERY_CAPTIONS[index];
              return (
                <div
                  key={`${image}-${index}`}
                  className={`estate-scene ${current === index ? "is-active" : ""}`}
                  aria-hidden={current !== index || undefined}
                >
                  <PropertyImage
                    src={image}
                    alt={`${title} — fotografia ${index + 1}`}
                    loading="lazy"
                    sizes="100vw"
                    onLoad={() => {
                      if (requested.current === index) setActive(index);
                    }}
                  />
                  <div className="estate-scene-copy">
                    <span className="estate-eyebrow">O altă perspectivă</span>
                    <h3>
                      {caption[0]}
                      <br />
                      <em>{caption[1]}</em>
                    </h3>
                    <p>
                      O locuință înseamnă mai mult decât prima impresie.
                      <br />
                      Imaginează-te aici.
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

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
}: PropertyWebsiteProps) {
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

  const [menuOpen, setMenuOpen] = useState(false);
  const navigation = useRef<HTMLElement>(null);
  const menuToggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const desktop = matchMedia("(min-width: 900px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    const closeOutside = (event: PointerEvent) => {
      if (!navigation.current?.contains(event.target as Node))
        setMenuOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, [menuOpen]);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    message: "",
    website: "",
  });
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const sending = useRef(false);
  const trackContact = usePropertyContactConversion();
  const isPreview = preview || sample;
  const showFilm = videoIncluded && (Boolean(film?.src) || isPreview);
  const copy = propertyStory(property);
  const priceLabel =
    property.transaction === "rent" ? "Chirie lunară" : "Preț de vânzare";
  const unit = property.area_unit === "sqm" ? "m²" : "sq ft";
  const extraDetail = propertyExtraDetail(property);
  const contactSubtitle =
    profile.profile_role === "owner"
      ? "Proprietar"
      : brand?.name || profile.agency;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || sent) return;
    if (isPreview) {
      setStatus(
        "Aceasta este o previzualizare. Nu a fost trimis niciun mesaj.",
      );
      return;
    }
    sending.current = true;
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, slug: property.slug }),
      });
      const data = await response.json();
      if (!response.ok || data?.success !== true)
        throw new Error(
          data?.error ||
            "Mesajul nu a putut fi trimis. Încearcă din nou sau contactează direct agentul.",
        );
      setSent(true);
      trackContact("inquiry");
      setStatus(
        "Mesajul a ajuns la agent. Te poate contacta folosind datele pe care le-ai oferit.",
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
      onClick={() => {
        setMenuOpen(false);
        setViewing(true);
      }}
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
              {profile.phone && (
                <a
                  href={`tel:${safePhone(profile.phone)}`}
                  onClick={() => trackContact("phone")}
                >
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
          <span>Telefon (opțional)</span>
          <Phone size={16} aria-hidden="true" />
          <input
            type="tel"
            name="phone"
            autoComplete="tel"
            maxLength={30}
            placeholder="Număr de telefon (opțional)"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </label>
        <label className="estate-inquiry-field">
          <span>Adresă de e-mail</span>
          <Mail size={16} aria-hidden="true" />
          <input
            required
            type="email"
            name="email"
            autoComplete="email"
            maxLength={254}
            placeholder="Adresa de e-mail"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </label>
        <label className="estate-inquiry-field">
          <span>Mesajul tău (opțional)</span>
          <MessageSquare size={16} aria-hidden="true" />
          <textarea
            name="message"
            minLength={10}
            maxLength={2000}
            rows={3}
            placeholder="Mesajul tău (opțional)"
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
          />
        </label>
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
          {sent ? <Check size={16} /> : <Send size={16} />}
          {busy ? "Se trimite…" : sent ? "Cerere primită" : "Trimite cererea"}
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
      {viewingButton(
        "Programează o vizionare",
        "estate-overview-viewing",
        CalendarDays,
      )}
    </>
  );

  return (
    <div className="property-website website-editorial estate-website">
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
        <section className="estate-hero" id="home">
          <div className="estate-hero-background">
            {property.images[0] ? (
              <PropertyImage
                src={property.images[0]}
                alt={`${property.title} — vedere principală`}
                fetchPriority="high"
                sizes="100vw"
              />
            ) : (
              <div className="estate-photo-empty">
                Fotografia de copertă va apărea aici.
              </div>
            )}
          </div>
          <header
            className="estate-nav"
            ref={navigation}
            onKeyDown={(event) => {
              if (event.key === "Escape" && menuOpen) {
                setMenuOpen(false);
                menuToggle.current?.focus();
              }
            }}
          >
            <a href="#home" className="estate-wordmark">
              {brand ? (
                <AgencyWordmark brand={brand} />
              ) : (
                profile.agency || profile.name
              )}
            </a>
            <nav
              id="estate-property-navigation"
              className={menuOpen ? "is-open" : undefined}
              aria-label="Navigarea proprietății"
            >
              <PropertySectionLinks
                property={property}
                sample={sample}
                onNavigate={() => setMenuOpen(false)}
              />
            </nav>
            <button
              ref={menuToggle}
              type="button"
              className="estate-menu-toggle"
              aria-label={menuOpen ? "Închide meniul" : "Deschide meniul"}
              aria-expanded={menuOpen}
              aria-controls="estate-property-navigation"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? <X size={21} /> : <Menu size={21} />}
            </button>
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
        <div className="estate-content estate-pad">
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
                    field="copy.storyBody"
                    value={copy.storyBody}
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
                  className="estate-details-gallery"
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
            <PropertyNeighbourhood property={property} sample={sample} />
            <PropertyMortgage property={property} fullWidthSchedule />
            <section className="estate-story" id="story">
              <div>
                <h2 className="presentation-section-heading">
                  {presentationCopy.introduction.title}
                  <br />
                  <em>{presentationCopy.introduction.accent}</em>
                </h2>
              </div>
              <div className="estate-story-copy">
                <h3>
                  <EditableText
                    field="copy.storyTitle"
                    value={copy.storyTitle}
                    onEdit={onEdit}
                  />{" "}
                  <span>
                    <EditableText
                      field="copy.storyAccent"
                      value={copy.storyAccent}
                      onEdit={onEdit}
                    />
                  </span>
                </h3>
                <p>
                  <EditableText
                    field="copy.introBody"
                    value={copy.introBody}
                    onEdit={onEdit}
                  />
                </p>
              </div>
            </section>
            <ScrollGallery images={property.images} title={property.title} />
            <section className="estate-gallery" id="gallery">
              <div className="estate-section-heading">
                <div>
                  <h2 className="presentation-section-heading">
                    {presentationCopy.gallery.title}
                    <br />
                    <em>{presentationCopy.gallery.accent}</em>
                  </h2>
                </div>
                <p>Descoperă fotografiile acestei locuințe.</p>
              </div>
              <div className="estate-gallery-grid">
                {property.images.map((image, index) => (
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
            <section className="estate-invitation">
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
                <p className="estate-invitation-price">
                  {formatPrice(property)}
                </p>
              </div>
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
      </main>
      <footer
        className="estate-footer estate-pad property-footer"
        data-white-label={brand ? true : undefined}
      >
        <div className="footer-identity">
          <FooterIdentityLogo brand={brand} />
          <div className="footer-agent-details">
            <a href="#home">{brand?.name || profile.agency || profile.name}</a>
          </div>
        </div>
        <FooterBrand />
      </footer>
      <PropertyMobileContact
        phone={profile.phone}
        location={property.location}
        profileRole={profile.profile_role}
        onOpenForm={() => setMobileContactOpen(true)}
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
