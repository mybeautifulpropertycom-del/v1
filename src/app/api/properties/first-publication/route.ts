import {
  billingDatabase,
  billingFailure,
  billingJson,
  billingUser,
  BillingError,
  UUID,
} from "@/lib/stripe-server";

export async function GET(request: Request) {
  try {
    const propertyId = new URL(request.url).searchParams.get("propertyId");
    if (!propertyId || !UUID.test(propertyId))
      throw new BillingError("Alege o proprietate.", 400);

    const { user, db } = await billingUser(request);
    const [{ data: first, error }, { data: deleted, error: deletedError }] =
      await Promise.all([
        db
          .from("properties")
          .select("id,status")
          .eq("owner_id", user.id)
          .not("first_published_at", "is", null)
          .order("first_published_at")
          .order("id")
          .limit(1)
          .maybeSingle(),
        // Completed orders retain their publication history after a listing is deleted.
        billingDatabase()
          .from("property_orders")
          .select("id")
          .eq("owner_id", user.id)
          .is("property_id", null)
          .not("publication_completed_at", "is", null)
          .limit(1)
          .maybeSingle(),
      ]);
    if (error || deletedError)
      throw new BillingError("Istoricul publicării nu a putut fi verificat.");

    return billingJson({
      firstPublication:
        first?.id === propertyId && first.status === "published" && !deleted,
    });
  } catch (error) {
    return billingFailure(error);
  }
}
