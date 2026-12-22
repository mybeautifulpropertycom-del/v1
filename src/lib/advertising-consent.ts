import { PLATFORM_DOMAIN } from "./platform-brand";

export const ADVERTISING_CONSENT_KEY = "mbp:advertising-consent:v1";
export const ADVERTISING_CONSENT_CHANGED = "mbp:advertising-consent-changed";
const consentDuration = 180 * 24 * 60 * 60 * 1000;
export type AdvertisingConsent = {
  version: 1;
  marketing: boolean;
  expiresAt: number;
};
let memoryOnly: AdvertisingConsent | null = null;

export function parseAdvertisingConsent(
  value: string | null,
  now = Date.now(),
): AdvertisingConsent | null {
  try {
    const consent = JSON.parse(value ?? "null");
    return consent?.version === 1 &&
      typeof consent.marketing === "boolean" &&
      Number.isFinite(consent.expiresAt) &&
      consent.expiresAt > now &&
      consent.expiresAt <= now + consentDuration + 60_000
      ? consent
      : null;
  } catch {
    return null;
  }
}

export function readAdvertisingConsent(): AdvertisingConsent | null {
  if (typeof window === "undefined") return null;
  if (memoryOnly) return memoryOnly.expiresAt > Date.now() ? memoryOnly : null;
  try {
    return parseAdvertisingConsent(
      window.localStorage.getItem(ADVERTISING_CONSENT_KEY),
    );
  } catch {
    return null;
  }
}

export function saveAdvertisingConsent(marketing: boolean) {
  const consent: AdvertisingConsent = {
    version: 1,
    marketing,
    expiresAt: Date.now() + consentDuration,
  };
  memoryOnly = consent;
  try {
    window.localStorage.setItem(
      ADVERTISING_CONSENT_KEY,
      JSON.stringify(consent),
    );
    memoryOnly = null;
  } catch {
    /* The visitor's decision still applies when storage is blocked. */
  }
  window.dispatchEvent(new Event(ADVERTISING_CONSENT_CHANGED));
}

export function reloadAdvertisingConsent() {
  memoryOnly = null;
  return readAdvertisingConsent();
}

// Auth proofs, payment credentials, administrative previews and arbitrary query
// fields must never become advertising URLs. Ordinary campaign tags are allowed.
const allowedQuery = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "utm_id",
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "min",
  "max",
  "moneda",
  "oferta",
  "tip",
  "pagina",
  "template",
]);
export function isAdvertisingLocation(url: URL) {
  return (
    url.protocol === "https:" &&
    url.hostname === PLATFORM_DOMAIN &&
    !/^\/(?:api|_next|previzualizare|administrare|confirma-email|resetare-parola)(?:\/|$)/.test(
      url.pathname,
    ) &&
    !/^\/panou\/(?:administrare|cont|agentie\/agenti)(?:\/|$)/.test(
      url.pathname,
    ) &&
    !url.hash.includes("=") &&
    [...url.searchParams.keys()].every((key) => allowedQuery.has(key))
  );
}

export function canUseAdvertising() {
  return (
    typeof window !== "undefined" &&
    isAdvertisingLocation(new URL(window.location.href)) &&
    readAdvertisingConsent()?.marketing === true
  );
}
