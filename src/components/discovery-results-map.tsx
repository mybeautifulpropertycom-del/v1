"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Bath,
  BedDouble,
  ChevronLeft,
  ChevronRight,
  House,
  List,
  MapPin,
  Ruler,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PropertyImage } from "./property-image";
import { loadGoogleMaps, withMapsTimeout } from "@/lib/google-maps";
import { mapsEnabled } from "@/lib/property-location";

type MapListing = {
  placeId: string;
  slug: string;
  href: string;
  title: string;
  price: string;
  location: string;
  image: string | null;
  bedrooms?: number;
  bathrooms?: number;
  area: number;
};

type MapPoint = {
  position: google.maps.LatLngLiteral;
  listings: MapListing[];
};

type MapMarker = {
  overlay: google.maps.OverlayView;
  button: HTMLButtonElement;
  listing: MapListing;
};

const resultMapStyle: google.maps.MapTypeStyle[] = [
  { elementType: "geometry", stylers: [{ color: "#efe7d9" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#4e5c55" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#f8f2e8" }] },
  { featureType: "landscape.natural", stylers: [{ color: "#eee5d7" }] },
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#dbe8c0" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#fffdf7" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry",
    stylers: [{ color: "#ead9b7" }],
  },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#bbdce5" }],
  },
];

async function locateListings(
  Place: typeof google.maps.places.Place,
  listings: MapListing[],
  current: () => boolean,
) {
  const addresses = new Map<string, MapListing[]>();
  for (const listing of listings) {
    const group = addresses.get(listing.placeId);
    if (group) group.push(listing);
    else addresses.set(listing.placeId, [listing]);
  }

  const entries = [...addresses];
  const points = new Map<string, MapPoint>();
  for (let offset = 0; offset < entries.length && current(); offset += 4) {
    await Promise.all(
      entries.slice(offset, offset + 4).map(async ([id, group]) => {
        try {
          const place = new Place({ id, requestedLanguage: "ro" });
          await withMapsTimeout(place.fetchFields({ fields: ["location"] }));
          const position = place.location?.toJSON();
          if (
            !current() ||
            !position ||
            !Number.isFinite(position.lat) ||
            !Number.isFinite(position.lng)
          )
            return;

          const key = `${position.lat.toFixed(6)}:${position.lng.toFixed(6)}`;
          const existing = points.get(key);
          if (existing) existing.listings.push(...group);
          else points.set(key, { position, listings: group });
        } catch {
          // A missing place must not hide listings at the other addresses.
        }
      }),
    );
  }
  return [...points.values()];
}

function addMarkers(
  OverlayView: typeof google.maps.OverlayView,
  map: google.maps.Map,
  canvas: HTMLElement,
  position: google.maps.LatLng,
  listings: MapListing[],
  onSelect: (listing: MapListing, button: HTMLButtonElement) => void,
): MapMarker[] {
  const group = document.createElement("div");
  group.className = "discovery-map-markers";
  const overlay = new OverlayView();
  const markers = listings.map((listing) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "discovery-map-marker";
    button.textContent = listing.price;
    button.setAttribute("aria-label", `${listing.title}, ${listing.price}`);
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => onSelect(listing, button));
    OverlayView.preventMapHitsAndGesturesFrom(button);
    group.append(button);
    return { overlay, button, listing };
  });

  overlay.onAdd = () => {
    overlay.getPanes()?.overlayMouseTarget.append(group);
  };
  overlay.draw = () => {
    const pixel = overlay.getProjection().fromLatLngToDivPixel(position);
    if (!pixel) return;
    // Keep individual prices legible even when listings share a saved place.
    const width = Math.max(...markers.map(({ button }) => button.offsetWidth));
    const columns = Math.min(
      listings.length,
      3,
      Math.max(1, Math.floor((canvas.clientWidth - 32) / (width + 8))),
    );
    group.style.gridTemplateColumns = `repeat(${columns}, max-content)`;
    group.style.left = `${pixel.x}px`;
    group.style.top = `${pixel.y}px`;
  };
  overlay.onRemove = () => group.remove();
  overlay.setMap(map);
  return markers;
}

