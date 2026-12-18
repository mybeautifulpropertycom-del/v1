import { MAX_PROPERTY_PHOTOS } from "./photo-limits";
import {
  propertyAddressLocalityMessage,
  propertyAddressNeedsLocality,
} from "./property-location";
import { platformRedirects } from "./platform-redirects";
import { locale, defaultCurrency, defaultAreaUnit } from "@/i18n/config";
import type { SavedPropertyStory } from "./property-story";
import type { ProfileBioRole } from "./profile-bio";
export type TemplateId = "editorial" | "minimal" | "panorama";
export type PropertyColorScheme = "light" | "dark";
export const MAX_PROFILE_BIO_LENGTH = 300;
export const MAX_BUILDING_FLOORS = 40;
export const MAX_PROPERTY_BEDROOMS = 20;
export const MAX_PROPERTY_BATHROOMS = 15;
export type Profile = {
  id: string;
  name: string;
  email: string;
  phone: string;
  agency: string;
  profile_role?: ProfileBioRole | null;
  bio: string;
  avatar_url?: string;
  profile_completed_at?: string | null;
};
export type Property = {
  id: string;
  owner_id: string;
  slug: string;
  /** Stored public URL key, with a descriptive first segment for new listings. */
  address_slug?: string | null;
  title: string;
  description: string;
  location: string;
  city?: string | null;
  county?: string | null;
  google_place_id?: string | null;
  price: number;
  currency: "USD" | "EUR" | "RON";
  transaction: "sale" | "rent";
  type: "Condo" | "Studio" | "House" | "Town House" | "Penthouse" | "Land";
  area: number;
  area_unit: "sqft" | "sqm";
  land_area?: number | null;
  floor?: number | null;
  total_floors?: number | null;
  construction_year?: number | null;
  bedrooms: number;
  bathrooms: number;
  amenities: string[];
  images: string[];
  template: TemplateId;
  status: "draft" | "published";
  first_published_at?: string | null;
  created_at: string;
  updated_at: string;
  website_copy?:
    | (Partial<SavedPropertyStory> & {
        colorScheme?: PropertyColorScheme;
        /** null/absent means the seller has not specified a VAT treatment. */
        vatIncluded?: boolean | null;
      })
    | null;
};
export type Workspace = { profile: Profile; properties: Property[] };
export type PublicProperty = Omit<
  Property,
  "owner_id" | "created_at" | "updated_at" | "first_published_at"
>;
export type PublicProfile = Omit<Profile, "id">;

export function propertyVatIncluded(
  property: Pick<PublicProperty, "website_copy">,
): boolean | null {
  const value = property.website_copy?.vatIncluded;
  return typeof value === "boolean" ? value : null;
}

export function propertyVatLabel(
  property: Pick<PublicProperty, "website_copy">,
): string | null {
  const value = propertyVatIncluded(property);
  return value === null ? null : value ? "TVA inclus" : "+ TVA";
}

export function propertyColorScheme(
  property: Pick<PublicProperty, "website_copy">,
): PropertyColorScheme {
  return property.website_copy?.colorScheme === "dark" ? "dark" : "light";
}

const platformPageSlugs = new Set([
  ...platformRedirects.map(([, destination]) => destination.split("/")[1]),
  "agentie-imobiliara",
]);
const reservedAddressError =
  "Introdu adresa completă a proprietății, inclusiv strada și numărul.";

export const propertyTypeOptions = [
  "Condo",
  "Studio",
  "House",
  "Penthouse",
] as const;

export function propertyTypeLabel(type: string): string {
  return (
    (
      {
        Condo: "Apartament",
        Studio: "Garsonieră",
        House: "Casă",
        "Town House": "Casă",
        Penthouse: "Penthouse",
        Land: "Teren",
      } as Record<string, string>
    )[type] || type
  );
}

export function hasLandArea(type: Property["type"]) {
  return type === "House" || type === "Town House";
}

export function hasUnitFloor(type: Property["type"]) {
  return type === "Condo" || type === "Studio" || type === "Penthouse";
}

