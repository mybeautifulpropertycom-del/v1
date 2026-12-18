import { propertyTypeLabel, type Property, type PublicProperty } from "./model";

export const storyFields = {
  heroLine: { label: "Subtitlu de deschidere", max: 90 },
  heroIntro: { label: "Introducere de deschidere", max: 240 },
  introTitle: { label: "Titlul introducerii", max: 90 },
  introAccent: { label: "Subtitlul introducerii", max: 90 },
  introBody: { label: "Textul introducerii", max: 800 },
  storyTitle: { label: "Titlul poveștii proprietății", max: 90 },
  storyAccent: { label: "Subtitlul poveștii proprietății", max: 90 },
  galleryTitle: { label: "Titlul galeriei", max: 90 },
  galleryAccent: { label: "Subtitlul galeriei", max: 90 },
  galleryBody: { label: "Introducerea galeriei", max: 300 },
  detailsTitle: { label: "Titlul dotărilor", max: 90 },
  detailsAccent: { label: "Subtitlul dotărilor", max: 90 },
  detailsBody: { label: "Introducerea dotărilor", max: 450 },
  settingTitle: { label: "Titlul locației", max: 90 },
  settingAccent: { label: "Subtitlul locației", max: 90 },
  settingBody: { label: "Introducerea locației", max: 450 },
  closingTitle: { label: "Titlul invitației", max: 90 },
  closingAccent: { label: "Subtitlul invitației", max: 90 },
  closingBody: { label: "Textul invitației", max: 300 },
} as const;
export type StoryField = keyof typeof storyFields;
export type StoryContent = Record<StoryField, string> & { captions: string[] };
export type StoryDraft = { description: string; content: StoryContent };
export type SavedPropertyStory = {
  version: 1 | 2;
  source: string;
  content: StoryContent;
  description?: string;
  generatedDescription?: true;
};
type Listing = Property | PublicProperty;

