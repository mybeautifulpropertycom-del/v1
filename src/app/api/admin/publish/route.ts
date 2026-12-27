import { publishPropertyPhotos } from "@/lib/free-photo-publication";
import { videoEnabled } from "@/lib/video-service";
import { after } from "next/server";
import { leadEmailConfiguration } from "@/lib/lead-notifications";
import { wakePublicationEmailWorker } from "@/lib/publication-emails";
import { platformAdmin, adminFailure } from "@/lib/platform-admin";
import {
  billingJson,
  BillingError,
  readLimitedBody,
  UUID,
  stripeClient,
  stripeConfiguration,
  selectedPublicationPackage,
} from "@/lib/stripe-server";
import { publicationPackages } from "@/lib/publication-packages";
import { publicationErrors, type Property, type Profile } from "@/lib/model";
import { recordLiveSession } from "@/lib/stripe-live";
import { wakeVideoWorker } from "@/lib/higgsfield-worker";
import { publicationDatabaseError } from "@/lib/publication-error";
import {
  socialPublicationConfiguration,
  wakeSocialPublicationWorker,
} from "@/lib/social-publications";
export const runtime = "nodejs";
export const maxDuration = 180;
export async function POST(request: Request) {
  try {
    const { user, admin } = await platformAdmin(request);
    let body;
    try {
      body = JSON.parse(await readLimitedBody(request, 2048));
    } catch {
      throw new BillingError("Alege o proprietate salvată.", 400);
    }
    const id = body?.propertyId;
    const offer =
      publicationPackages[selectedPublicationPackage(body?.package)];
    if (typeof id !== "string" || !UUID.test(id))
      throw new BillingError("Alege o proprietate salvată.", 400);
    const owner = body?.ownerId;
    if (owner !== undefined && (typeof owner !== "string" || !UUID.test(owner)))
      throw new BillingError("Alege contul proprietății.", 400);
    const reason =
      typeof body.reason === "string"
        ? body.reason.trim()
        : "Administrator publication";
    if (!reason || reason.length > 500)
      throw new BillingError("Add a reason of up to 500 characters.", 400);
    let query = admin.from("properties").select("*").eq("id", id);
    if (owner) query = query.eq("owner_id", owner);
    const { data: property, error } = await query.maybeSingle();
    if (error) throw error;
    if (!property)
      throw new BillingError("This property is no longer available.", 404);
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("*")
      .eq("id", property.owner_id)
      .single();
    if (profileError || !profile)
      throw new BillingError("The agent profile is unavailable.", 400);
    const errors = publicationErrors(property as Property, profile as Profile);
    if (errors.length) throw new BillingError(errors.join(" "), 400);
    if (
      body.videoOnly &&
      offer.includesVideo &&
      property.status !== "published"
    )
      throw new BillingError(
        "Publică mai întâi prezentarea gratuită cu fotografii.",
        409,
      );
    if (!offer.includesVideo) {
      const result = await publishPropertyPhotos(id, property.owner_id);
      if (leadEmailConfiguration()) after(wakePublicationEmailWorker);
      if (socialPublicationConfiguration()) after(wakeSocialPublicationWorker);
      return billingJson(result);
    }
    let { data: order, error: orderError } = await admin
      .from("property_orders")
      .select(
        "id,status,checkout_session_id,attempt,includes_video,free_photos_granted_at",
      )
      .eq("property_id", id)
      .maybeSingle();
    if (orderError)
      throw publicationDatabaseError("read_property_order", orderError);
    if (
      offer.includesVideo &&
      order?.free_photos_granted_at &&
      !order.includes_video
    ) {
      const { error: upgradeError } = await admin.rpc(
        "prepare_property_video_upgrade",
        { listing_id: id, agent_id: property.owner_id },
      );
      if (upgradeError)
        throw publicationDatabaseError("prepare_video_upgrade", upgradeError);
      const reread = await admin
        .from("property_orders")
        .select(
          "id,status,checkout_session_id,attempt,includes_video,free_photos_granted_at",
        )
        .eq("property_id", id)
        .maybeSingle();
      if (reread.error || !reread.data)
        throw publicationDatabaseError("read_property_order", reread.error);
      order = reread.data;
    }
    // Stop an already-open payment form before granting publication at no cost.
    if (order?.checkout_session_id && order.status === "pending") {
      const config = stripeConfiguration();
      if (!config.live)
        throw new BillingError(
          "Review the existing live checkout before complimentary publication.",
          409,
        );
      const stripe = stripeClient(config.key);
      const session = await stripe.checkout.sessions.retrieve(
        order.checkout_session_id,
      );
      if (!session.livemode)
        throw new BillingError("The existing checkout needs review.", 409);
      if (session.payment_status === "paid")
        await recordLiveSession(config, session, 0);
      else if (session.status === "complete")
        throw new BillingError(
          "A payment is being confirmed. Refresh shortly before publishing.",
          409,
        );
      else if (session.status === "open")
        await stripe.checkout.sessions.expire(session.id);
    }
    const { data: result, error: publishError } = await admin.rpc(
      "admin_publish_property",
      {
        listing_id: id,
        actor_id: user.id,
        grant_reason: reason,
        expected_session: order?.checkout_session_id || null,
        expected_attempt: order?.attempt ?? null,
        include_video: offer.includesVideo,
      },
    );
    if (publishError) {
      if (publishError.code === "42501")
        throw new BillingError("Este necesar accesul de administrator.", 403);
      if (publishError.code === "P0409")
        throw new BillingError(
          "Starea publicării s-a schimbat. Reîncarcă pagina și încearcă din nou.",
          409,
        );
    }
    if (publishError || !result?.published)
      throw publicationDatabaseError("admin_publish_property", publishError);
    if (leadEmailConfiguration()) after(wakePublicationEmailWorker);
    if (result.videoIncluded && videoEnabled()) after(wakeVideoWorker);
    if (socialPublicationConfiguration()) after(wakeSocialPublicationWorker);
    return billingJson(result);
  } catch (error) {
    return adminFailure(error);
  }
}
