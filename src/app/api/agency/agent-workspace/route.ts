import { managedOwner, managedProfile } from "@/lib/platform-admin";
import {
  BillingError,
  billingDatabase,
  billingJson,
  billingUser,
} from "@/lib/stripe-server";
import type { AgencyTeam } from "@/lib/white-label";

export async function GET(request: Request) {
  try {
    const { user, db } = await billingUser(request);
    const params = new URL(request.url).searchParams;
    const owner = managedOwner(params.get("agent"), user.id);
    const section = params.get("section");
    if (section !== "properties" && section !== "inquiries")
      throw new BillingError("Alege o secțiune a contului.", 400);
    const offset = Number(params.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000)
      throw new BillingError("Pagina selectată nu este disponibilă.", 400);

    async function checkMembership() {
      // This RPC authorizes the signed-in agency owner in the database.
      const { data, error } = await db.rpc("white_label_team");
      if (error?.code === "42501")
        throw new BillingError(
          "Este necesar accesul de administrator al agenției.",
          403,
        );
      if (error) throw error;
      const member = (data as AgencyTeam | null)?.members.find(
        ({ id }) => id === owner,
      );
      if (!member)
        throw new BillingError(
          "Agentul selectat nu este disponibil în echipa ta.",
          404,
        );
      return member;
    }

    await checkMembership();
    const admin = billingDatabase();
    await managedProfile(admin, owner);
    const limit = 200;
    const result =
      section === "inquiries"
        ? await admin
            .from("inquiries")
            .select(
              "id,property_id,name,email,phone,message,created_at,read_at,crm_stage,viewing_requested_on,viewing_scheduled_on,viewing_scheduled_time,is_demo,crm_removed_at",
            )
            .eq("owner_id", owner)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(offset, offset + limit - 1)
        : await admin
            .from("properties")
            .select(
              "id,slug,address_slug,title,location,price,currency,transaction,type,area,area_unit,bedrooms,bathrooms,images,template,status",
            )
            .eq("owner_id", owner)
            .order("created_at", { ascending: false })
            .order("id")
            .range(offset, offset + limit - 1);
    if (result.error) throw result.error;
    const canManageProperties =
      section === "properties" &&
      (
        await db.rpc("white_label_manage_property", {
          p_agent: owner,
          p_id: null,
          p_action: "check",
        })
      ).data === true;
    // Discard the result if membership was revoked while reading the data.
    const member = await checkMembership();
    return billingJson({ member, [section]: result.data, canManageProperties });
  } catch (error) {
    if (error instanceof BillingError)
      return billingJson({ error: error.message }, error.status);
    return billingJson(
      { error: "Datele agentului nu au putut fi încărcate." },
      503,
    );
  }
}
