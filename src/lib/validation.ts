import { validViewingDate, viewingDateLabel } from "./viewing-date";

type Inquiry = {
  slug: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  preferredDate: string | null;
};
export function validateInquiry(
  input: unknown,
): { ok: true; value: Inquiry } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input))
    return { ok: false, error: "Mesaj nevalid." };
  const value = input as Record<string, unknown>;
  if (value.website)
    return { ok: false, error: "Lasă câmpul pentru site gol." };
  for (const key of ["slug", "name", "phone"])
    if (typeof value[key] !== "string")
      return { ok: false, error: "Completează formularul de contact." };
  const hasEmail = typeof value.email === "string";
  if (value.email !== undefined && !hasEmail)
    return { ok: false, error: "Verifică adresa de e-mail." };
  const hasViewingDate = value.preferredDate !== undefined;
  if (!hasEmail && !hasViewingDate)
    return { ok: false, error: "Completează formularul de contact." };
  if (value.message !== undefined && typeof value.message !== "string")
    return { ok: false, error: "Verifică mesajul." };
  const result: Inquiry = {
    slug: (value.slug as string).trim(),
    name: (value.name as string).trim(),
    email: (typeof value.email === "string" ? value.email : "")
      .trim()
      .toLowerCase(),
    phone: (value.phone as string).trim(),
    message: ((value.message as string | undefined) ?? "").trim(),
    preferredDate: null,
  };
  if (hasViewingDate) {
    if (!validViewingDate(value.preferredDate))
      return {
        ok: false,
        error: "Alege o dată validă în următorul an.",
      };
    if (
      result.phone.replace(/\D/g, "").length < 8 ||
      result.message.length > 1600
    )
      return {
        ok: false,
        error:
          "Adaugă un număr de telefon și limitează mesajul la 1.600 de caractere.",
      };
    result.preferredDate = value.preferredDate;
    result.message = `Cerere de vizionare\nData preferată: ${viewingDateLabel(value.preferredDate)} (${value.preferredDate})\nOra și disponibilitatea vor fi confirmate de agent.${result.message ? `\n\n${result.message}` : ""}`;
  }
  // Keep optional contact requests compatible with the inbox's non-empty
  // message constraint, without attributing a written message to the visitor.
  if (!result.message) result.message = "Nu a fost completat niciun mesaj.";
  if (
    !/^[a-z0-9-]{1,110}$/.test(result.slug) ||
    result.name.length < 2 ||
    result.name.length > 100 ||
    result.email.length > 254 ||
    ((!hasViewingDate || result.email !== "") &&
      !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(result.email)) ||
    result.phone.length > 30 ||
    result.message.length < 10 ||
    result.message.length > 2000
  )
    return {
      ok: false,
      error: "Verifică numele, datele de contact și mesajul trimis.",
    };
  return { ok: true, value: result };
}
