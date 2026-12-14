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
const messages = {
  map: "",
  street: "",
  loading: "Se caută Street View pentru această adresă…",
  unavailable:
    "Nu sunt disponibile imagini Street View pe strada proprietății în apropierea adresei.",
  error: "Street View nu s-a putut încărca. Poți încerca din nou.",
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

async function loadPanorama(
  view: google.maps.StreetViewPanorama,
  pano: string,
  signal: AbortSignal,
) {
  if (view.getPano() === pano && view.getStatus() === "OK") return;
  let listener: google.maps.MapsEventListener | undefined;
  let cancel: (() => void) | undefined;
  try {
    await withMapsTimeout(
      new Promise<void>((resolve, reject) => {
        cancel = () => reject(signal.reason);
        signal.addEventListener("abort", cancel, { once: true });
        listener = view.addListener("status_changed", () => {
          const result = view.getStatus();
          if (result === "OK") resolve();
          else reject(new Error(result));
        });
        view.setPano(pano);
      }),
    );
  } finally {
    listener?.remove();
    if (cancel) signal.removeEventListener("abort", cancel);
  }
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
      const maps = await loadGoogleMaps();
      const { StreetViewService } = await withMapsTimeout(
        maps.importLibrary(
          "streetView",
        ) as Promise<google.maps.StreetViewLibrary>,
      );
      if (attempt.signal.aborted) return;
      const { data } = await withMapsTimeout(
        new StreetViewService().getPanorama({
          location,
          radius,
          preference: "nearest",
          sources: ["google", "outdoor"],
        }),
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
      await loadPanorama(view, spot.pano, attempt.signal);
      if (attempt.signal.aborted) return;
      view.setPov({ heading: headingToProperty(position, location), pitch: 0 });
      view.setVisible(true);
      if (!attempt.signal.aborted) setStatus("street");
    } catch (error) {
      if (attempt.signal.aborted) return;
      panorama.current?.setVisible(false);
      const noCoverage =
        (error instanceof Error && error.message === "ZERO_RESULTS") ||
        (typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ZERO_RESULTS");
      setStatus(noCoverage ? "unavailable" : "error");
    } finally {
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