function observeVisibleListings(list: HTMLElement, markers: MapMarker[]) {
  const visibleLinks = new Set<string>();
  const threshold = 0.25;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const href = entry.target.getAttribute("data-listing-href");
        if (!href) continue;
        if (entry.intersectionRatio >= threshold) visibleLinks.add(href);
        else visibleLinks.delete(href);
      }
      for (const { button, listing } of markers) {
        button.toggleAttribute(
          "data-visible-listing",
          visibleLinks.has(listing.href),
        );
      }
    },
    { root: list, threshold },
  );
  for (const card of list.querySelectorAll("[data-listing-href]")) {
    observer.observe(card);
  }
  return observer;
}

type Status = "waiting" | "loading" | "ready" | "error";

function MapPropertyCard({
  listing,
  galleries,
}: {
  listing: MapListing;
  galleries: Map<string, string[]>;
}) {
  const [images, setImages] = useState(
    galleries.get(listing.slug) ?? (listing.image ? [listing.image] : []),
  );
  const [photo, setPhoto] = useState(0);
  const [loading, setLoading] = useState(!galleries.has(listing.slug));
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const touch = useRef<number | null>(null);
  useEffect(() => {
    if (galleries.has(listing.slug)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(false);
      void fetch(
        `/api/public-listings/${encodeURIComponent(listing.slug)}/gallery`,
        {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(10000),
          ]),
        },
      )
        .then(async (response) => {
          if (!response.ok) throw new Error("Gallery unavailable");
          const data = await response.json();
          if (!Array.isArray(data.images)) throw new Error("Invalid gallery");
          const photos: string[] = data.images.filter(
            (url: unknown) => typeof url === "string" && url.length > 0,
          );
          if (controller.signal.aborted) return;
          galleries.set(listing.slug, photos);
          if (photos.length) setImages(photos);
          setPhoto(0);
        })
        .catch(() => {
          if (!controller.signal.aborted) setError(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [galleries, listing.slug, retry]);
  function move(direction: number) {
    if (images.length > 1)
      setPhoto((value) => (value + direction + images.length) % images.length);
  }
  return (
    <article className="discovery-map-property">
      <div
        className="discovery-map-gallery"
        role="group"
        aria-label={`Fotografiile proprietății ${listing.title}`}
        aria-roledescription="carusel"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            event.stopPropagation();
            move(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}
        onTouchStart={(event) => {
          touch.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          const end = event.changedTouches[0]?.clientX;
          if (
            touch.current !== null &&
            end !== undefined &&
            Math.abs(end - touch.current) > 40
          )
            move(end < touch.current ? 1 : -1);
          touch.current = null;
        }}
      >
        {images[photo] ? (
          <PropertyImage
            src={images[photo]}
            alt={`${listing.title} — fotografia ${photo + 1}`}
            sizes="(max-width: 830px) 90vw, 380px"
            loading="eager"
          />
        ) : (
          <House size={38} aria-hidden="true" />
        )}
        {images.length > 1 && (
          <>
            <button
              type="button"
              className="discovery-gallery-previous"
              aria-label="Fotografia anterioară"
              onClick={() => move(-1)}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="discovery-gallery-next"
              aria-label="Fotografia următoare"
              onClick={() => move(1)}
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </>
        )}
        <span
          className="discovery-gallery-count"
          aria-live="polite"
          aria-atomic="true"
        >
          {loading
            ? "Încărcăm galeria…"
            : images.length
              ? `${photo + 1} / ${images.length}`
              : "Fără fotografii"}
        </span>
      </div>
      <div className="discovery-map-property-body">
        <p className="discovery-map-property-price">{listing.price}</p>
        <h2>{listing.title}</h2>
        {listing.location && (
          <p className="discovery-map-property-location">
            <MapPin size={13} aria-hidden="true" />
            {listing.location}
          </p>
        )}
        <ul
          className="discovery-map-property-facts"
          aria-label="Caracteristicile proprietății"
        >
          {listing.bedrooms != null && (
            <li>
              <BedDouble size={16} aria-hidden="true" />
              {listing.bedrooms}{" "}
              {listing.bedrooms === 1 ? "dormitor" : "dormitoare"}
            </li>
          )}
          {listing.bathrooms != null && listing.bathrooms > 0 && (
            <li>
              <Bath size={16} aria-hidden="true" />
              {listing.bathrooms.toLocaleString("ro-RO")}{" "}
              {listing.bathrooms === 1 ? "baie" : "băi"}
            </li>
          )}
          {listing.area > 0 && (
            <li>
              <Ruler size={16} aria-hidden="true" />
              {listing.area.toLocaleString("ro-RO", {
                maximumFractionDigits: 2,
              })}{" "}
              m²
            </li>
          )}
        </ul>
        {error && (
          <p className="discovery-gallery-error" role="status">
            Galeria nu este disponibilă momentan.{" "}
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
            >
              Reîncearcă
            </button>
          </p>
        )}
        <Link
          className="discovery-map-property-link"
          href={listing.href}
          target="_blank"
          rel="noopener"
          prefetch={false}
        >
          Descoperă proprietatea <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

function MapSelection({
  listing,
  galleries,
  onClose,
}: {
  listing: MapListing;
  galleries: Map<string, string[]>;
  onClose: (restoreFocus?: boolean) => void;
}) {
  const selection = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    function dismissOutside(event: MouseEvent) {
      const card = selection.current;
      const target = event.target;
      if (!card || !(target instanceof Node) || card.contains(target)) return;
      // Another price selects that listing directly, without dismissing it first.
      if (
        target instanceof Element &&
        target.closest(".discovery-map-marker") &&
        card.closest(".discovery-results-map")?.contains(target)
      )
        return;
      onClose(false);
    }
    // Capture also receives taps consumed by Google's map event handlers.
    document.addEventListener("click", dismissOutside, true);
    return () => document.removeEventListener("click", dismissOutside, true);
  }, [onClose]);
  return (
    <section
      ref={selection}
      className="discovery-map-selection"
      aria-label="Proprietăți la această adresă"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <button
        ref={closeButton}
        type="button"
        className="discovery-map-close"
        onClick={() => onClose()}
        aria-label="Închide detaliile de pe hartă"
      >
        <X size={18} aria-hidden="true" />
      </button>
      <MapPropertyCard
        key={listing.href}
        listing={listing}
        galleries={galleries}
      />
    </section>
  );
}

export function DiscoveryResultsMap({
  listings,
  resultCount,
}: {
  listings: MapListing[];
  resultCount: number;
}) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const galleries = useRef(new Map<string, string[]>());
  const markerButtons = useRef<MapMarker[]>([]);
  const selectedTrigger = useRef<HTMLButtonElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState<Status>("waiting");
  const [attempt, setAttempt] = useState(0);
  const [count, setCount] = useState(0);
  const [selected, setSelected] = useState<MapListing | null>(null);
  const enabled = mapsEnabled() && listings.length > 0;

  useEffect(() => {
    for (const marker of markerButtons.current)
      marker.button.setAttribute(
        "aria-pressed",
        String(marker.listing.href === selected?.href),
      );
  }, [selected]);

  useEffect(() => {
    if (!enabled || !section.current) return;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setVisible(true);
        }
      },
      { rootMargin: "140px" },
    );
    observer.observe(section.current);
    return () => observer.disconnect();
  }, [enabled]);

  useEffect(() => {
    if (!visible || !enabled || !canvas.current) return;
    const node = canvas.current;
    let current = true;
    let failed = false;
    const markers: MapMarker[] = [];
    let mapClickListener: google.maps.MapsEventListener | undefined;
    let listingObserver: IntersectionObserver | undefined;
    const active = () => current && !failed;
    const unavailable = () => {
      failed = true;
      if (current) {
        setStatus("error");
        setSelected(null);
      }
    };
    const timer = window.setTimeout(async () => {
      setStatus("loading");
      setSelected(null);
      try {
        const maps = await loadGoogleMaps();
        const [mapsLibrary, places, core] = await withMapsTimeout(
          Promise.all([
            maps.importLibrary("maps") as Promise<google.maps.MapsLibrary>,
            maps.importLibrary("places") as Promise<google.maps.PlacesLibrary>,
            maps.importLibrary("core") as Promise<google.maps.CoreLibrary>,
          ]),
        );
        if (!active()) return;
        const points = await locateListings(places.Place, listings, active);
        if (!active()) return;
        if (!points.length) {
          unavailable();
          return;
        }
        const map = new mapsLibrary.Map(node, {
          center: points[0].position,
          zoom: 14,
          renderingType: mapsLibrary.RenderingType.RASTER,
          styles: resultMapStyle,
          clickableIcons: false,
          gestureHandling: "cooperative",
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          zoomControl: true,
        });
        mapClickListener = map.addListener("click", () => {
          if (active()) setSelected(null);
        });
        const bounds = new core.LatLngBounds();
        for (const point of points) {
          const position = new core.LatLng(point.position);
          bounds.extend(position);
          markers.push(
            ...addMarkers(
              mapsLibrary.OverlayView,
              map,
              node,
              position,
              point.listings,
              (listing, button) => {
                if (active()) {
                  selectedTrigger.current = button;
                  setSelected(listing);
                }
              },
            ),
          );
        }
        if (points.length > 1) map.fitBounds(bounds, 54);
        markerButtons.current = markers;
        const list = section.current
          ?.closest(".discovery-results")
          ?.querySelector<HTMLElement>(".discovery-results-column");
        if (list && "IntersectionObserver" in window) {
          listingObserver = observeVisibleListings(list, markers);
        }
        setCount(
          points.reduce((total, point) => total + point.listings.length, 0),
        );
        setStatus("ready");
      } catch {
        if (current) unavailable();
      }
    }, 0);
    window.addEventListener("mbp-maps-error", unavailable);
    return () => {
      current = false;
      window.clearTimeout(timer);
      window.removeEventListener("mbp-maps-error", unavailable);
      mapClickListener?.remove();
      listingObserver?.disconnect();
      for (const overlay of new Set(markers.map(({ overlay }) => overlay)))
        overlay.setMap(null);
      if (markerButtons.current === markers) markerButtons.current = [];
      node.replaceChildren();
    };
  }, [attempt, enabled, listings, visible]);

  return (
    <aside
      ref={section}
      className="discovery-results-map"
      aria-label="Harta proprietăților"
    >
      <div ref={canvas} className="discovery-map-canvas" />
      {enabled && (status === "loading" || status === "waiting") && (
        <div className="discovery-map-status" role="status">
          <MapPin size={27} aria-hidden="true" />
          <p>Încărcăm proprietățile pe hartă…</p>
        </div>
      )}
      {(!enabled || status === "error") && (
        <div className="discovery-map-status" role="status">
          <MapPin size={28} aria-hidden="true" />
          <p>
            {!listings.length
              ? "Anunțurile de pe această pagină nu au încă o adresă localizată pe hartă."
              : "Harta este momentan indisponibilă."}
          </p>
          {enabled && status === "error" && (
            <button
              type="button"
              className="discovery-primary"
              onClick={() => setAttempt(attempt + 1)}
            >
              Reîncarcă harta
            </button>
          )}
        </div>
      )}
      {enabled && status === "ready" && (
        <>
          <div className="discovery-map-count">
            <House size={22} aria-hidden="true" />
            <div>
              <strong>
                {count} {count === 1 ? "proprietate" : "proprietăți"} pe hartă
              </strong>
              {count < resultCount && (
                <span>Din {resultCount} rezultate afișate</span>
              )}
            </div>
          </div>
          {selected && (
            <MapSelection
              key={selected.href}
              listing={selected}
              galleries={galleries.current}
              onClose={(restoreFocus = true) => {
                setSelected(null);
                if (restoreFocus)
                  selectedTrigger.current?.focus({ preventScroll: true });
              }}
            />
          )}
        </>
      )}
      <a href="#rezultate" className="discovery-map-list">
        <List size={15} aria-hidden="true" /> Vezi lista
      </a>
    </aside>
  );
}
