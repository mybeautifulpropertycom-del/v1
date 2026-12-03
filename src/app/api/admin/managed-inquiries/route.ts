import {
  adminFailure,
  managedBody,
  managedOwner,
  managedProfile,
  platformAdmin,
  requireManagedResult,
} from "@/lib/platform-admin";
import { inquiryStages } from "@/lib/inquiry-crm";
import { BillingError, billingJson, UUID } from "@/lib/stripe-server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { user, admin } = await platformAdmin(request);
    const params = new URL(request.url).searchParams;
    const owner = managedOwner(params.get("owner"), user.id);
    await managedProfile(admin, owner);
    if (params.get("unread") === "1") {
      const { count, error } = await admin
        .from("inquiries")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", owner)
        .is("read_at", null);
      if (error) throw error;
      return billingJson({ count: count ?? 0 });
    }
    const offset = Math.min(
      1_000_000,
      Math.max(0, Math.floor(Number(params.get("offset")) || 0)),
    );
    const limit = Math.min(
      200,
      Math.max(1, Math.floor(Number(params.get("limit")) || 100)),
    );
    const { data: inquiries, error } = await admin
      .from("inquiries")
      .select(
        "id,property_id,name,email,phone,message,created_at,read_at,crm_stage,viewing_requested_on,viewing_scheduled_on,viewing_scheduled_time,is_demo,crm_removed_at",
      )
      .eq("owner_id", owner)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    return billingJson({ inquiries });
  } catch (error) {
    return adminFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user, admin } = await platformAdmin(request);
    const body = await managedBody(request);
    const owner = managedOwner(body?.owner, user.id);
    if (
      typeof body?.id !== "string" ||
      !UUID.test(body.id) ||
      !["read", "delete", "move", "schedule", "remove_crm"].includes(
        body.action,
      ) ||
      (body.action === "move" &&
        !inquiryStages.some(({ id }) => id === body.stage)) ||
      (body.action === "schedule" &&
        (typeof body.day !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(body.day) ||
          typeof body.time !== "string" ||
          !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(body.time)))
    )
      throw new BillingError(
        "Verifică acțiunea și solicitarea selectată.",
        400,
      );
    const { data: inquiry, error } = await admin.rpc(
      "admin_change_managed_inquiry",
      {
        p_actor: user.id,
        p_owner: owner,
        p_inquiry: body.id,
        p_action: body.action,
        ...(body.action === "move" ? { p_stage: body.stage } : {}),
        ...(body.action === "schedule"
          ? { p_day: body.day, p_time: body.time }
          : {}),
      },
    );
    requireManagedResult(error);
    return billingJson({ inquiry });
  } catch (error) {
    return adminFailure(error);
  }
}
