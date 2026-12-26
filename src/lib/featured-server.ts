// Server routes only. Card details stay inside Stripe Elements.
import type Stripe from "stripe";
import { siteOrigin } from "./seo";
import {
  billingDatabase,
  BillingError,
  checkoutMode,
  livePaymentsEnabled,
  stripeClient,
  stripeConfiguration,
  UUID,
} from "./stripe-server";
import {
  FEATURED_AMOUNT,
  FEATURED_APPLICATION,
  type FeaturedOrder,
  type FeaturedQuote,
} from "./featured-promotions";

type Config = ReturnType<typeof stripeConfiguration>;
type RpcError = { code?: string } | null;
const webhookReadiness = new Map<string, { until: number; ready: boolean }>();
export async function featuredWebhookReady(config: Config) {
  const cached = webhookReadiness.get(config.key);
  if (cached && cached.until > Date.now()) return cached.ready;
  const endpoints = await stripeClient(config.key).webhookEndpoints.list({
    limit: 100,
  });
  const events = [
    "payment_intent.succeeded",
    "payment_intent.canceled",
    "payment_intent.payment_failed",
  ];
  const ready = endpoints.data.some(
    (endpoint) =>
      endpoint.status === "enabled" &&
      endpoint.url === `${config.origin}/api/stripe/webhook` &&
      (endpoint.enabled_events.includes("*") ||
        events.every((event) => endpoint.enabled_events.includes(event))),
  );
  webhookReadiness.set(config.key, { until: Date.now() + 30000, ready });
  return ready;
}
const ref = (value: string | { id: string } | null) =>
  typeof value === "string" ? value : value?.id;

export function featuredFailure(error: RpcError) {
  if (!error) return;
  if (error.code === "42501")
    throw new BillingError(
      "Nu ai acces la promovarea acestei proprietăți.",
      403,
    );
  if (error.code === "P0505")
    throw new BillingError(
      "Cele 5 locuri din acest segment sunt ocupate. Verifică disponibilitatea înainte de a continua.",
      409,
    );
  if (error.code === "P0509" || error.code === "23505")
    throw new BillingError(
      "Există deja o promovare sau o plată în curs pentru această proprietate.",
      409,
    );
  if (error.code === "22023")
    throw new BillingError(
      "Publică anunțul și completează localitatea și prețul înainte de promovare.",
      400,
    );
  throw new BillingError(
    "Promovarea nu este disponibilă momentan. Reîncearcă în câteva momente.",
  );
}
export async function featuredRpc<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await billingDatabase().rpc(name, args);
  featuredFailure(error);
  return data as T;
}
export async function readFeaturedOrder(id: string) {
  if (!UUID.test(id))
    throw new BillingError("Comanda nu este disponibilă.", 404);
  const { data, error } = await billingDatabase()
    .from("featured_orders")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error || !data)
    throw new BillingError("Comanda de promovare nu este disponibilă.", 404);
  return data as FeaturedOrder;
}
export function featuredPaymentConfig() {
  const config = { ...stripeConfiguration(), origin: siteOrigin() };
  if (config.live && !livePaymentsEnabled())
    throw new BillingError("Plățile nu sunt disponibile momentan.");
  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim();
  if (!publishableKey?.startsWith(config.live ? "pk_live_" : "pk_test_"))
    throw new BillingError("Formularul de plată nu este disponibil momentan.");
  return { config, publishableKey };
}
export function featuredLiveMode() {
  return checkoutMode() !== "test";
}

async function validateIntent(config: Config, intent: Stripe.PaymentIntent) {
  if (intent.metadata.application !== FEATURED_APPLICATION) return null;
  const { order_id, property_id, owner_id, payer_id } = intent.metadata;
  if (
    ![order_id, property_id, owner_id, payer_id].every((id) =>
      UUID.test(id || ""),
    ) ||
    intent.livemode !== config.live ||
    intent.amount !== FEATURED_AMOUNT ||
    intent.currency !== "ron"
  )
    throw new BillingError(
      "Confirmarea plății de promovare nu corespunde comenzii.",
      400,
    );
  const order = await readFeaturedOrder(order_id);
  if (
    order.source !== "paid" ||
    order.amount !== FEATURED_AMOUNT ||
    order.currency !== "ron" ||
    order.livemode !== config.live ||
    (order.property_id && order.property_id !== property_id) ||
    (order.owner_id && order.owner_id !== owner_id) ||
    (order.payer_id && order.payer_id !== payer_id) ||
    order.payment_intent_id !== intent.id
  )
    throw new BillingError("Plata nu corespunde promovării salvate.", 409);
  return order;
}

