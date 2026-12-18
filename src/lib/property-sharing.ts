import {
  publicPath,
  propertyTypeLabel,
  type Property,
  type PublicProperty,
  type PublicProfile,
} from "./model";
import { siteUrl } from "./seo";

export type PropertyPostContact = Pick<
  PublicProfile,
  "name" | "agency" | "phone"
>;
const photosHeading = "Fotografii și toate detaliile proprietății:";

function postContact(profile?: PropertyPostContact) {
  if (!profile) return "";
  const clean = (value: string) => value.trim().replace(/\s+/g, " ");
  const name = clean(profile.name);
  const agency = clean(profile.agency);
  const phone = clean(profile.phone);
  const lines = [
    name,
    agency,
    phone ? `Telefon / WhatsApp: ${phone}` : "",
  ].filter(Boolean);
  return lines.length ? ["Contact:", ...lines].join("\n") : "";
}

export function propertyShareDraftSource(
  property: Property | PublicProperty,
  profile?: PropertyPostContact,
) {
  return JSON.stringify([propertyShareSource(property), postContact(profile)]);
}

// Profile details are already loaded for the property's owner. Append them
// locally after the AI introduction, without sending contact data to the model.
export function withPropertyPostContact(
  text: string,
  profile?: PropertyPostContact,
) {
  const contact = postContact(profile);
  if (!contact) return text;
  const footer = `\n\n${photosHeading}\n`;
  const index = text.lastIndexOf(footer);
  if (index < 0 || text.includes(`\n\n${contact}\n\n`)) return text;
  return `${text.slice(0, index)}\n\n${contact}${text.slice(index)}`;
}

export function propertyShareLinks(property: Property | PublicProperty) {
  if (property.status !== "published") return null;
  const url = siteUrl(publicPath(property));
  return {
    url,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    x: `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(property.title)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
    email: `mailto:?subject=${encodeURIComponent(property.title)}&body=${encodeURIComponent(`${property.title}\n${property.location}\n\n${url}`)}`,
    print: `/p/${encodeURIComponent(property.slug)}/tiparire`,
  };
}

export function propertyShareSource(property: Property | PublicProperty) {
  return JSON.stringify({
    // Rental posts now explicitly include the monthly period in their price.
    version: property.transaction === "rent" ? 2 : 1,
    url: propertyShareLinks(property)?.url,
    title: property.title,
    description: property.description,
    location: property.location,
    type: property.type,
    transaction: property.transaction,
    price: property.price,
    currency: property.currency,
    area: property.area,
    area_unit: property.area_unit,
    bedrooms: property.bedrooms,
    bathrooms: property.bathrooms,
    amenities: property.amenities,
    images: property.images,
  });
}

// Facts and the canonical link are assembled by the app, never by the model.
export function propertyGroupPost(
  property: Property | PublicProperty,
  introduction = "",
  profile?: PropertyPostContact,
) {
  const links = propertyShareLinks(property);
  if (!links) return "";
  const number = (value: number) =>
    new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 2 }).format(value);
  const details = [
    `${number(property.area)} ${property.area_unit === "sqft" ? "ft²" : "m²"}`,
    ...(property.bedrooms > 0 && property.type !== "Land"
      ? [
          `${property.bedrooms} ${property.bedrooms === 1 ? "dormitor" : "dormitoare"}`,
        ]
      : []),
    ...(property.bathrooms > 0 && property.type !== "Land"
      ? [
          `${number(property.bathrooms)} ${property.bathrooms === 1 ? "baie" : "băi"}`,
        ]
      : []),
  ].join(" · ");
  const text = [
    property.title,
    `${property.transaction === "rent" ? "De închiriat" : "De vânzare"} · ${propertyTypeLabel(property.type)}`,
    property.location,
    "",
    ...(introduction.trim() ? [introduction.trim(), ""] : []),
    details,
    `Preț: ${number(property.price)} ${property.currency}${property.transaction === "rent" ? " / lună" : ""}`,
    ...(property.amenities.length
      ? [`Dotări: ${property.amenities.slice(0, 8).join(", ")}`]
      : []),
    "",
    photosHeading,
    links.url,
  ].join("\n");
  return withPropertyPostContact(text, profile);
}
