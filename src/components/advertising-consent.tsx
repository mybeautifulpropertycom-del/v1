"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import {
  ADVERTISING_CONSENT_CHANGED,
  ADVERTISING_CONSENT_KEY,
  isAdvertisingLocation,
  readAdvertisingConsent,
  reloadAdvertisingConsent,
  saveAdvertisingConsent,
  type AdvertisingConsent,
} from "@/lib/advertising-consent";
import { syncAdvertisingPermission, trackMetaPageView } from "@/lib/meta-pixel";
import "@/styles/advertising-consent.css";

export function AdvertisingConsentControls() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const [ready, setReady] = useState(false);
  const [consent, setConsent] = useState<AdvertisingConsent | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const refresh = () => {
      setConsent(readAdvertisingConsent());
      setReady(true);
    };
    const storage = (event: StorageEvent) => {
      if (event.key === ADVERTISING_CONSENT_KEY || event.key === null) {
        reloadAdvertisingConsent();
        refresh();
      }
    };
    refresh();
    window.addEventListener(ADVERTISING_CONSENT_CHANGED, refresh);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener(ADVERTISING_CONSENT_CHANGED, refresh);
      window.removeEventListener("storage", storage);
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    const permitted =
      isAdvertisingLocation(new URL(window.location.href)) &&
      consent?.marketing === true;
    syncAdvertisingPermission(permitted);
    if (permitted) trackMetaPageView();
  }, [pathname, query, consent, ready]);
  if (!ready || !isAdvertisingLocation(new URL(window.location.href)))
    return null;
  function choose(marketing: boolean) {
    saveAdvertisingConsent(marketing);
    setEditing(false);
  }
  if (consent && !editing)
    return (
      <button
        type="button"
        className="advertising-preferences"
        onClick={() => setEditing(true)}
        aria-label="Preferințe cookie"
      >
        <ShieldCheck size={14} aria-hidden="true" /> Cookie-uri
      </button>
    );
  return (
    <section
      className="advertising-consent"
      aria-labelledby="advertising-consent-title"
    >
      <div>
        <h2 id="advertising-consent-title">Alegi cum folosim cookie-urile</h2>
        <p>
          Cu acordul tău, folosim cookie-uri de publicitate Google și Meta
          pentru a măsura conversiile și a personaliza anunțurile. Poți continua
          să folosești site-ul dacă refuzi.
        </p>
        <details>
          <summary>Despre această alegere</summary>
          <p>
            Preferința se păstrează 6 luni. Poți schimba oricând alegerea din
            „Cookie-uri”. Pixelul Meta pornește numai după acceptare. Nu
            includem numele, e-mailul, telefonul sau mesajele din formulare în
            parametrii evenimentelor Meta.
          </p>
        </details>
      </div>
      <div className="advertising-consent-actions">
        <button type="button" onClick={() => choose(false)}>
          Refuză publicitatea
        </button>
        <button type="button" onClick={() => choose(true)}>
          Acceptă publicitatea
        </button>
      </div>
    </section>
  );
}