export async function syncFeaturedIntent(
  config: Config,
  intentId: string,
  eventCreated = 0,
) {
  const stripe = stripeClient(config.key);
  const intent = await stripe.paymentIntents.retrieve(intentId);
  const order = await validateIntent(config, intent);
  if (!order) return false;
  if (intent.status === "canceled") {
    await featuredRpc("release_featured_order", {
      order_id: order.id,
      expected_intent: intent.id,
    });
    return true;
  }
  if (intent.status !== "succeeded") return true;
  const chargeId = ref(intent.latest_charge);
  if (!chargeId) throw new BillingError("Confirmarea plății este în curs.");
  const charge = await stripe.charges.retrieve(chargeId);
  if (
    !charge.paid ||
    !charge.captured ||
    charge.livemode !== config.live ||
    charge.amount !== FEATURED_AMOUNT ||
    charge.currency !== "ron" ||
    ref(charge.payment_intent) !== intent.id
  )
    throw new BillingError(
      "Confirmarea cardului nu corespunde promovării.",
      400,
    );
  let state = charge.amount_refunded > 0 ? "refunded" : "paid";
  if (state === "paid" && charge.disputed) {
    const disputes = await stripe.disputes.list({
      charge: charge.id,
      limit: 100,
    });
    if (
      disputes.has_more ||
      !disputes.data.length ||
      disputes.data.some((d) => !["won", "warning_closed"].includes(d.status))
    )
      state = "disputed";
  }
  const applied = await featuredRpc<FeaturedOrder>("apply_featured_payment", {
    order_id: order.id,
    intent_id: intent.id,
    new_status: state,
    refund_amount: charge.amount_refunded,
    event_created: eventCreated || order.last_event_created,
  });
  if (
    applied.state === "unfulfilled" ||
    (state === "paid" && applied.state === "ended" && !applied.starts_at)
  ) {
    // A withdrawn/deleted listing cannot receive paid placement. Refund instead
    // of silently retaining a payment for an unavailable service.
    await stripe.refunds.create(
      {
        payment_intent: intent.id,
        metadata: {
          application: FEATURED_APPLICATION,
          order_id: order.id,
          cause: "listing_unavailable",
        },
      },
      { idempotencyKey: `up-featured-unavailable-${order.id}` },
    );
    await featuredRpc("apply_featured_payment", {
      order_id: order.id,
      intent_id: intent.id,
      new_status: "refunded",
      refund_amount: FEATURED_AMOUNT,
      event_created: eventCreated || order.last_event_created,
    });
  }
  return true;
}

export async function featuredWebhook(config: Config, event: Stripe.Event) {
  if (
    [
      "payment_intent.succeeded",
      "payment_intent.canceled",
      "payment_intent.payment_failed",
    ].includes(event.type)
  ) {
    const intent = event.data.object as Stripe.PaymentIntent;
    if (intent.metadata.application !== FEATURED_APPLICATION) return false;
    return syncFeaturedIntent(config, intent.id, event.created);
  }
  if (
    [
      "charge.refunded",
      "charge.dispute.created",
      "charge.dispute.updated",
      "charge.dispute.closed",
    ].includes(event.type)
  ) {
    const object = event.data.object as Stripe.Charge | Stripe.Dispute;
    const intentId = ref(object.payment_intent);
    if (intentId) return syncFeaturedIntent(config, intentId, event.created);
  }
  return false;
}

export async function cancelFeaturedOrder(
  config: Config,
  order: FeaturedOrder,
) {
  if (order.state !== "pending") return;
  if (!order.payment_intent_id) {
    // Before attachment, no client secret has been returned to a browser.
    if (Date.parse(order.creation_until) <= Date.now())
      await featuredRpc("release_featured_order", {
        order_id: order.id,
        expected_intent: null,
      });
    return;
  }
  const stripe = stripeClient(config.key);
  let intent = await stripe.paymentIntents.retrieve(order.payment_intent_id);
  await validateIntent(config, intent);
  if (intent.status === "succeeded" || intent.status === "processing") {
    await syncFeaturedIntent(config, intent.id);
    return;
  }
  if (intent.status !== "canceled") {
    try {
      intent = await stripe.paymentIntents.cancel(intent.id);
    } catch {
      // Payment may have won the race with cancellation. Never release its place.
      await syncFeaturedIntent(config, intent.id);
      return;
    }
  }
  if (intent.status === "canceled")
    await featuredRpc("release_featured_order", {
      order_id: order.id,
      expected_intent: intent.id,
    });
}

export async function reconcileFeaturedHolds(
  segmentKey: string,
  live: boolean,
) {
  const db = billingDatabase();
  const { data, error } = await db
    .from("featured_orders")
    .select("*")
    .eq("segment_key", segmentKey)
    .eq("livemode", live)
    .eq("state", "pending")
    .limit(5);
  featuredFailure(error);
  for (const order of (data ?? []) as FeaturedOrder[]) {
    if (
      !order.payment_intent_id &&
      Date.parse(order.creation_until) <= Date.now()
    ) {
      await featuredRpc("release_featured_order", {
        order_id: order.id,
        expected_intent: null,
      });
    } else if (Date.parse(order.reserved_until) <= Date.now()) {
      let config: Config;
      try {
        config = stripeConfiguration();
      } catch {
        continue;
      }
      if (config.live !== order.livemode) continue;
      await cancelFeaturedOrder(config, order);
    }
  }
}

