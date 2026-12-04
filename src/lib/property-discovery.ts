export const listingKinds = {
  toate: "Toate",
  apartamente: "Apartamente",
  case: "Case și vile",
  garsoniere: "Garsoniere",
  "penthouse-uri": "Penthouse-uri",
  terenuri: "Terenuri",
} as const;

export type ListingKind = keyof typeof listingKinds;
export type DiscoveryRooms = number | "8+";
export type DiscoveryCategory = {
  transaction: "sale" | "rent";
  kind: ListingKind;
  rooms?: DiscoveryRooms;
  city?: string;
};
export type DiscoveryFilters = {
  min?: number;
  max?: number;
  currency?: "EUR" | "RON" | "USD";
  page: number;
};
export const DISCOVERY_PAGE_SIZE = 24;

export const discoveryCities = new Map([
  ["bucuresti-ilfov", "București / Ilfov"],
  ["cluj-napoca", "Cluj-Napoca"],
  ["timisoara", "Timișoara"],
  ["iasi", "Iași"],
  ["constanta", "Constanța"],
  ["brasov", "Brașov"],
  ["craiova", "Craiova"],
  ["oradea", "Oradea"],
  ["sibiu", "Sibiu"],
  ["ploiesti", "Ploiești"],
  ["galati", "Galați"],
  ["arad", "Arad"],
  ["pitesti", "Pitești"],
  ["bacau", "Bacău"],
  ["targu-mures", "Târgu Mureș"],
]);

const offerPaths = { sale: "de-vanzare", rent: "de-inchiriat" } as const;
export const discoveryCitySlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const roomSegment = /^([1-9][0-9]?|100|8-plus)-camere$/;

export function parseDiscoveryCategory(
  path: string[],
): DiscoveryCategory | null {
  const [offer, kind, ...details] = path;
  const transaction =
    offer === offerPaths.sale
      ? "sale"
      : offer === offerPaths.rent
        ? "rent"
        : null;
  if (!transaction || !kind || !Object.hasOwn(listingKinds, kind)) return null;
  const room = roomSegment.exec(details[0] ?? "");
  const city = room ? details[1] : details[0];
  if (
    details.length > (room ? 2 : 1) ||
    (city && (city.length > 90 || !discoveryCitySlug.test(city)))
  )
    return null;
  return {
    transaction,
    kind: kind as ListingKind,
    ...(room ? { rooms: room[1] === "8-plus" ? "8+" : Number(room[1]) } : {}),
    ...(city ? { city } : {}),
  };
}

export function discoveryPath(
  category: DiscoveryCategory,
  filters?: DiscoveryFilters,
) {
  const path = [
    "/cauta",
    offerPaths[category.transaction],
    category.kind,
    category.rooms === "8+"
      ? "8-plus-camere"
      : category.rooms
        ? `${category.rooms}-camere`
        : "",
    category.city ?? "",
  ]
    .filter(Boolean)
    .join("/");
  if (!filters) return path;
  const query = new URLSearchParams();
  if (filters.min !== undefined) query.set("min", String(filters.min));
  if (filters.max !== undefined) query.set("max", String(filters.max));
  if (filters.currency) query.set("moneda", filters.currency.toLowerCase());
  if (filters.page > 1) query.set("pagina", String(filters.page));
  return query.size ? `${path}?${query}` : path;
}

export function parseDiscoveryFilters(
  query: Record<string, string | string[] | undefined>,
): DiscoveryFilters | null {
  const integer = (value: string | string[] | undefined) =>
    typeof value === "string" && /^\d{1,12}$/.test(value)
      ? Number(value)
      : undefined;
  const min = integer(query.min);
  const max = integer(query.max);
  const page = integer(query.pagina);
  const currency =
    typeof query.moneda === "string" ? query.moneda.toUpperCase() : undefined;
  if (
    (query.min !== undefined && min === undefined) ||
    (query.max !== undefined && max === undefined) ||
    (min !== undefined && max !== undefined && min > max) ||
    (query.pagina !== undefined &&
      (page === undefined || page < 1 || page > 5000)) ||
    (query.moneda !== undefined &&
      currency !== "EUR" &&
      currency !== "RON" &&
      currency !== "USD")
  )
    return null;
  return {
    min,
    max,
    currency:
      (currency as DiscoveryFilters["currency"]) ||
      (min !== undefined || max !== undefined ? "EUR" : undefined),
    page: page ?? 1,
  };
}

const searchSubjects: Record<ListingKind, { title: string; question: string }> = {
  toate: { title: "Proprietăți", question: "proprietăți" },
  apartamente: { title: "Apartament", question: "un apartament" },
  case: { title: "Casă sau vilă", question: "o casă sau o vilă" },
  garsoniere: { title: "Garsonieră", question: "o garsonieră" },
  "penthouse-uri": { title: "Penthouse", question: "un penthouse" },
  terenuri: { title: "Teren", question: "un teren" },
};

function discoveryRoomLabel({ kind, rooms }: DiscoveryCategory) {
  if (!rooms || kind === "garsoniere" || kind === "terenuri") return "";
  // The existing search filter counts bedrooms. For apartments, include the living room.
  if (kind === "apartamente" || kind === "penthouse-uri")
    return rooms === "8+" ? "9 sau mai multe camere" : `${rooms + 1} camere`;
  if (rooms === "8+") return "8 sau mai multe dormitoare";
  return rooms === 1 ? "1 dormitor" : `${rooms} dormitoare`;
}

export function discoveryCopy(category: DiscoveryCategory, city?: string | null) {
  const cityLabel =
    city ??
    (category.city === "bucuresti" ? "București" : undefined) ??
    (category.city &&
      (discoveryCities.get(category.city) ??
        category.city
          .split("-")
          .map((word) => word[0].toUpperCase() + word.slice(1))
          .join(" ")));
  const transaction =
    category.transaction === "sale" ? "de vânzare" : "de închiriat";
  const offer = cityLabel ? `${transaction} în ${cityLabel}` : transaction;
  const rooms = discoveryRoomLabel(category);
  const withRooms = rooms ? ` cu ${rooms}` : "";
  const titleRooms =
    rooms &&
    category.rooms !== "8+" &&
    (category.kind === "apartamente" || category.kind === "penthouse-uri")
      ? ` ${rooms}`
      : withRooms;
  const subject = searchSubjects[category.kind];
  const plural =
    category.kind === "toate" ? subject.title : listingKinds[category.kind];
  return {
    title: `${plural}${withRooms} ${offer}`,
    metaTitle: `${subject.title}${titleRooms} ${offer}`,
    question: `Cauți ${subject.question}${withRooms} ${offer}?`,
  };
}
