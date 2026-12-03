import { adminFailure, platformAdmin } from "@/lib/platform-admin";
import { slugify } from "@/lib/model";
import {
  BillingError,
  billingJson,
  readLimitedBody,
  UUID,
} from "@/lib/stripe-server";

export const runtime = "nodejs";

function managedOwner(value: unknown, actor: string) {
  if (
    typeof value !== "string" ||
    !UUID.test(value) ||
    value.toLowerCase() === actor
  )
    throw new BillingError("Alege un cont de agent sau proprietar.", 400);
  return value.toLowerCase();
}

export async function GET(request: Request) {
  try {
    const { user, admin } = await platformAdmin(request);
    const params = new URL(request.url).searchParams;
    const owner = managedOwner(params.get("owner"), user.id);
    const id = params.get("property");
    if (id !== null && !UUID.test(id))
      throw new BillingError("Alege o proprietate.", 400);
    const [profile, cleanup] = await Promise.all([
      admin.from("profiles").select("*").eq("id", owner).maybeSingle(),
      admin
        .from("account_cleanup_jobs")
        .select("id")
        .eq("kind", "account")
        .eq("owner_id", owner)
        .limit(1)
        .maybeSingle(),
    ]);
    if (profile.error || cleanup.error) throw new Error("Account unavailable");
    if (!profile.data || cleanup.data)
      throw new BillingError("Contul selectat nu mai este disponibil.", 404);
    const query = admin.from("properties").select("*").eq("owner_id", owner);
    if (id) {
      const { data, error } = await query.eq("id", id).maybeSingle();
      if (error) throw error;
      if (!data)
        throw new BillingError(
          "Proprietatea nu mai este disponibilă în acest cont.",
          404,
        );
      return billingJson({ property: data });
    }
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .order("id");
    if (error) throw error;
    return billingJson({ profile: profile.data, properties: data });
  } catch (error) {
    return adminFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user, admin } = await platformAdmin(request);
    let body;
    try {
      body = JSON.parse(await readLimitedBody(request, 180_000));
    } catch (error) {
      if (error instanceof BillingError) throw error;
      throw new BillingError("Datele proprietății sunt invalide.", 400);
    }
    const owner = managedOwner(body?.owner, user.id);
    const fields = body?.property;
    const updatedAt = body?.expectedUpdatedAt ?? null;
    if (
      typeof fields?.id !== "string" ||
      !UUID.test(fields.id) ||
      typeof fields.title !== "string" ||
      (updatedAt !== null &&
        (typeof updatedAt !== "string" ||
          !Number.isFinite(Date.parse(updatedAt))))
    ) {
      throw new BillingError("Datele proprietății sunt invalide.", 400);
    }
    const { data, error } = await admin.rpc("admin_save_managed_property", {
      p_actor: user.id,
      p_owner: owner,
      p_fields: {
        ...fields,
        slug: `${slugify(fields.title)}-${fields.id.toLowerCase()}`,
      },
      p_expected_updated_at: updatedAt,
    });
    if (error?.code === "42501")
      throw new BillingError("Este necesar accesul de administrator.", 403);
    if (error?.code === "P0404")
      throw new BillingError("Contul selectat nu mai este disponibil.", 404);
    if (error?.code === "P0409")
      throw new BillingError(
        "Proprietatea s-a modificat sau a fost ștearsă. Reîncarcă pagina înainte de a salva.",
        409,
      );
    if (error?.code === "PGRST202" || error?.code === "42883")
      throw new BillingError(
        "Aplică actualizarea pentru administrarea proprietăților în Supabase.",
        503,
      );
    if (
      error?.code?.startsWith("22") ||
      error?.code?.startsWith("23") ||
      error?.code === "P0001"
    )
      throw new BillingError(
        "Datele nu au putut fi salvate. Verifică detaliile proprietății și profilul de contact.",
        400,
      );
    if (error || !data) throw error ?? new Error("Property was not saved");
    return billingJson({ property: data });
  } catch (error) {
    return adminFailure(error);
  }
}