export async function featuredQuote(actor: string, propertyId: string) {
  let live = featuredLiveMode();
  let quote = await featuredRpc<FeaturedQuote>("featured_quote", {
    actor,
    listing: propertyId,
    is_live: live,
  });
  if (quote.isAdmin && !live) {
    live = true;
    quote = await featuredRpc<FeaturedQuote>("featured_quote", {
      actor,
      listing: propertyId,
      is_live: true,
    });
  }
  if (quote.pending) {
    const pending = await readFeaturedOrder(quote.pending.id);
    if (
      quote.property.status !== "published" ||
      pending.segment_key !== quote.segment?.key
    ) {
      let config: Config | null = null;
      try {
        config = stripeConfiguration();
      } catch {
        /* No new checkout can start without this configuration. */
      }
      if (config && config.live === pending.livemode)
        await cancelFeaturedOrder(config, pending);
    }
  }
  if (quote.segment) {
    await reconcileFeaturedHolds(quote.segment.key, live);
    quote = await featuredRpc<FeaturedQuote>("featured_quote", {
      actor,
      listing: propertyId,
      is_live: live,
    });
  }
  let enabled = false;
  try {
    const { config } = featuredPaymentConfig();
    enabled = await featuredWebhookReady(config);
  } catch {
    /* Availability remains readable without taking payment. */
  }
  return {
    ...quote,
    enabled,
    mode: quote.isAdmin ? ("live" as const) : checkoutMode(),
  };
}

export async function featuredCheckout(
  actor: string,
  propertyId: string,
  billingDetails: { name: string; email: string; phone: string },
) {
  const { config, publishableKey } = featuredPaymentConfig();
  if (!(await featuredWebhookReady(config)))
    throw new BillingError("Plata promovării nu este disponibilă momentan.");
  const quote = await featuredQuote(actor, propertyId);
  if (quote.property.status !== "published" || !quote.segment)
    throw new BillingError(
      "Publică anunțul și completează localitatea și prețul.",
      400,
    );
  const order = await featuredRpc<FeaturedOrder>("reserve_featured_order", {
    actor,
    listing: propertyId,
    is_live: config.live,
  });
  const stripe = stripeClient(config.key);
  let intent: Stripe.PaymentIntent;
  if (order.payment_intent_id) {
    await syncFeaturedIntent(config, order.payment_intent_id);
    const current = await readFeaturedOrder(order.id);
    if (current.state !== "pending")
      return { processing: true, orderId: order.id };
    intent = await stripe.paymentIntents.retrieve(order.payment_intent_id);
  } else {
    intent = await stripe.paymentIntents.create(
      {
        amount: FEATURED_AMOUNT,
        currency: "ron",
        allowed_payment_method_types: ["card"],
        capture_method: "automatic",
        description: `Promovare internă 24 de ore — ${order.property_snapshot.title.slice(0, 120)}`,
        receipt_email: billingDetails.email,
        metadata: {
          application: FEATURED_APPLICATION,
          order_id: order.id,
          property_id: propertyId,
          owner_id: order.owner_id!,
          payer_id: actor,
        },
      },
      {
        idempotencyKey: `up-featured-${config.live ? "live" : "test"}-${order.id}`,
      },
    );
    if (
      intent.livemode !== config.live ||
      intent.amount !== FEATURED_AMOUNT ||
      intent.currency !== "ron" ||
      intent.metadata.application !== FEATURED_APPLICATION ||
      intent.metadata.order_id !== order.id ||
      intent.metadata.property_id !== propertyId ||
      intent.metadata.owner_id !== order.owner_id ||
      intent.metadata.payer_id !== actor ||
      !intent.client_secret
    )
      throw new BillingError("Plata nu este disponibilă momentan.");
    const attached = await featuredRpc<boolean>("attach_featured_intent", {
      order_id: order.id,
      intent_id: intent.id,
    });
    if (!attached) {
      await stripe.paymentIntents.cancel(intent.id);
      throw new BillingError(
        "Rezervarea a expirat. Verifică din nou disponibilitatea.",
        409,
      );
    }
  }
  if (intent.status === "processing" || intent.status === "succeeded")
    return { processing: true, orderId: order.id };
  if (intent.status === "canceled" || !intent.client_secret)
    throw new BillingError(
      "Plata a expirat. Verifică din nou disponibilitatea.",
      409,
    );
  return {
    orderId: order.id,
    clientSecret: intent.client_secret,
    publishableKey,
    billingDetails,
    returnUrl: `${config.origin}/panou?featured_order=${order.id}`,
  };
}
