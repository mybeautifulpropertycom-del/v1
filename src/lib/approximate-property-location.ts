import { isRomanianAddress } from "./property-location";

type LocationPlace = Parameters<typeof isRomanianAddress>[0];
const areaTypes = [
  "locality",
  "postal_town",
  "sublocality",
  "sublocality_level_1",
  "neighborhood",
  "administrative_area_level_1",
  "administrative_area_level_2",
  "town_square",
];

export function normalizePropertyLocationQuery(value: string) {
  return value
    .trim()
    .replace(/^str(?:\.\s*|\s+)/iu, "Strada ")
    .replace(/^(?:sos|șos|şos)(?:\.\s*|\s+)/iu, "Șoseaua ")
    .replace(/^(?:bd|b-dul|bld)(?:\.\s*|\s+)/iu, "Bulevardul ");
}

function words(value: string) {
  return normalizePropertyLocationQuery(value)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\bbucharest\b/g, "bucuresti")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function romanianLocationPrecision(
  place: LocationPlace,
): "exact" | "street" | "area" | null {
  if (
    !place.addressComponents?.some(
      (c) => c.types.includes("country") && c.shortText === "RO",
    )
  )
    return null;
  if (isRomanianAddress(place)) return "exact";
  if (
    place.types?.includes("route") &&
    place.addressComponents.some((c) => c.types.includes("route"))
  )
    return "street";
  if (
    place.types?.some((type) => areaTypes.includes(type)) &&
    place.addressComponents.some((c) =>
      c.types.some((t) => areaTypes.includes(t)),
    )
  )
    return "area";
  return null;
}

export function approximateLocationQuery(
  location: string,
  city?: string | null,
) {
  const query = normalizePropertyLocationQuery(location);
  if (/exemplu fictiv|proprietate demonstrativa/.test(words(query)))
    return null;
  if (query.length < 4 || !/[\p{L}]/u.test(query)) return null;
  return city && !words(query).includes(words(city))
    ? `${query}, ${city}`
    : query;
}

// Match every supplied word and require the complete street name for automatic resolution.
// A partial or ambiguous name can still be selected explicitly through autocomplete.
export function matchesPropertyLocationQuery(
  query: string,
  place: LocationPlace,
) {
  const precision = romanianLocationPrecision(place);
  if (!precision) return false;
  const normalized = words(query);
  const components = place.addressComponents || [];
  const tokens = new Set(
    components.flatMap((c) =>
      [c.longText, c.shortText]
        .filter((v): v is string => Boolean(v))
        .flatMap((v) => words(v).split(" ")),
    ),
  );
  const ignored = new Set([
    "strada",
    "soseaua",
    "bulevardul",
    "piata",
    "judetul",
    "jud",
    "municipiul",
    "comuna",
    "orasul",
    "satul",
    "romania",
    "ro",
    "nr",
  ]);
  const supplied = normalized.split(" ").filter((t) => !ignored.has(t));
  if (!supplied.length || supplied.some((t) => !tokens.has(t))) return false;
  if (precision === "area") {
    const county = components.find((c) =>
      c.types.includes("administrative_area_level_1"),
    );
    const name = words(county?.longText || county?.shortText || "").replace(
      /^(?:judetul|judet|county) /,
      "",
    );
    if (!name || !` ${normalized} `.includes(` ${name} `)) return false;
  }
  const route = components.find((c) => c.types.includes("route"));
  if (precision !== "area") {
    const name = words(route?.longText || route?.shortText || "").replace(
      /^(?:strada|soseaua|bulevardul|piata) /,
      "",
    );
    if (!name || !` ${normalized} `.includes(` ${name} `)) return false;
  }
  if (precision === "exact") {
    const number = components.find((c) => c.types.includes("street_number"));
    if (
      !number ||
      !` ${normalized} `.includes(
        ` ${words(number.longText || number.shortText || "")} `,
      )
    )
      return false;
  }
  return true;
}
