"use client";

import { Map as MapIcon, PersonStanding } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps, withMapsTimeout } from "@/lib/google-maps";
import {
  distanceKilometers,
  matchesStreetViewStreet,
} from "@/lib/property-location";

export type PropertyStreetViewHome = {
  map: google.maps.Map;
  location: google.maps.LatLngLiteral;
  street: string;
};

const radius = 40;
const lookupTimeoutMs = 10000;
const messages = {
  map: "",
  street: "",
  loading: "Se caută Street View pentru această adresă…",
  unavailable:
    "Nu sunt disponibile imagini Street View pe strada proprietății în apropierea adresei.",
  error: "Google nu a putut găsi o panoramă Street View. Poți încerca din nou.",
  timeout: "Google nu a răspuns la căutarea Street View. Poți încerca din nou.",
  renderError:
    "Google a găsit panorama, dar nu a putut afișa imaginile. Poți încerca din nou.",
  denied: "Google nu a putut autoriza Street View pe această pagină.",
};

function headingToProperty(
  from: google.maps.LatLngLiteral,
  to: google.maps.LatLngLiteral,
) {
  const radians = Math.PI / 180;
  const latitude1 = from.lat * radians;
  const latitude2 = to.lat * radians;
  const delta = (to.lng - from.lng) * radians;
  const y = Math.sin(delta) * Math.cos(latitude2);
  const x =
    Math.cos(latitude1) * Math.sin(latitude2) -
    Math.sin(latitude1) * Math.cos(latitude2) * Math.cos(delta);
  return (Math.atan2(y, x) / radians + 360) % 360;
}

async function findPanorama(
  location: google.maps.LatLngLiteral,
  signal: AbortSignal,
) {
  const maps = await loadGoogleMaps();
  const { StreetViewService } = (await maps.importLibrary(
    "streetView",
  )) as google.maps.StreetViewLibrary;
  signal.throwIfAborted();
  return new StreetViewService().getPanorama({
    location,
    radius,
    preference: "nearest",
    sources: ["google", "outdoor"],
  });
}

function lookupError(error: unknown): keyof typeof messages {
  if (error instanceof DOMException && error.name === "TimeoutError")
    return "timeout";
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? error.code
      : error instanceof Error
        ? error.message
        : null;
  if (code === "ZERO_RESULTS") return "unavailable";
  if (code === "REQUEST_DENIED" || code === "PERMISSION_DENIED")
    return "denied";
  return "error";
}

export function PropertyStreetView({
  map,
  location,
  street,
}: PropertyStreetViewHome) {
  const [status, setStatus] = useState<keyof typeof messages>("map");
  const button = useRef<HTMLButtonElement>(null);
  const panorama = useRef<google.maps.StreetViewPanorama | null>(null);
  const visibilityListener = useRef<google.maps.MapsEventListener | null>(null);
  const statusListener = useRef<google.maps.MapsEventListener | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    function onAuthFailure() {
      request.current?.abort();
      panorama.current?.setVisible(false);
      setStatus("denied");
    }
    window.addEventListener("mbp-maps-error", onAuthFailure);
    return () => {
      window.removeEventListener("mbp-maps-error", onAuthFailure);
      request.current?.abort();
      visibilityListener.current?.remove();
      statusListener.current?.remove();
      panorama.current?.setVisible(false);
    };
  }, []);

  async function toggleStreetView() {
    if (request.current || status === "denied") return;
    if (panorama.current?.getVisible()) {
      panorama.current.setVisible(false);
      return;
    }
    if (!street) {
      setStatus("unavailable");
      return;
    }
    const attempt = new AbortController();
    request.current = attempt;
    setStatus("loading");
    try {
      const { data } = await withMapsTimeout(
        findPanorama(location, attempt.signal),
        lookupTimeoutMs,
      );
      if (attempt.signal.aborted) return;
      const spot = data.location;
      const position = spot?.latLng?.toJSON();
      if (
        !spot?.pano ||
        !position ||
        distanceKilometers(position, location) * 1000 > radius ||
        !matchesStreetViewStreet(street, spot)
      ) {
        setStatus("unavailable");
        return;
      }
      const view = (panorama.current ??= map.getStreetView());
      visibilityListener.current ??= view.addListener("visible_changed", () => {
        if (view.getVisible()) return;
        setStatus((current) => (current === "street" ? "map" : current));
        button.current?.focus({ preventScroll: true });
      });
      view.setOptions({ enableCloseButton: true, motionTracking: false });
      // The bound viewer can start rendering only when shown. Listen for errors
      // without waiting for a status transition while it is hidden.
      statusListener.current?.remove();
      statusListener.current = view.addListener("status_changed", () => {
        const result = view.getStatus();
        if (
          !result ||
          result === "OK" ||
          (!view.getVisible() && request.current !== attempt)
        )
          return;
        attempt.abort();
        view.setVisible(false);
        setStatus(result === "ZERO_RESULTS" ? "unavailable" : "renderError");
      });
      view.setPano(spot.pano);
      if (attempt.signal.aborted) return;
      view.setPov({ heading: headingToProperty(position, location), pitch: 0 });
      view.setVisible(true);
      if (!attempt.signal.aborted) setStatus("street");
    } catch (error) {
      if (attempt.signal.aborted) return;
      panorama.current?.setVisible(false);
      setStatus(lookupError(error));
    } finally {
      attempt.abort();
      request.current = null;
    }
  }

  const active = status === "street";
  const label = active
    ? "Înapoi la hartă"
    : "Street View la adresa proprietății";
  return (
    <>
      <button
        ref={button}
        type="button"
        className="neighbourhood-street-view-control"
        aria-label={label}
        title={label}
        aria-busy={status === "loading"}
        disabled={status === "loading" || status === "denied"}
        onClick={() => void toggleStreetView()}
      >
        {active ? (
          <MapIcon size={19} aria-hidden="true" />
        ) : (
          <PersonStanding size={19} aria-hidden="true" />
        )}
      </button>
      {messages[status] && (
        <p className="neighbourhood-street-view-message" role="status">
          {messages[status]}
        </p>
      )}
    </>
  );
}
