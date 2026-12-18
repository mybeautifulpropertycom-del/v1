"use client";
import { useEffect, useId, useRef, useState } from "react";
import { loadGoogleMaps, withMapsTimeout } from "@/lib/google-maps";
import {
  romanianLocationPrecision,
  normalizePropertyLocationQuery,
} from "@/lib/approximate-property-location";
import { mapsEnabled, PLACE_ID } from "@/lib/property-location";

export function PropertyAddressInput({
  value,
  placeId,
  disabled,
  onChange,
  guideField,
  guideIssue,
}: {
  value: string;
  placeId?: string | null;
  disabled?: boolean;
  onChange: (
    address: string,
    placeId: string | null,
    city?: string,
    county?: string,
  ) => void;
  guideField?: string;
  guideIssue?: string | null;
}) {
  const id = useId();
  const enabled = mapsEnabled();
  const [focused, setFocused] = useState(false);
  const [predictions, setPredictions] = useState<
    google.maps.places.PlacePrediction[]
  >([]);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const session = useRef<google.maps.places.AutocompleteSessionToken | null>(
    null,
  );
  const selecting = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef({ value, disabled });
  latest.current = { value, disabled };

  useEffect(() => {
    const request = ++revision.current;
    setPredictions([]);
    setActive(-1);
    if (
      !enabled ||
      !focused ||
      disabled ||
      placeId ||
      value.trim().length < 4 ||
      selecting.current
    )
      return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const maps = await loadGoogleMaps();
        const places = (await maps.importLibrary(
          "places",
        )) as google.maps.PlacesLibrary;
        if (cancelled) return;
        session.current ??= new places.AutocompleteSessionToken();
        const response = await withMapsTimeout(
          places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: value.trim(),
            includedRegionCodes: ["ro"],
            language: "ro",
            region: "ro",
            sessionToken: session.current,
          }),
        );
        if (cancelled || request !== revision.current) return;
        setPredictions(
          response.suggestions
            .flatMap((s) => (s.placePrediction ? [s.placePrediction] : []))
            .slice(0, 5),
        );
      } catch {
        if (!cancelled && request === revision.current)
          setError(
            "Sugestiile de adrese nu sunt disponibile. Poți introduce și salva adresa manual.",
          );
      } finally {
        if (!cancelled && request === revision.current) setLoading(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, focused, disabled, placeId, enabled]);

  useEffect(
    () => () => {
      revision.current++;
    },
    [],
  );

  async function choose(prediction: google.maps.places.PlacePrediction) {
    if (selecting.current || disabled) return;
    selecting.current = true;
    const request = ++revision.current;
    const addressAtSelection = latest.current.value;
    setLoading(true);
    setError("");
    setPredictions([]);
    try {
      const place = prediction.toPlace();
      await withMapsTimeout(
        place.fetchFields({
          fields: ["id", "formattedAddress", "addressComponents", "types"],
        }),
      );
      if (
        request !== revision.current ||
        latest.current.value !== addressAtSelection ||
        latest.current.disabled
      )
        return;
      if (
        !romanianLocationPrecision(place) ||
        !place.formattedAddress ||
        place.formattedAddress.length > 200 ||
        !PLACE_ID.test(place.id)
      ) {
        // Keep manual entry available without displaying a regional warning.
        return;
      }
      const city = place.addressComponents?.find((part) =>
        part.types.includes("locality"),
      );
      const locality = (city?.longText || city?.shortText)?.trim();
      const county = place.addressComponents?.find((part) =>
        part.types.includes("administrative_area_level_1"),
      );
      const countyName = (county?.longText || county?.shortText)?.trim();
      onChange(
        place.formattedAddress,
        place.id,
        locality && locality.length <= 80 ? locality : undefined,
        countyName && countyName.length <= 80 ? countyName : undefined,
      );
      setFocused(false);
      input.current?.focus();
    } catch {
      if (request === revision.current)
        setError(
          "Adresa nu a putut fi confirmată. Încearcă din nou sau introdu-o manual.",
        );
    } finally {
      session.current = null;
      selecting.current = false;
      if (request === revision.current) setLoading(false);
    }
  }

  const open = focused && predictions.length > 0;
  return (
    <div className="property-address-field full-width">
      <label htmlFor={id}>Adresă</label>
      <input
        data-property-guide-field={guideField}
        data-guide-issue={guideIssue || undefined}
        ref={input}
        id={id}
        value={value}
        maxLength={200}
        disabled={disabled}
        placeholder="Strada Exemplu 12, București"
        autoComplete="off"
        role={enabled ? "combobox" : undefined}
        aria-autocomplete={enabled ? "list" : undefined}
        aria-expanded={enabled ? open : undefined}
        aria-controls={open ? `${id}-results` : undefined}
        aria-activedescendant={
          open && active >= 0 ? `${id}-option-${active}` : undefined
        }
        aria-describedby={`${id}-hint`}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setLoading(false);
          if (!placeId && !selecting.current) {
            const normalized = normalizePropertyLocationQuery(value);
            if (normalized !== value) onChange(normalized, null);
          }
        }}
        onChange={(e) => {
          revision.current++;
          setLoading(false);
          setError("");
          setFocused(true);
          onChange(e.target.value, null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setFocused(false);
            setPredictions([]);
          }
          if (!open) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActive((previous) =>
              previous < 0
                ? e.key === "ArrowDown"
                  ? 0
                  : predictions.length - 1
                : (previous +
                    (e.key === "ArrowDown" ? 1 : predictions.length - 1)) %
                  predictions.length,
            );
          }
          if (e.key === "Enter") {
            e.preventDefault();
            if (active >= 0) void choose(predictions[active]);
          }
        }}
      />
      {open && (
        <div className="property-address-results">
          <ul
            id={`${id}-results`}
            role="listbox"
            aria-label="Adrese sugerate din România"
          >
            {predictions.map((prediction, index) => (
              <li
                key={prediction.placeId}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={active === index}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void choose(prediction)}
              >
                {prediction.text.toString()}
              </li>
            ))}
          </ul>
          <span className="maps-attribution">Google Maps</span>
        </div>
      )}
      <small id={`${id}-hint`}>
        {enabled
          ? placeId
            ? "Locația a fost selectată. Fără numărul casei, harta indică aproximativ strada sau zona."
            : "Poți indica adresa exactă sau doar strada ori zona, de exemplu „Strada Toamnei, Corbeanca” sau „Berceni, Ilfov”. Alege sugestia potrivită pentru hartă. Numărul casei este opțional."
          : "Poți indica adresa exactă sau doar strada ori zona, cu localitatea. Numărul casei este opțional."}
      </small>
      {enabled && (
        <small role="status">
          {error || (loading ? "Se caută adresa…" : "")}
        </small>
      )}
    </div>
  );
}
