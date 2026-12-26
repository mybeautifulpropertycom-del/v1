import {
  billingDatabase,
  billingFailure,
  billingJson,
  billingUser,
  BillingError,
  readLimitedBody,
  stripeConfiguration,
  UUID,
} from "@/lib/stripe-server";
import {
  cancelFeaturedOrder,
  featuredCheckout,
  featuredLiveMode,
  featuredQuote,
  featuredRpc,
  readFeaturedOrder,
  syncFeaturedIntent,
} from "@/lib/featured-server";
import type { FeaturedOrder } from "@/lib/featured-promotions";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const { user } = await billingUser(request);
    const params = new URL(request.url).searchParams;
    const orderId = params.get("order");
    if (orderId) {
      let order = await readFeaturedOrder(orderId);
      if (order.payer_id !== user.id) {
        if (!order.property_id)
          throw new BillingError("Comanda nu este disponibilă.", 404);
        await featuredQuote(user.id, order.property_id);
      }
      if (order.payment_intent_id) {
        let config: ReturnType<typeof stripeConfiguration> | null = null;
        try {
          config = stripeConfiguration();
        } catch {
          /* Receipts remain readable while checkout is disabled. */
        }
        if (config && config.live === order.livemode) {
          await syncFeaturedIntent(config, order.payment_intent_id);
          order = await readFeaturedOrder(order.id);
        }
      }
      return billingJson({
        receipt: {
          id: order.id,
          state: order.state,
          endsAt: order.ends_at,
          source: order.source,
          live: order.livemode,
        },
        property: order.property_snapshot,
        serverNow: new Date().toISOString(),
      });
    }
    const property = params.get("property");
    if (!property || !UUID.test(property))
      throw new BillingError("Alege o proprietate salvată.", 400);
    return billingJson(await featuredQuote(user.id, property));
  } catch (error) {
    return billingFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user, db } = await billingUser(request);
    if (user.is_anonymous && !user.new_email?.trim())
      throw new BillingError("Creează un cont pentru a promova un anunț.", 403);
    let body;
    try {
      body = JSON.parse(await readLimitedBody(request, 16384));
    } catch {
      throw new BillingError("Verifică proprietatea selectată.", 400);
    }
    if (body?.action === "states") {
      if (
        !Array.isArray(body.propertyIds) ||
        body.propertyIds.length > 200 ||
        body.propertyIds.some(
          (id: unknown) => typeof id !== "string" || !UUID.test(id),
        )
      )
        throw new BillingError("Alege proprietățile din cont.", 400);
      const { data: isAdmin } = await db.rpc("is_platform_admin");
      const states = await featuredRpc("featured_statuses", {
        actor: user.id,
        listing_ids: [...new Set(body.propertyIds)],
        is_live: isAdmin === true || featuredLiveMode(),
      });
      return billingJson({ states, serverNow: new Date().toISOString() });
    }
    if (body?.action === "cancel") {
      const order = await readFeaturedOrder(body.orderId || "");
      if (order.payer_id !== user.id)
        throw new BillingError("Nu ai acces la această plată.", 403);
      const config = stripeConfiguration();
      if (config.live !== order.livemode)
        throw new BillingError(
          "Verifică modul plății înainte de a continua.",
          409,
        );
      await cancelFeaturedOrder(config, order);
      return billingJson({
        cancelled: (await readFeaturedOrder(order.id)).state === "cancelled",
      });
    }
    const id = body?.propertyId;
    if (typeof id !== "string" || !UUID.test(id))
      throw new BillingError("Alege o proprietate salvată.", 400);
    if (body.action === "grant") {
      const { data: isAdmin, error } = await db.rpc("is_platform_admin");
      if (error || isAdmin !== true)
        throw new BillingError("Este necesar accesul de administrator.", 403);
      await featuredQuote(user.id, id);
      const order = await featuredRpc<FeaturedOrder>("grant_featured_order", {
        actor: user.id,
        listing: id,
      });
      return billingJson({
        orderId: order.id,
        quote: await featuredQuote(user.id, id),
      });
    }
    if (body.action !== "checkout")
      throw new BillingError("Alege o acțiune disponibilă.", 400);
    const { data: profile, error } = await billingDatabase()
      .from("profiles")
      .select("name,email,phone")
      .eq("id", user.id)
      .maybeSingle();
    const email =
      user.email?.trim() || (user.is_anonymous ? user.new_email?.trim() : "");
    if (error || !profile || !email)
      throw new BillingError(
        "Completează profilul contului înainte de plată.",
        400,
      );
    return billingJson(
      await featuredCheckout(user.id, id, {
        name: profile.name.trim(),
        email,
        phone: profile.phone.trim(),
      }),
    );
  } catch (error) {
    return billingFailure(error);
  }
}
