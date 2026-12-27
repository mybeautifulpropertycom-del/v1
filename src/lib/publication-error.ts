import { BillingError } from "./stripe-server";

export function publicationDatabaseError(
  operation:
    | "admin_publish_property"
    | "publish_property_photos"
    | "read_property_order"
    | "prepare_video_upgrade",
  error: { code?: string; message?: string } | null,
) {
  const code = error?.code ?? "";
  if (code === "P0403") {
    return new BillingError(
      "Publicarea înainte de confirmarea e-mailului necesită actualizarea Supabase.",
    );
  }
  if (code === "P0412") {
    return new BillingError(
      operation === "admin_publish_property"
        ? "Titularul contului trebuie să finalizeze înscrierea înainte de publicare."
        : "Finalizează înscrierea înainte de publicare.",
      403,
    );
  }

  const reference = crypto.randomUUID().slice(0, 8);
  const constraint = error?.message?.match(
    /violates (?:check|unique|foreign key) constraint "([a-z0-9_]{1,63})"/,
  )?.[1];
  console.warn(
    JSON.stringify({
      event: "property_publication_failed",
      operation,
      code: /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(code) ? code : undefined,
      constraint,
      reference,
    }),
  );

  const message =
    operation === "admin_publish_property" && code === "PGRST202"
      ? "Funcția de publicare pentru administrator lipsește din schema Supabase."
      : "Publicarea nu a putut fi confirmată. Încearcă din nou în câteva momente.";
  return new BillingError(`${message} Referință ${reference}.`);
}
