import { PLATFORM_DOMAIN } from "./platform-brand";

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
    isAdvertisingLocation(new URL(window.location.href))
  );
}
