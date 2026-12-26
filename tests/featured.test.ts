import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import Stripe from "stripe";
import { demoWorkspace } from "../src/lib/demo";
import {
  FEATURED_APPLICATION,
  featuredCountdown,
} from "../src/lib/featured-promotions";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://featured-tests.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public-test-key";
process.env.NEXT_PUBLIC_SITE_URL = "https://urmatoarea-proprietate.ro";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-test-key";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_featured";
const owner = "11111111-1111-4111-8111-111111111111";
const propertyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const orderId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let POST: typeof import("../src/app/api/featured/route").POST;
let GET: typeof import("../src/app/api/featured/route").GET;
let WEBHOOK: typeof import("../src/app/api/stripe/webhook/route").POST;
before(async () => {
  ({ POST, GET } = await import("../src/app/api/featured/route"));
  ({ POST: WEBHOOK } = await import("../src/app/api/stripe/webhook/route"));
});
let order: Record<string, any>,
  intent: Record<string, any>,
  authorized: boolean,
  admin: boolean,
  reserved: boolean;
let refunded: number,
  full: boolean,
  attach: boolean,
  applied: Record<string, any>[];
let stripePosts: { path: string; body: URLSearchParams; key: string | null }[];
let reserveCalls: Record<string, any>[];
let account: { email?: string; new_email?: string; is_anonymous?: boolean };
const property = {
  ...demoWorkspace().properties[0],
  id: propertyId,
  owner_id: owner,
  status: "published",
  city: "București",
};
const segment = {
  key: "bucuresti|sale|case|EUR|100000",
  city: "București",
  city_slug: "bucuresti",
  kind: "case",
  offer: "sale",
  currency: "EUR",
  min: 100000,
  max: 200000,
};
const metadata = {
  application: FEATURED_APPLICATION,
  order_id: orderId,
  property_id: propertyId,
  owner_id: owner,
  payer_id: owner,
};
beforeEach(() => {
  Object.assign(process.env, {
    STRIPE_CHECKOUT_MODE: "live",
    STRIPE_SECRET_KEY: "sk_live_fake",
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_fake",
    STRIPE_LIVE_PAYMENTS_ENABLED: "true",
  });
  order = {
    id: orderId,
    property_id: propertyId,
    owner_id: owner,
    payer_id: owner,
    source: "paid",
    livemode: true,
    amount: 9500,
    currency: "ron",
    state: "pending",
    segment_key: segment.key,
    segment,
    property_snapshot: property,
    payment_intent_id: null,
    creation_until: new Date(Date.now() + 120000).toISOString(),
    reserved_until: new Date(Date.now() + 180000).toISOString(),
    starts_at: null,
    ends_at: null,
    last_event_created: 0,
    refunded_amount: 0,
  };
  intent = {
    id: "pi_featured",
    amount: 9500,
    currency: "ron",
    livemode: true,
    metadata,
    status: "requires_payment_method",
    client_secret: "pi_featured_secret_test",
    latest_charge: "ch_featured",
  };
  authorized = true;
  admin = false;
  reserved = false;
  refunded = 0;
  full = false;
  attach = true;
  stripePosts = [];
  applied = [];
  reserveCalls = [];
  account = { email: "agent@example.com", is_anonymous: false };
});
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
});
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = init?.method || "GET";
  if (url.hostname === "featured-tests.supabase.co") {
    if (url.pathname === "/auth/v1/user")
      return authorized
        ? Response.json({
            id: owner,
            ...account,
            aud: "authenticated",
            role: "authenticated",
          })
        : Response.json({ message: "Invalid" }, { status: 401 });
    if (url.pathname.endsWith("/rpc/is_platform_admin"))
      return Response.json(admin);
    if (url.pathname === "/rest/v1/profiles")
      return Response.json({
        name: "Agent",
        email: "old@example.com",
        phone: "0712345678",
      });
    if (url.pathname === "/rest/v1/featured_orders")
      return Response.json(
        url.searchParams.has("id")
          ? order
          : reserved && order.state === "pending"
            ? [order]
            : [],
      );
    const body = JSON.parse(String(init?.body || "{}"));
    if (url.pathname.endsWith("/rpc/featured_quote"))
      return Response.json({
        serverNow: new Date().toISOString(),
        property,
        segment,
        occupied: full ? 5 : reserved && order.state === "pending" ? 1 : 0,
        nextAvailableAt: new Date(Date.now() + 180000).toISOString(),
        active:
          order.state === "active"
            ? { id: orderId, endsAt: order.ends_at, source: order.source }
            : null,
        pending:
          reserved && order.state === "pending"
            ? { id: orderId, reservedUntil: order.reserved_until }
            : null,
        isAdmin: admin,
      });
    if (url.pathname.endsWith("/rpc/reserve_featured_order")) {
      reserveCalls.push(body);
      if (full) return Response.json({ code: "P0505" }, { status: 409 });
      reserved = true;
      return Response.json(order);
    }
    if (url.pathname.endsWith("/rpc/attach_featured_intent")) {
      if (attach) order.payment_intent_id = body.intent_id;
      return Response.json(attach);
    }
    if (url.pathname.endsWith("/rpc/release_featured_order")) {
      order.state = "cancelled";
      return Response.json(true);
    }
    if (url.pathname.endsWith("/rpc/grant_featured_order")) {
      assert.equal(admin, true);
      order.source = "admin";
      order.amount = 0;
      order.state = "active";
      order.starts_at = new Date().toISOString();
      order.ends_at = new Date(Date.now() + 86400000).toISOString();
      return Response.json(order);
    }
    if (url.pathname.endsWith("/rpc/apply_featured_payment")) {
      applied.push(body);
      if (body.new_status === "paid" && order.state === "pending") {
        order.state = "active";
        order.starts_at = new Date().toISOString();
        order.ends_at = new Date(Date.now() + 86400000).toISOString();
      } else if (body.new_status !== "paid") order.state = body.new_status;
      order.refunded_amount = body.refund_amount;
      return Response.json(order);
    }
    if (url.pathname.endsWith("/rpc/featured_statuses"))
      return Response.json([]);
    throw new Error("Unexpected database request " + url.pathname);
  }
  if (url.hostname === "api.stripe.com") {
    if (url.pathname === "/v1/webhook_endpoints")
      return Response.json({
        object: "list",
        has_more: false,
        data: [
          {
            id: "we_featured",
            status: "enabled",
            url: "https://urmatoarea-proprietate.ro/api/stripe/webhook",
            enabled_events: new Headers(init?.headers)
              .get("authorization")
              ?.includes("not_ready")
              ? []
              : [
                  "payment_intent.succeeded",
                  "payment_intent.canceled",
                  "payment_intent.payment_failed",
                ],
          },
        ],
      });
    if (method === "POST") {
      const body = new URLSearchParams(String(init?.body));
      stripePosts.push({
        path: url.pathname,
        body,
        key: new Headers(init?.headers).get("idempotency-key"),
      });
      if (url.pathname.endsWith("/cancel")) {
        intent.status = "canceled";
        return Response.json(intent);
      }
      if (url.pathname === "/v1/refunds") {
        refunded = 9500;
        return Response.json({ id: "re_featured", status: "succeeded" });
      }
      return Response.json(intent);
    }
    if (url.pathname.startsWith("/v1/payment_intents/"))
      return Response.json(intent);
    if (url.pathname.startsWith("/v1/charges/"))
      return Response.json({
        id: "ch_featured",
        paid: true,
        captured: true,
        amount: 9500,
        amount_refunded: refunded,
        currency: "ron",
        livemode: intent.livemode,
        payment_intent: intent.id,
        disputed: false,
      });
  }
  throw new Error("Unexpected network request " + url.href);
};
const request = (body: Record<string, unknown>) =>
  new Request("https://example.com/api/featured", {
    method: "POST",
    headers: {
      Authorization: "Bearer user",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
const pay = (extra: Record<string, unknown> = {}) =>
  POST(request({ action: "checkout", propertyId, ...extra }));

test("a submitted registration awaiting email confirmation can promote its property", async () => {
  account = { is_anonymous: true, new_email: "submitted@example.com" };
  const response = await pay();
  assert.equal(response.status, 200);
  const payment = await response.json();
  assert.equal(payment.billingDetails.email, "submitted@example.com");
  assert.equal(
    stripePosts[0].body.get("receipt_email"),
    "submitted@example.com",
  );
  assert.equal(reserveCalls[0].actor, owner);
});

test("a guest without a submitted registration cannot reserve or pay", async () => {
  account = { is_anonymous: true };
  assert.equal((await pay()).status, 403);
  assert.equal(reserveCalls.length, 0);
  assert.equal(stripePosts.length, 0);
});

test("featured checkout fixes the price on the server and binds one intent before returning card fields", async () => {
  const response = await pay({ amount: 1, duration: 999, actor: "forged" });
  assert.equal(response.status, 200);
  const payment = await response.json();
  assert.equal(payment.clientSecret, "pi_featured_secret_test");
  assert.equal(payment.billingDetails.email, "agent@example.com");
  assert.match(payment.returnUrl, /\/panou\?featured_order=/);
  assert.equal(stripePosts[0].body.get("amount"), "9500");
  assert.equal(stripePosts[0].body.get("currency"), "ron");
  assert.equal(stripePosts[0].body.get("capture_method"), "automatic");
  assert.equal(
    stripePosts[0].body.get("allowed_payment_method_types[0]"),
    "card",
  );
  assert.deepEqual(reserveCalls[0], {
    actor: owner,
    listing: propertyId,
    is_live: true,
  });
  assert.equal(order.payment_intent_id, "pi_featured");
  assert.equal(order.state, "pending");
  await pay();
  assert.equal(stripePosts.length, 1);
  assert.equal(applied.length, 0);
});

test("a full segment, disabled payments and forged admin controls never create a charge", async () => {
  full = true;
  assert.equal((await pay()).status, 409);
  assert.equal(stripePosts.length, 0);
  full = false;
  process.env.STRIPE_LIVE_PAYMENTS_ENABLED = "false";
  assert.equal((await pay()).status, 503);
  assert.equal(stripePosts.length, 0);
  assert.equal(
    (await POST(request({ action: "grant", propertyId, isAdmin: true })))
      .status,
    403,
  );
  assert.equal(
    (await POST(request({ action: "paid", propertyId }))).status,
    400,
  );
  authorized = false;
  assert.equal((await pay()).status, 401);
});

test("an expired creation lease never exposes a payable intent", async () => {
  attach = false;
  assert.equal((await pay()).status, 409);
  assert.equal(
    stripePosts.filter((post) => post.path.endsWith("/cancel")).length,
    1,
  );
});

test("featured payments stay unavailable until their webhook events are configured", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_live_not_ready";
  assert.equal((await pay()).status, 503);
  assert.equal(reserveCalls.length, 0);
  assert.equal(stripePosts.length, 0);
});

test("only a signed and exact featured Stripe payment activates the placement", async () => {
  await pay();
  intent.status = "succeeded";
  const event = {
    id: "evt_featured",
    object: "event",
    created: 100,
    livemode: true,
    type: "payment_intent.succeeded",
    data: { object: intent },
  };
  const body = JSON.stringify(event);
  const stripe = new Stripe("sk_live_fake");
  const signature = stripe.webhooks.generateTestHeaderString({
    payload: body,
    secret: "whsec_featured",
  });
  const make = (header: string) =>
    new Request("https://example.com/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": header },
      body,
    });
  assert.equal((await WEBHOOK(make("forged"))).status, 400);
  assert.equal(applied.length, 0);
  assert.equal((await WEBHOOK(make(signature))).status, 200);
  assert.equal(applied[0].new_status, "paid");
  assert.equal(order.state, "active");
  assert.equal(
    Date.parse(order.ends_at) - Date.parse(order.starts_at),
    86400000,
  );
  assert.equal(stripePosts.length, 1);
});