export function buildingFloorLimit(property: Property, saved?: Property) {
  if (
    saved &&
    property.floor === saved.floor &&
    property.total_floors === saved.total_floors
  )
    return Math.max(MAX_BUILDING_FLOORS, saved.total_floors ?? 0);
  return MAX_BUILDING_FLOORS;
}

export function propertyFloorLabel(floor: number) {
  if (floor === -1) return "Demisol";
  if (floor === 0) return "Parter";
  return String(floor);
}

export function propertyExtraDetail(
  property: Pick<
    PublicProperty,
    "type" | "land_area" | "floor" | "total_floors"
  >,
) {
  if (hasLandArea(property.type) && property.land_area != null)
    return {
      label: "Suprafață teren",
      value: `${property.land_area.toLocaleString(locale)} m²`,
    };
  const { floor, total_floors } = property;
  if (hasUnitFloor(property.type) && floor != null && total_floors != null)
    return {
      label: "Etaj",
      value:
        total_floors === 0
          ? propertyFloorLabel(floor)
          : `${propertyFloorLabel(floor)} din ${total_floors}`,
    };
  return null;
}

export const templates = [
  {
    id: "editorial" as const,
    name: "The Editorial",
    tag: "CALD ȘI PRIMITOR",
    description:
      "Fotografii cinematografice și o invitație personală. O locuință de care să te îndrăgostești.",
    color: "#e9eee5",
  },
  {
    id: "minimal" as const,
    name: "The Heritage",
    tag: "PERSONALITATE ȘI FARMEC",
    description:
      "O atmosferă caldă. O deschidere captivantă, un album de fotografii și loc pentru un nou început.",
    color: "#f5f2e7",
  },
  {
    id: "panorama" as const,
    name: "The Atelier",
    tag: "O NOUĂ PERSPECTIVĂ",
    description:
      "O galerie de deschidere și detalii atent alese. O invitație la o nouă perspectivă.",
    color: "#e9e5dc",
  },
];

export function slugify(value: string): string {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 65) || "property"
  );
}

