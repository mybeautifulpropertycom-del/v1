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

export function isPublicationAdvertisingLocation(url: URL) {
  if (isAdvertisingLocation(url)) return true;
  // The owner's first publication can finish inside their own private preview.
  // Managed-account previews and URLs containing credentials stay excluded.
  if (
    !/^\/previzualizare\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\/?$/i.test(
      url.pathname,
    )
  )
    return false;
  const checked = new URL(url.href);
  checked.pathname = "/panou";
  const from = checked.searchParams.getAll("from");
  if (from.length === 1 && from[0] === "intake")
    checked.searchParams.delete("from");
  return isAdvertisingLocation(checked);
}

export function canUseAdvertising(publication = false) {
  return (
    typeof window !== "undefined" &&
    (publication ? isPublicationAdvertisingLocation : isAdvertisingLocation)(
      new URL(window.location.href),
    )
  );
}