test("refund synchronization disables the recommendation and administrators grant without Stripe", async () => {
  await pay();
  intent.status = "succeeded";
  refunded = 9500;
  const receipt = await GET(
    new Request(`https://example.com/api/featured?order=${orderId}`, {
      headers: { Authorization: "Bearer user" },
    }),
  );
  assert.equal(receipt.status, 200);
  assert.equal((await receipt.json()).receipt.state, "refunded");
  assert.equal(applied[0].new_status, "refunded");
  stripePosts = [];
  admin = true;
  process.env.STRIPE_LIVE_PAYMENTS_ENABLED = "false";
  assert.equal(
    (await POST(request({ action: "grant", propertyId }))).status,
    200,
  );
  assert.equal(stripePosts.length, 0);
  assert.equal(order.source, "admin");
});

test("expired holds are reconciled without releasing a payment that is still processing", async () => {
  reserved = true;
  order.payment_intent_id = intent.id;
  order.reserved_until = new Date(Date.now() - 10000).toISOString();
  intent.status = "processing";
  const response = await GET(
    new Request(`https://example.com/api/featured?property=${propertyId}`, {
      headers: { Authorization: "Bearer user" },
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(order.state, "pending");
  assert.equal(stripePosts.length, 0);
  assert.equal(
    featuredCountdown(
      "2026-01-02T00:00:00Z",
      Date.parse("2026-01-01T00:00:00Z"),
    ),
    "24:00:00",
  );
  assert.equal(
    featuredCountdown(
      "2026-01-01T00:00:00Z",
      Date.parse("2026-01-02T00:00:00Z"),
    ),
    "00:00:00",
  );
});