// Exact input snapshot for rejecting responses generated from outdated inputs.
// Saved editorial copy survives later changes to the property details.
export function propertyStorySource(p: Listing, version: 1 | 2 = 2): string {
  return JSON.stringify({
    title: p.title,
    description: p.description,
    location: p.location,
    type: p.type,
    transaction: p.transaction,
    price: p.price,
    currency: p.currency,
    area: p.area,
    area_unit: p.area_unit,
    bedrooms: p.bedrooms,
    bathrooms: p.bathrooms,
    amenities: p.amenities,
    images: p.images,
    ...(version === 2 && {
      construction_year: p.construction_year ?? null,
      land_area: p.land_area ?? null,
      floor: p.floor ?? null,
      total_floors: p.total_floors ?? null,
    }),
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
function validText(value: unknown, max: number, min = 1): value is string {
  return (
    typeof value === "string" &&
    value.trim().length >= min &&
    value.length <= max
  );
}
export function parseStoryContent(
  value: unknown,
  imageCount: number,
): StoryContent | null {
  if (!record(value)) return null;
  const result = {} as StoryContent;
  for (const key of Object.keys(storyFields) as StoryField[]) {
    // Preserve stories saved before these two optional sections were introduced.
    if (
      (key === "galleryBody" || key === "closingBody") &&
      value[key] === undefined
    ) {
      result[key] = "";
      continue;
    }
    const text = value[key];
    if ((key === "galleryBody" || key === "closingBody") && text === "") {
      result[key] = "";
      continue;
    }
    if (!validText(text, storyFields[key].max)) return null;
    result[key] = text.trim();
  }
  if (
    !Array.isArray(value.captions) ||
    value.captions.length !== imageCount ||
    !value.captions.every((caption) => validText(caption, 150))
  )
    return null;
  result.captions = value.captions.map((caption: string) => caption.trim());
  return result;
}
export function parseStoryDraft(
  value: unknown,
  imageCount: number,
): StoryDraft | null {
  if (!record(value) || !validText(value.description, 12000, 30)) return null;
  const content = parseStoryContent(value.content, imageCount);
  return content ? { description: value.description.trim(), content } : null;
}
export function savedPropertyStory(p: Listing): StoryContent | null {
  const saved = p.website_copy;
  if (!saved || (saved.version !== 1 && saved.version !== 2)) return null;
  // Copy is written once. Price, facts, template and photo changes do not discard
  // the agent's reviewed text. Captions follow their original photo URLs.
  const count = Array.isArray(saved.content?.captions)
    ? saved.content.captions.length
    : 0;
  const content = parseStoryContent(saved.content, count);
  if (!content) return null;
  let originalImages: unknown;
  try {
    originalImages = JSON.parse(saved.source || "{}").images;
  } catch {
    /* Older snapshots may be missing. */
  }
  const images: string[] =
    Array.isArray(originalImages) &&
    originalImages.every((image) => typeof image === "string")
      ? originalImages
      : [];
  return {
    ...content,
    captions: p.images.map((image) => {
      const index = images.indexOf(image);
      return (
        (index >= 0 ? content.captions[index] : undefined) ||
        p.title.trim().slice(0, 150) ||
        propertyTypeLabel(p.type)
      );
    }),
  };
}

export function hasWebsiteDescriptions(p: Listing): boolean {
  return Boolean(savedPropertyStory(p));
}

const lifestyleAmenities = {
  pool: /\bpiscin(?:a|e|ei|ele|elor)\b/,
  garden: /\bgradin(?:a|i|ii|ile|ilor)\b/,
  terrace: /\bteras(?:a|e|ei|ele|elor)\b/,
  balcony: /\b(?:balcon(?:ul|ului)?|balcoan(?:e|ele|elor))\b/,
  dressing: /\bdressing(?:ul|ului|uri|urile|urilor)?\b/,
};

function amenityText(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function confirmedLifestyleAmenities(p: Pick<Listing, "amenities">) {
  return p.amenities
    .map(amenityText)
    .filter((value) => !/\b(?:fara|nu)\b/.test(value));
}

export function groundedPropertyIntroduction(p: Listing, text: string) {
  const amenities = confirmedLifestyleAmenities(p);
  const normalized = amenityText(text);
  const missing = Object.values(lifestyleAmenities).some(
    (feature) =>
      feature.test(normalized) &&
      !amenities.some((value) => feature.test(value)),
  );
  return missing ? propertyLifestyleIntroduction(p) : text;
}

// A factual three-sentence description when AI is unavailable. Use confirmed
// structured fields only; never import a location or amenity from an example.
export function propertyLifestyleIntroduction(p: Listing): string {
  const type = propertyTypeLabel(p.type).toLocaleLowerCase("ro-RO");
  const location = p.location
    .trim()
    .replace(/\bstr\.\s*/giu, "Strada ")
    .replace(/\b(?:sos|șos|şos)\.\s*/giu, "Șoseaua ")
    .replace(/\b(?:bd|bld)\.\s*/giu, "Bulevardul ")
    .replace(/\bnr\.\s*/giu, "numărul ")
    .replace(/[.!?]+$/, "");
  const first = `${propertyTypeLabel(p.type)} ${p.transaction === "rent" ? "de închiriat" : "de vânzare"}${location ? ` în ${location}` : ""}.`;
  const size =
    p.area > 0
      ? `o suprafață de ${p.area.toLocaleString("ro-RO", { maximumFractionDigits: 2 })} ${p.area_unit === "sqft" ? "sq ft" : "m²"}`
      : "detaliile prezentate în anunț";
  const rooms =
    p.type === "Land"
      ? ""
      : [
          p.bedrooms > 0
            ? `${p.bedrooms} ${p.bedrooms === 1 ? "dormitor" : "dormitoare"}`
            : "",
          p.bathrooms > 0
            ? `${p.bathrooms.toLocaleString("ro-RO")} ${p.bathrooms === 1 ? "baie" : "băi"}`
            : "",
        ]
          .filter(Boolean)
          .join(" și ");
  const second = `Proprietatea are ${size}${rooms ? `, cu ${rooms}` : ""}.`;
  const features = p.amenities
    .slice(0, 3)
    .map((value) => value.trim().replace(/[.!?]+$/, ""))
    .filter(Boolean);
  const third = features.length
    ? `Printre dotările menționate se numără ${features.join(", ")}.`
    : `Fotografiile și detaliile din anunț oferă o primă privire asupra ${type === "teren" ? "terenului" : "proprietății"}.`;
  return [first, second, third].join(" ");
}

// Factual copy works before AI is configured. It never claims to have inspected a photograph.
export function propertyStory(
  p: Listing,
): StoryContent & { storyBody: string } {
  const saved = savedPropertyStory(p);
  if (saved) {
    return {
      ...saved,
      // Remove the old automatic labels without changing custom gallery copy.
      galleryAccent: /^\d+ photographs\. A closer look\.$/.test(
        saved.galleryAccent,
      )
        ? "O altă perspectivă."
        : saved.galleryAccent,
      captions: saved.captions.map((caption, index) =>
        caption === `${p.title || p.type} · Photograph ${index + 1}`
          ? p.title || propertyTypeLabel(p.type)
          : caption,
      ),
      storyBody:
        p.website_copy?.description?.trim() ||
        p.description.trim() ||
        propertyLifestyleIntroduction(p),
    };
  }
  const location = p.location.trim() || "locația aleasă";
  const size = `${p.area.toLocaleString("ro-RO")} ${p.area_unit === "sqm" ? "m²" : "sq ft"}`;
  const rooms =
    p.type === "Land"
      ? "Teren"
      : `${p.bedrooms} dormitoare · ${p.bathrooms} băi`;
  const features = p.amenities.slice(0, 3).join(" · ");
  return {
    storyBody:
      (!p.website_copy?.generatedDescription && p.description.trim()
        ? p.description
        : "") || propertyLifestyleIntroduction(p),
    heroLine:
      p.transaction === "rent"
        ? "Următoarea ta adresă."
        : "Următorul tău capitol.",
    heroIntro: `${rooms}${p.area > 0 ? ` · ${size}` : ""}\n${location}`,
    introTitle:
      p.type === "Land" ? "Loc pentru planurile tale." : "Spațiu pentru acasă.",
    introAccent: "Un loc al tău.",
    introBody: propertyLifestyleIntroduction(p),
    storyTitle: "O privire mai atentă.",
    storyAccent:
      p.transaction === "rent"
        ? "Un loc în care să te simți acasă."
        : "Un nou început.",
    galleryTitle: `Descoperă proprietatea.`,
    galleryAccent: "O altă perspectivă.",
    galleryBody: `Descoperă fotografiile proprietății. Programează o vizionare pentru a vedea detaliile personal.`,
    detailsTitle: p.amenities[0] || `Descoperă detaliile.`,
    detailsAccent: "Detalii atent alese.",
    detailsBody:
      features ||
      `${rooms}${p.area > 0 ? `, pe o suprafață de ${size}.` : "."}`,
    settingTitle: "Împrejurimi.",
    settingAccent: "Descoperă zona.",
    settingBody: `Proprietatea se află în ${location}. Contactează agentul pentru detalii și o vizionare.`,
    closingTitle: "Vino să descoperi.",
    closingAccent: "Programează o vizionare.",
    closingBody: `Descoperă personal această proprietate din ${location}. Programează o vizionare cu agentul.`,
    captions: p.images.map(
      () => p.title.trim().slice(0, 150) || propertyTypeLabel(p.type),
    ),
  };
}

// A compact accent for Atelier: prefer the property's prepared copy, then
// confirmed amenities. Never infer a view, terrace, or other feature from its type.
export function propertyOpeningAccent(p: Listing, prepared: string): string {
  const clean = prepared.trim();
  if (
    clean.split(/\s+/).length === 3 &&
    !/^(?:your next (?:chapter|address)|următorul tău capitol|următoarea ta adresă)\.?$/i.test(
      clean,
    )
  )
    return clean;

  const features: Record<string, string> = {
    "grădină privată": "Cu grădină privată",
    piscină: "Piscină pentru relaxare",
    "terasă exterioară": "Terasa ta exterioară",
    "bucătărie exterioară": "Bucătărie în aer liber",
    "garaj pentru două mașini": "Loc de parcare",
    "loc de parcare": "Loc de parcare",
    "bucătărie cu insulă": "Bucătărie cu insulă",
    dressing: "Dressing pentru garderobă",
    "vedere spre oraș": "Vedere spre oraș",
    "vedere spre mare": "Vedere spre mare",
    șemineu: "În jurul șemineului",
    "private garden": "Cu grădină privată",
    "swimming pool": "Piscină pentru relaxare",
    "outdoor terrace": "Terasa ta exterioară",
    "outdoor kitchen": "Bucătărie în aer liber",
    "two-car garage": "Loc de parcare",
    "island kitchen": "Bucătărie cu insulă",
    "walk-in closet": "Dressing pentru garderobă",
    "city views": "Vedere spre oraș",
    "sea view": "Vedere spre mare",
    fireplace: "În jurul șemineului",
  };
  for (const amenity of p.amenities) {
    const key = amenity.trim().toLowerCase();
    if (Object.hasOwn(features, key)) return features[key];
  }
  const homes: Record<Listing["type"], string> = {
    Condo: "Apartamentul tău viitor",
    Studio: "Garsoniera ta viitoare",
    House: "Viitoarea ta casă",
    "Town House": "Casă în ansamblu",
    Penthouse: "Penthouse pentru tine",
    Land: "Teren pentru planuri",
  };
  return homes[p.type];
}

export type WebsiteCopyField = StoryField | "storyBody";

export function propertyIntroductionField(
  p: Listing,
): "introBody" | "storyBody" {
  // Preserve introductions already written or edited in Panorama and Minimal.
  return p.website_copy?.version === 1 &&
    savedPropertyStory(p) &&
    (validText(p.website_copy.description, 12000) || p.description.trim())
    ? "storyBody"
    : "introBody";
}

function withPublicationDescription(
  property: Property,
  description: string,
): Property {
  const notes = property.description.trim();
  if (notes.length >= 30) return property;
  return {
    ...property,
    description: [notes, description].filter(Boolean).join("\n\n"),
  };
}

export function applyPropertyStory(
  property: Property,
  draft: StoryDraft,
  source: string,
): Property {
  if (source !== propertyStorySource(property))
    throw new Error(
      "Proprietatea s-a modificat în timpul pregătirii site-ului. Salvează modificările și încearcă din nou.",
    );
  if (hasWebsiteDescriptions(property)) return property;
  // Preserve useful notes. The prepared text supplies the publication minimum
  // for listings created without the old notes field.
  const generatedDescription =
    property.website_copy?.generatedDescription || !property.description.trim();
  const next = generatedDescription
    ? { ...property, description: draft.description }
    : withPublicationDescription(property, draft.description);
  return {
    ...next,
    website_copy: {
      ...property.website_copy,
      version: 2,
      source: propertyStorySource(next),
      description: draft.description,
      content: draft.content,
      ...(property.website_copy?.colorScheme && {
        colorScheme: property.website_copy.colorScheme,
      }),
      ...(generatedDescription && { generatedDescription: true }),
    },
  };
}

export function applyFallbackPropertyStory(property: Property): Property {
  const { storyBody, ...content } = propertyStory(property);
  const description =
    storyBody.trim().length >= 30
      ? storyBody
      : propertyLifestyleIntroduction(property);
  return applyPropertyStory(
    property,
    { description, content },
    propertyStorySource(property),
  );
}

export function editWebsiteCopy(
  property: Property,
  field: WebsiteCopyField,
  value: string,
): Property {
  const { storyBody, ...content } = propertyStory(property);
  const max = field === "storyBody" ? 12000 : storyFields[field].max;
  if (!value.trim() || value.length > max)
    throw new Error(
      `Folosește între 1 și ${max} de caractere pentru această secțiune.`,
    );
  const next = withPublicationDescription(
    property,
    storyBody.trim().length >= 30
      ? storyBody
      : propertyLifestyleIntroduction(property),
  );
  const version =
    property.website_copy?.version === 1 && savedPropertyStory(property)
      ? 1
      : 2;
  return {
    ...next,
    website_copy: {
      ...property.website_copy,
      version,
      source: propertyStorySource(next, version),
      description: field === "storyBody" ? value.trim() : storyBody,
      content:
        field === "storyBody" ? content : { ...content, [field]: value.trim() },
      ...(property.website_copy?.colorScheme && {
        colorScheme: property.website_copy.colorScheme,
      }),
      ...((property.website_copy?.generatedDescription ||
        !property.description.trim()) && {
        generatedDescription: true,
      }),
    },
  };
}

export function applyPropertyIntroduction(
  property: Property,
  introBody: string,
  source: string,
): Property {
  if (source !== propertyStorySource(property))
    throw new Error(
      "Detaliile proprietății s-au schimbat. Salvează-le și încearcă din nou.",
    );
  const next = editWebsiteCopy(property, "introBody", introBody);
  return {
    ...next,
    website_copy: {
      ...next.website_copy!,
      version: 2,
      source: propertyStorySource(next),
    },
  };
}
