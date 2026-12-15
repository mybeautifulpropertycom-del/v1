import { BillingError, UUID, type billingUser } from "./stripe-server";
import type { AgencyProperty } from "./agency-agent-workspace";
import type { Profile, Property } from "./model";

type Session = Awaited<ReturnType<typeof billingUser>>;

export async function publicationContext(
  { user, db }: Session,
  propertyId: string,
  requestedOwner?: unknown,
): Promise<{ ownerId: string; property: Property | null; profile?: Profile }> {
  if (requestedOwner == null || requestedOwner === user.id) {
    const { data, error } = await db
      .from("properties")
      .select("*")
      .eq("id", propertyId)
      .eq("owner_id", user.id)
      .maybeSingle();
    if (error && error.code !== "PGRST116") throw error;
    return { ownerId: user.id, property: data as Property | null };
  }
  if (typeof requestedOwner !== "string" || !UUID.test(requestedOwner))
    throw new BillingError("Agentul selectat nu este disponibil.", 400);
  // The signed-in client's RPC checks agency ownership and current membership.
  const { data, error } = await db.rpc("white_label_manage_property", {
    p_agent: requestedOwner,
    p_id: propertyId,
    p_action: "read",
  });
  const detail = data as AgencyProperty | null;
  if (
    error ||
    detail?.property?.id !== propertyId ||
    detail?.property?.owner_id !== requestedOwner ||
    detail?.profile?.id !== requestedOwner
  )
    throw new BillingError(
      "Nu ai acces la publicarea acestei proprietăți.",
      403,
    );
  return {
    ownerId: requestedOwner,
    property: detail.property,
    profile: detail.profile,
  };
}
