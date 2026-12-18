"use client";
import { MapPin } from "lucide-react";
import { presentationCopy } from "@/lib/presentation-copy";
import {
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { PropertyColorScheme, PublicProperty } from "@/lib/model";
import { loadGoogleMaps, withMapsTimeout } from "@/lib/google-maps";
import {
  approximateLocationQuery,
  matchesPropertyLocationQuery,
  romanianLocationPrecision,
} from "@/lib/approximate-property-location";
import {
  TEMPLATE_LOCATION,
  TEMPLATE_LOCATION_QUERY,
  isTemplateAddress,
} from "@/lib/template-location";
import {
  distanceKilometers,
  formatNearbyDistance,
  nearbyTransportModes,
  TRANSPORT_RADIUS_METERS,
  transportTypeLabel,
  walkingDirectionsLink,
  type NearbyTransportMode,
  manualPropertyAddress,
  propertyAddressNeedsLocality,
  mapsEnabled,
  matchesManualPropertyAddress,
  nearbyCategories,
  NEARBY_LIMIT,
  NEARBY_RADIUS_METERS,
  PLACE_ID,
  safeExternalUrl,
  type NearbyCategory,
} from "@/lib/property-location";
import {
  PropertyStreetView,
  type PropertyStreetViewHome,
} from "./property-street-view";

type MappedProperty = Pick<
  PublicProperty,
  "location" | "city" | "google_place_id"
>;

function isHospitalResult(place: google.maps.places.Place) {
  return (
    place.types?.includes("hospital") ||
    /^(?:spital(?:ul)?|hospital|institutul clinic)\b/i.test(
      place.displayName?.trim() ?? "",
    )
  );
}

function nearbyPlaceIcon(
  category: NearbyCategory["id"],
  mode: NearbyTransportMode,
  types?: readonly string[] | null,
) {
  if (category !== "transport") return category;
  if (mode.id !== "all") return mode.id;
  return nearbyTransportModes.find(
    (candidate) =>
      candidate.id !== "all" &&
      candidate.types.some((type) => types?.includes(type)),
  )?.id;
}

export function hasPropertyNeighbourhood(
  property: MappedProperty,
  sample = false,
) {
  return (
    mapsEnabled() &&
    (PLACE_ID.test(property.google_place_id ?? "") ||
      (sample && property.location === TEMPLATE_LOCATION) ||
      (!propertyAddressNeedsLocality(property.location, property.city) &&
        Boolean(approximateLocationQuery(property.location, property.city))))
  );
}

export function PropertyNeighbourhood({
  property,
  sample = false,
  colorScheme = "light",
}: {
  property: MappedProperty;
  sample?: boolean;
  colorScheme?: PropertyColorScheme;
}) {
  if (!hasPropertyNeighbourhood(property, sample)) return null;
  const resolveSampleAddress =
    sample &&
    property.location === TEMPLATE_LOCATION &&
    !PLACE_ID.test(property.google_place_id ?? "");
  const manualAddress =
    !resolveSampleAddress && !PLACE_ID.test(property.google_place_id ?? "")
      ? manualPropertyAddress(property.location, property.city)
      : null;
  // Remount on address changes: a pending request must never populate a new listing.
  return (
    <Neighbourhood
      key={`${resolveSampleAddress}:${property.google_place_id}:${property.location}:${property.city}:${colorScheme}`}
      property={property}
      colorScheme={colorScheme}
      resolveSampleAddress={resolveSampleAddress}
      manualAddress={manualAddress}
    />
  );
}

const wideNeighbourhood = "(min-width: 768px)";
const streetViewEnabled =
  process.env.NEXT_PUBLIC_GOOGLE_STREET_VIEW_ENABLED === "true";

function subscribeToNeighbourhoodWidth(onChange: () => void) {
  const media = window.matchMedia(wideNeighbourhood);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function isWideNeighbourhood() {
  return window.matchMedia(wideNeighbourhood).matches;
}

function Neighbourhood({
  property,
  colorScheme,
  resolveSampleAddress,
  manualAddress,
}: {
  property: MappedProperty;
  colorScheme: PropertyColorScheme;
  resolveSampleAddress: boolean;
  manualAddress: ReturnType<typeof manualPropertyAddress>;
}) {
  const heading = useId();
  const section = useRef<HTMLElement>(null);
  const startMap = useRef<() => void>(() => {});
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const centre = useRef<google.maps.LatLngLiteral | null>(null);
  const homePlaceId = useRef<string | null>(null);
  const homeMarker = useRef<google.maps.marker.AdvancedMarkerElement | null>(
    null,
  );
  const markers = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);
  const currentRequest = useRef(0);
  const opening = useRef(false);
  const searching = useRef(false);
  // Ephemeral UI state only. No database/localStorage caching of Places content.
  const results = useRef(new Map<string, google.maps.places.Place[]>());
  const [streetViewHome, setStreetViewHome] =
    useState<PropertyStreetViewHome | null>(null);
  const ready = Boolean(streetViewHome);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [precision, setPrecision] = useState<"exact" | "street" | "area">(
    "exact",
  );
  const [category, setCategory] = useState<NearbyCategory>(nearbyCategories[0]);
  const [transportMode, setTransportMode] = useState<NearbyTransportMode>(
    nearbyTransportModes[0],
  );
  const isTransport = category.id === "transport";
  const radius = isTransport ? TRANSPORT_RADIUS_METERS : NEARBY_RADIUS_METERS;
  const [places, setPlaces] = useState<google.maps.places.Place[]>([]);
  const [selected, setSelected] = useState<string | null>(null);

  // Register lifetime cleanup before a visitor can start the first request.
  useLayoutEffect(() => {
    const failed = () =>
      setError(
        "Harta nu este disponibilă momentan. Încearcă din nou în câteva momente.",
      );
    window.addEventListener("mbp-maps-error", failed);
    return () => {
      currentRequest.current++;
      window.removeEventListener("mbp-maps-error", failed);
      markers.current.forEach((marker) => {
        marker.map = null;
      });
      if (homeMarker.current) homeMarker.current.map = null;
    };
  }, []);

  // Only load when the visitor approaches this section. Deferring startup also
  // lets React's development effect replay clean up before any paid request.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      timer = setTimeout(() => startMap.current(), 0);
    };
    if (!("IntersectionObserver" in window)) {
      start();
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          start();
        }
      },
      { rootMargin: "200px" },
    );
    if (section.current) observer.observe(section.current);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, []);

  function focusPlace(place: google.maps.places.Place) {
    setSelected(place.id);
    if (place.location && map.current) {
      map.current.panTo(place.location);
      map.current.setZoom(15);
    }
  }

  async function openMap() {
    if (opening.current || map.current) return;
    opening.current = true;
    const request = ++currentRequest.current;
    setBusy(true);
    setError("");
    let initialized = false;
    try {
      const maps = await loadGoogleMaps();
      const [mapsLibrary, placesLibrary, markerLibrary] = await withMapsTimeout(
        Promise.all([
          maps.importLibrary("maps") as Promise<google.maps.MapsLibrary>,
          maps.importLibrary("places") as Promise<google.maps.PlacesLibrary>,
          maps.importLibrary("marker") as Promise<google.maps.MarkerLibrary>,
        ]),
      );
      if (request !== currentRequest.current) return;
      let placeId = property.google_place_id;
      let resolvedHome: google.maps.places.Place | undefined;
      const approximateQuery =
        !resolveSampleAddress &&
        !PLACE_ID.test(placeId ?? "") &&
        !manualAddress?.locality
          ? approximateLocationQuery(property.location, property.city)
          : null;
      if (approximateQuery) {
        const response = await withMapsTimeout(
          placesLibrary.Place.searchByText({
            textQuery: `${approximateQuery}, România`,
            fields: ["id", "location", "addressComponents", "types"],
            maxResultCount: 5,
            language: "ro",
            region: "ro",
          }),
        );
        if (request !== currentRequest.current) return;
        const candidates = [
          ...new Map(
            response.places
              .filter(
                (p) =>
                  p.location &&
                  matchesPropertyLocationQuery(approximateQuery, p),
              )
              .map((p) => [p.id, p]),
          ).values(),
        ];
        if (candidates.length !== 1)
          throw new Error(
            "Adresa este incompletă sau ambiguă. Pentru hartă este necesară o locație clară, cu localitate și județ.",
          );
        resolvedHome = candidates[0];
        placeId = resolvedHome.id;
      }
      const searchAddress = resolveSampleAddress
        ? TEMPLATE_LOCATION_QUERY
        : manualAddress?.locality
          ? `${manualAddress.line}, ${manualAddress.locality}, România`
          : null;
      if (searchAddress) {
        const response = await withMapsTimeout(
          placesLibrary.Place.searchByText({
            textQuery: searchAddress,
            fields: ["id"],
            maxResultCount: 1,
            language: "ro",
            region: "ro",
          }),
        );
        if (request !== currentRequest.current) return;
        placeId = response.places[0]?.id;
      }
      if (!placeId || !PLACE_ID.test(placeId))
        throw new Error("Adresa nu a putut fi localizată.");
      const home =
        resolvedHome ||
        new placesLibrary.Place({
          id: placeId,
          requestedLanguage: "ro",
        });
      if (!resolvedHome)
        await withMapsTimeout(
          home.fetchFields({
            fields: ["location", "addressComponents", "types"],
          }),
        );
      if (request !== currentRequest.current || !mapContainer.current) return;
      if (
        !home.location ||
        !romanianLocationPrecision(home) ||
        (resolveSampleAddress && !isTemplateAddress(home)) ||
        (manualAddress && !matchesManualPropertyAddress(manualAddress, home))
      )
        throw new Error("Adresa nu a putut fi localizată.");
      homePlaceId.current = home.id;
      const resolvedPrecision = romanianLocationPrecision(home)!;
      setPrecision(resolvedPrecision);
      const location = home.location.toJSON();
      centre.current = location;
      const propertyMap = new mapsLibrary.Map(mapContainer.current, {
        center: location,
        zoom:
          resolvedPrecision === "area"
            ? 12
            : resolvedPrecision === "street"
              ? 14
              : 15,
        mapId: process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID!.trim(),
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
        zoomControl: true,
        colorScheme: colorScheme === "dark" ? "DARK" : "LIGHT",
        clickableIcons: false,
        gestureHandling: "cooperative",
      });
      map.current = propertyMap;
      const label = document.createElement("div");
      label.className =
        resolvedPrecision === "exact"
          ? "neighbourhood-home-pin"
          : "neighbourhood-home-pin neighbourhood-area-pin";
      const caption = document.createElement("span");
      caption.textContent =
        resolvedPrecision === "exact"
          ? "Următoarea ta locuință"
          : "Zonă aproximativă · Adresa exactă nu este afișată";
      caption.hidden = true;
      label.append(caption);
      const marker = new markerLibrary.AdvancedMarkerElement({
        map: map.current,
        position: centre.current,
        content: label,
        gmpClickable: true,
        anchorTop: "-42px",
        zIndex: 100,
      });
      marker.setAttribute(
        "aria-label",
        resolveSampleAddress
          ? "Marcajul adresei demonstrative"
          : resolvedPrecision === "exact"
            ? "Marcajul proprietății"
            : "Marcajul zonei aproximative",
      );
      marker.setAttribute("aria-expanded", "false");
      marker.addEventListener("gmp-click", () => {
        caption.hidden = !caption.hidden;
        marker.setAttribute("aria-expanded", String(!caption.hidden));
      });
      homeMarker.current = marker;
      initialized = true;
      const route = home.addressComponents?.find((part) =>
        part.types.includes("route"),
      );
      setStreetViewHome({
        map: propertyMap,
        location,
        street: route?.longText || route?.shortText || "",
      });
    } catch (cause) {
      if (request === currentRequest.current) {
        if (homeMarker.current) homeMarker.current.map = null;
        map.current = null;
        mapContainer.current?.replaceChildren();
        setError(
          cause instanceof Error &&
            cause.message.startsWith("Adresa este incompletă")
            ? cause.message
            : "Harta nu este disponibilă momentan. Încearcă din nou în câteva momente.",
        );
      }
    } finally {
      opening.current = false;
      if (request === currentRequest.current) setBusy(false);
    }
    if (initialized && request === currentRequest.current)
      await explore(nearbyCategories[0]);
  }

  // Keep the observer independent of category changes and render cycles.
  useLayoutEffect(() => {
    startMap.current = () => {
      void openMap();
    };
  });

  async function explore(
    next: NearbyCategory,
    mode: NearbyTransportMode = transportMode,
  ) {
    const origin = centre.current;
    if (searching.current || !map.current || !origin) return;
    searching.current = true;
    const request = ++currentRequest.current;
    setCategory(next);
    setTransportMode(mode);
    const transit = next.id === "transport";
    const searchRadius = transit
      ? TRANSPORT_RADIUS_METERS
      : NEARBY_RADIUS_METERS;
    const cacheKey = transit ? `transport:${mode.id}` : next.id;
    setBusy(true);
    setError("");
    setPlaces([]);
    setSelected(null);
    markers.current.forEach((marker) => {
      marker.map = null;
    });
    markers.current = [];
    try {
      const maps = await loadGoogleMaps();
      const placesLibrary = (await maps.importLibrary(
        "places",
      )) as google.maps.PlacesLibrary;
      let nearby = results.current.get(cacheKey);
      if (!nearby) {
        const typeGroups: (readonly string[])[] = [
          transit ? mode.types : next.types,
        ];
        if (next.id === "medical")
          typeGroups.push(...next.additionalTypeGroups);
        const seen = new Set<string>();
        const found: google.maps.places.Place[] = [];
        const distance = (place: google.maps.places.Place) =>
          distanceKilometers(origin, place.location!.toJSON());
        let allSearchesSucceeded = true;
        for (const types of typeGroups) {
          if (request !== currentRequest.current) return;
          if (found.length >= NEARBY_LIMIT) break;

          const hospitals = next.id === "medical" && types === next.types;
          const response = await withMapsTimeout(
            placesLibrary.Place.searchNearby({
              fields: [
                "id",
                "displayName",
                "location",
                "attributions",
                ...(transit || hospitals ? ["types", "businessStatus"] : []),
              ],
              includedTypes: [...types],
              maxResultCount: NEARBY_LIMIT,
              locationRestriction: { center: origin, radius: searchRadius },
              rankPreference: "DISTANCE",
              language: "ro",
              region: "ro",
            }),
          ).catch((error: unknown) => {
            if (!hospitals && !found.length) throw error;
            return null;
          });
          if (request !== currentRequest.current) return;
          if (!response) allSearchesSucceeded = false;

          const collect = (place: google.maps.places.Place) => {
            if (
              !place.location ||
              place.id === homePlaceId.current ||
              seen.has(place.id)
            )
              return;
            if (
              transit &&
              !mode.types.some((type) => place.types?.includes(type))
            )
              return;
            if (
              (transit || hospitals) &&
              (place.businessStatus === "CLOSED_PERMANENTLY" ||
                distance(place) > searchRadius / 1000)
            )
              return;
            seen.add(place.id);
            found.push(place);
          };
          response?.places.forEach(collect);

          // A hospital on the base map can be missing from the type-filtered search.
          if (hospitals && found.length < NEARBY_LIMIT) {
            const named = await withMapsTimeout(
              placesLibrary.Place.searchByText({
                textQuery: "spital",
                fields: [
                  "id",
                  "displayName",
                  "location",
                  "attributions",
                  "types",
                  "businessStatus",
                ],
                locationBias: { center: origin, radius: searchRadius },
                rankPreference: "DISTANCE",
                maxResultCount: NEARBY_LIMIT * 2,
                language: "ro",
                region: "ro",
              }),
            ).catch((error: unknown) => {
              if (!response) throw error;
              return null;
            });
            if (request !== currentRequest.current) return;
            if (named) named.places.filter(isHospitalResult).forEach(collect);
            else allSearchesSucceeded = false;
          }
          if (transit || hospitals)
            found.sort((a, b) => distance(a) - distance(b));
        }
        nearby = found.slice(0, NEARBY_LIMIT);
        if (allSearchesSucceeded) results.current.set(cacheKey, nearby);
      }
      if (request !== currentRequest.current) return;
      const { AdvancedMarkerElement } = (await maps.importLibrary(
        "marker",
      )) as google.maps.MarkerLibrary;
      if (request !== currentRequest.current) return;
      const bounds = new maps.LatLngBounds();
      bounds.extend(origin);
      nearby.forEach((place, index) => {
        const label = document.createElement("div");
        label.className = "neighbourhood-place-pin";
        const icon = nearbyPlaceIcon(next.id, mode, place.types);
        if (icon) label.dataset.placeIcon = icon;
        else label.textContent = String(index + 1);
        const marker = new AdvancedMarkerElement({
          map: map.current,
          position: place.location,
          title: place.displayName || "Loc din apropiere",
          content: label,
        });
        marker.addListener("click", () => focusPlace(place));
        markers.current.push(marker);
        bounds.extend(place.location!);
      });
      if (nearby.length) map.current.fitBounds(bounds, 60);
      else {
        map.current.setCenter(origin);
        map.current.setZoom(15);
      }
      setPlaces(nearby);
    } catch {
      if (request === currentRequest.current)
        setError(
          "Locurile din apropiere nu au putut fi încărcate. Încearcă din nou categoria.",
        );
    } finally {
      searching.current = false;
      if (request === currentRequest.current) setBusy(false);
    }
  }

  const stacked = useSyncExternalStore(
    subscribeToNeighbourhoodWidth,
    isWideNeighbourhood,
    () => true,
  );
  const filters = (
    <>
      <div
        className="neighbourhood-categories"
        role="group"
        aria-label="Descoperă locurile din apropiere"
      >
        {nearbyCategories.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-pressed={category.id === item.id}
            disabled={!ready || busy}
            onClick={() => void explore(item)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {isTransport && (
        <div
          className="neighbourhood-transport-modes"
          role="group"
          aria-label="Tipul transportului"
        >
          {nearbyTransportModes.map((mode) => (
            <button
              type="button"
              key={mode.id}
              aria-pressed={transportMode.id === mode.id}
              disabled={!ready || busy}
              onClick={() => void explore(category, mode)}
            >
              {mode.label}
            </button>
          ))}
        </div>
      )}
    </>
  );

  return (
    <section
      ref={section}
      id="neighbourhood"
      className={
        stacked
          ? "property-neighbourhood neighbourhood-stacked"
          : "property-neighbourhood"
      }
      aria-labelledby={heading}
    >
      <div className="neighbourhood-heading">
        <span className="neighbourhood-kicker">
          ÎN APROPIEREA VIITOAREI TALE LOCUINȚE
        </span>
        <h2 id={heading}>{presentationCopy.neighbourhood}</h2>
        <div className="neighbourhood-address">
          <MapPin size={17} aria-hidden="true" />
          <span>{property.location}</span>
        </div>
        {ready && precision !== "exact" && (
          <p className="neighbourhood-note">
            Localizare aproximativă{" "}
            {precision === "street" ? "la nivel de stradă" : "la nivel de zonă"}
            . Pin-ul nu indică imobilul. Distanțele sunt calculate din punctul
            orientativ al zonei.
          </p>
        )}
      </div>
      {stacked && <div className="neighbourhood-filters">{filters}</div>}
      <div className="neighbourhood-layout">
        <div className="neighbourhood-map-wrap">
          <div
            ref={mapContainer}
            className="neighbourhood-map"
            aria-label="Harta proprietății și a locurilor din apropiere"
          />
          {streetViewEnabled && precision === "exact" && streetViewHome && (
            <PropertyStreetView {...streetViewHome} />
          )}
          {!ready && (
            <div className="neighbourhood-map-status">
              <p role="status">{error || "Se încarcă harta cartierului…"}</p>
              {error && (
                <button
                  type="button"
                  className="neighbourhood-button"
                  disabled={busy}
                  onClick={() => void openMap()}
                >
                  Reîncarcă harta
                </button>
              )}
            </div>
          )}
        </div>
        <div className="neighbourhood-panel">
          <h3>Locuri aproape de noua ta locuință.</h3>
          {!stacked && filters}
          <p className="neighbourhood-note">
            Până la {NEARBY_LIMIT} {isTransport ? "stații" : "locuri"} în
            apropiere, pe o rază de aproximativ{" "}
            {(radius / 1000).toLocaleString("ro-RO")} km. Distanțele sunt
            estimate în linie dreaptă.
          </p>
          <div className="neighbourhood-results" aria-busy={busy}>
            {ready && busy && (
              <p role="status">Se caută locuri din apropiere…</p>
            )}
            {ready && !busy && !places.length && !error && (
              <p role="status">
                {isTransport
                  ? `Nu au fost găsite stații pentru filtrul „${transportMode.label}” pe o rază de ${(radius / 1000).toLocaleString("ro-RO")} km. Încearcă alt tip de transport.`
                  : `Nu au fost găsite locuri din categoria ${category.label.toLowerCase()} în apropiere. Încearcă altă categorie.`}
              </p>
            )}
            {ready && error && (
              <div className="neighbourhood-error">
                <p role="status">{error}</p>
                <button
                  type="button"
                  className="neighbourhood-button"
                  disabled={busy}
                  onClick={() => void explore(category)}
                >
                  Reîncarcă locurile
                </button>
              </div>
            )}
            <div className="neighbourhood-cards">
              {places.map((place, index) => {
                const icon = nearbyPlaceIcon(
                  category.id,
                  transportMode,
                  place.types,
                );
                return (
                  <article
                    key={`${category.id}:${place.id}`}
                    className={`neighbourhood-card${selected === place.id ? " is-selected" : ""}`}
                  >
                    <div className="neighbourhood-card-copy">
                      <button
                        type="button"
                        onClick={() => focusPlace(place)}
                        aria-pressed={selected === place.id}
                      >
                        <span
                          className="neighbourhood-place-badge"
                          data-place-icon={icon}
                          aria-hidden={icon ? true : undefined}
                        >
                          {icon ? null : index + 1}
                        </span>
                        <span>{place.displayName || "Loc din apropiere"}</span>
                      </button>
                      {isTransport && (
                        <small className="neighbourhood-transport-type">
                          {transportTypeLabel(place.types)}
                        </small>
                      )}
                      <p>
                        {isTransport
                          ? formatNearbyDistance(
                              distanceKilometers(
                                centre.current!,
                                place.location!.toJSON(),
                              ),
                            )
                          : `${distanceKilometers(centre.current!, place.location!.toJSON()).toLocaleString("ro-RO", { maximumFractionDigits: 1 })} km`}{" "}
                        distanță
                      </p>
                      {isTransport && (
                        <a
                          className="neighbourhood-directions"
                          href={walkingDirectionsLink(
                            centre.current!,
                            place.location!.toJSON(),
                            homePlaceId.current,
                            place.id,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Traseu pe jos către ${place.displayName || "stație"}`}
                        >
                          Traseu pe jos
                        </a>
                      )}
                      {place.attributions?.map((attribution, i) => (
                        <small key={i}>
                          {safeExternalUrl(attribution.providerURI) ? (
                            <a
                              href={safeExternalUrl(attribution.providerURI)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {attribution.provider}
                            </a>
                          ) : (
                            attribution.provider
                          )}
                        </small>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
          {ready && (
            <p className="neighbourhood-note neighbourhood-source">
              Locuri din Google Maps aproape de locuință.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
