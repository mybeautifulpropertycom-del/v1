import {
  adminFailure,
  managedOwner,
  managedProfile,
  platformAdmin,
} from "@/lib/platform-admin";
import { promotionColumns } from "@/lib/promotion-server";
import { billingJson } from "@/lib/stripe-server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { user, admin } = await platformAdmin(request);
    const owner = managedOwner(
      new URL(request.url).searchParams.get("owner"),
      user.id,
    );
    await managedProfile(admin, owner);
    const { data: orders, error } = await admin
      .from("promotion_orders")
      .select(promotionColumns)
      .eq("owner_id", owner)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    return billingJson({ orders });
  } catch (error) {
    return adminFailure(error);
  }
}