export function createProperty(ownerId: string): Property {
  const id = crypto.randomUUID();
  return {
    id,
    owner_id: ownerId,
    slug: `property-${id}`,
    title: "",
    description: "",
    location: "",
    price: 0,
    currency: defaultCurrency,
    transaction: "sale",
    type: "Condo",
    area: 0,
    area_unit: defaultAreaUnit,
    bedrooms: 1,
    bathrooms: 1,
    amenities: [],
    images: [],
    template: "editorial",
    status: "draft",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export function profileErrors(profile: Profile): string[] {
  const errors: string[] = [];
  if (profile.name.trim().length < 2) errors.push("Adaugă numele complet.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email))
    errors.push("Adaugă o adresă de e-mail validă.");
  if (profile.phone.replace(/\D/g, "").length < 8)
    errors.push("Adaugă un număr de telefon valid.");
  return errors;
}

export function isReservedPropertyAddress(location: string) {
  return platformPageSlugs.has(slugify(location));
}

export function publicationErrors(
  property: Property,
  profile: Profile,
): string[] {
  const errors = profileErrors(profile);
  if (property.title.trim().length < 5)
    errors.push("Titlul trebuie să conțină cel puțin 5 caractere.");
  if (!property.location.trim()) errors.push("Adaugă adresa proprietății.");
  if (platformPageSlugs.has(slugify(property.location)))
    errors.push(reservedAddressError);
  if (
    property.status === "draft" &&
    propertyAddressNeedsLocality(
      property.location,
      property.city,
      property.google_place_id,
    )
  )
    errors.push(propertyAddressLocalityMessage);
  if (property.description.trim().length < 30)
    errors.push("Adaugă o descriere de cel puțin 30 de caractere.");
  if (!Number.isFinite(property.price) || property.price <= 0)
    errors.push("Prețul trebuie să fie mai mare decât zero.");
  if (!Number.isFinite(property.area) || property.area <= 0)
    errors.push("Adaugă suprafața proprietății.");
  if (!property.images.length) errors.push("Adaugă cel puțin o fotografie.");
  return errors;
}

export function propertyRoomIssues(property: Property, saved?: Property) {
  const { bedrooms, bathrooms } = property;
  return {
    bedrooms:
      Number.isInteger(bedrooms) &&
      ((bedrooms >= 1 && bedrooms <= MAX_PROPERTY_BEDROOMS) ||
        (bedrooms === saved?.bedrooms && bedrooms >= 0 && bedrooms <= 100))
        ? null
        : `Alege un număr de dormitoare între 1 și ${MAX_PROPERTY_BEDROOMS}.`,
    bathrooms:
      (Number.isInteger(bathrooms) &&
        bathrooms >= 1 &&
        bathrooms <= MAX_PROPERTY_BATHROOMS) ||
      (bathrooms === saved?.bathrooms &&
        Number.isInteger(bathrooms * 2) &&
        bathrooms >= 0 &&
        bathrooms <= 100)
        ? null
        : `Alege un număr întreg de băi între 1 și ${MAX_PROPERTY_BATHROOMS}.`,
  };
}

export function propertyErrors(property: Property, saved?: Property): string[] {
  const errors: string[] = [];
  if (platformPageSlugs.has(slugify(property.location)))
    errors.push(reservedAddressError);
  if (
    property.city != null &&
    (!property.city.trim() || property.city.length > 80)
  )
    errors.push("Introdu o localitate validă.");
  if (
    !Number.isFinite(property.price) ||
    property.price < 0 ||
    property.price > 999999999999
  )
    errors.push("Introdu un preț valid, mai mare sau egal cu zero.");
  if (
    !Number.isFinite(property.area) ||
    property.area < 0 ||
    property.area > 999999999
  )
    errors.push("Introdu o suprafață validă, mai mare sau egală cu zero.");
  if (
    hasLandArea(property.type) &&
    property.land_area != null &&
    (!Number.isFinite(property.land_area) ||
      property.land_area <= 0 ||
      property.land_area > 999999999)
  )
    errors.push("Introdu o suprafață de teren validă, mai mare decât zero.");
  const { floor, total_floors } = property;
  if (hasUnitFloor(property.type) && (floor != null || total_floors != null)) {
    if (floor == null || total_floors == null)
      errors.push("Alege etajul și introdu numărul total de etaje.");
    else if (
      !Number.isInteger(total_floors) ||
      total_floors < 0 ||
      total_floors > buildingFloorLimit(property, saved)
    )
      errors.push(
        `Introdu un număr întreg de etaje între 0 și ${MAX_BUILDING_FLOORS}.`,
      );
    else if (!Number.isInteger(floor) || floor < -1 || floor > total_floors)
      errors.push("Etajul ales trebuie să existe în clădire.");
  }
  if (
    property.construction_year != null &&
    (!Number.isInteger(property.construction_year) ||
      property.construction_year < 1000 ||
      property.construction_year > 9999)
  )
    errors.push("Introdu un an de construcție din patru cifre.");
  const roomIssues = propertyRoomIssues(property, saved);
  if (roomIssues.bedrooms) errors.push(roomIssues.bedrooms);
  if (roomIssues.bathrooms) errors.push(roomIssues.bathrooms);
  if (
    property.title.length > 160 ||
    property.location.length > 200 ||
    property.description.length > 12000
  )
    errors.push("Titlul, adresa sau descrierea este prea lungă.");
  if (
    property.images.length > MAX_PROPERTY_PHOTOS ||
    property.amenities.length > 30
  )
    errors.push("Folosește maximum 40 de fotografii și 30 de dotări.");
  return errors;
}

export function formatPrice(
  p: Pick<Property, "price" | "currency" | "transaction">,
): string {
  return `${new Intl.NumberFormat(locale, { style: "currency", currency: p.currency, maximumFractionDigits: 0 }).format(p.price)}${p.transaction === "rent" ? " / lună" : ""}`;
}

export function publicPath(
  property: Pick<Property, "slug" | "address_slug">,
): string {
  return property.address_slug
    ? `/${property.address_slug}`
    : `/p/${property.slug}`;
}

export function safePhone(phone: string): string {
  return phone.replace(/[^+\d]/g, "");
}
