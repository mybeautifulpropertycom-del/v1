import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import Stripe from "stripe";
import { demoWorkspace } from "../src/lib/demo";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://live-tests.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public-test-key";
process.env.NEXT_PUBLIC_SITE_URL = "https://urmatoarea-proprietate.ro";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_fake_live";
const owner = "11111111-1111-4111-8111-111111111111",
  id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  orderId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const demo = demoWorkspace();
let anonymous = false;
let signupEmail: string | undefined;
let order: Record<string, unknown>,
  active = false,
  allowed = false,
  available = true,
  activationCalls = 0,
  failSave = false,
  fenceCheckout = false,
  expiredSessions = 0,
  disputed = false,
  refunded = 0,
  disputeStatus = "needs_response";
let agencyAllowed = false;
let upgrading = false;
let preparations = 0;
let customerPosts: URLSearchParams[] = [];
let previousSession: Record<string, unknown>;
let stripeAmount = 17500;
let stripePosts: URLSearchParams[] = [],
  applications: Record<string, unknown>[] = [];
let POST: typeof import("../src/app/api/billing/checkout/route").POST;
let GET: typeof import("../src/app/api/billing/checkout/route").GET;
let WEBHOOK: typeof import("../src/app/api/stripe/webhook/route").POST;
before(async () => {
  ({ POST, GET } = await import("../src/app/api/billing/checkout/route"));
  ({ POST: WEBHOOK } = await import("../src/app/api/stripe/webhook/route"));
});
beforeEach(() => {
  anonymous = false;
  upgrading = false;
  agencyAllowed = false;
  preparations = 0;
  signupEmail = undefined;
  stripeAmount = 17500;
  delete process.env.HIGGSFIELD_ENABLED;
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_live_fake";
  process.env.STRIPE_CHECKOUT_MODE = "live";
  process.env.STRIPE_SECRET_KEY = "sk_live_fake";
  process.env.STRIPE_LIVE_PAYMENTS_ENABLED = "true";
  order = {
    amount: 17500,
    includes_video: true,
    currency: "ron",
    id: orderId,
    property_id: id,
    owner_id: owner,
    status: "pending",
    attempt: 1,
    checkout_session_id: null,
    last_event_created: 0,
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  };
  active = allowed = failSave = disputed = fenceCheckout = false;
  expiredSessions = 0;
  available = true;
  activationCalls = refunded = 0;
  disputeStatus = "needs_response";
  stripePosts = [];
  customerPosts = [];
  previousSession = {
    id: "cs_live_one",
    livemode: true,
    status: "open",
    ui_mode: "embedded_page",
    payment_status: "unpaid",
    client_secret: "cs_live_one_secret_fake",
    url: "https://checkout.stripe.com/c/pay/cs_live_one",
  };
  applications = [];
});
const metadata = {
  application: "mbp_property_purchase",
  order_id: orderId,
  property_id: id,
  owner_id: owner,
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input
        : input.url,
  );
  const method = init?.method || "GET",
    headers = new Headers(init?.headers);
  if (url.hostname === "api.stripe.com") {
    assert.equal(headers.get("authorization"), "Bearer sk_live_fake");
    if (
      url.pathname === "/v1/customers" ||
      url.pathname === "/v1/customers/cus_profile"
    ) {
      customerPosts.push(new URLSearchParams(String(init?.body)));
      if (url.pathname === "/v1/customers")
        assert.equal(
          headers.get("idempotency-key"),
          `mbp-card-customer-${orderId}-${order.attempt}`,
        );
      return Response.json({ id: "cus_profile" });
    }
    if (url.pathname === "/v1/checkout/sessions" && method === "POST") {
      stripePosts.push(new URLSearchParams(String(init?.body)));
      assert.ok(
        [
          `mbp-live-${orderId}-${order.attempt}`,
          `mbp-card-live-${orderId}-${order.attempt}`,
        ].includes(headers.get("idempotency-key")!),
      );
      return Response.json({
        id: "cs_live_one",
        client_secret: "cs_live_one_secret_fake",
        livemode: true,
        status: "open",
        url: "https://checkout.stripe.com/c/pay/cs_live_one",
      });
    }
    if (url.pathname === "/v1/checkout/sessions/cs_live_one/expire") {
      expiredSessions++;
      return Response.json({
        id: "cs_live_one",
        status: "expired",
        livemode: true,
      });
    }
    if (url.pathname === "/v1/payment_intents/pi_live_one")
      return Response.json({
        id: "pi_live_one",
        livemode: true,
        status: "succeeded",
        currency: "ron",
        amount: stripeAmount,
        metadata,
        latest_charge: "ch_live_one",
      });
    if (url.pathname === "/v1/charges/ch_live_one")
      return Response.json({
        id: "ch_live_one",
        livemode: true,
        paid: true,
        amount: stripeAmount,
        currency: "ron",
        payment_intent: "pi_live_one",
        amount_refunded: refunded,
        disputed,
      });
    if (url.pathname === "/v1/disputes")
      return Response.json({
        data: [{ id: "dp_live_one", status: disputeStatus }],
        has_more: false,
      });
    if (url.pathname === "/v1/checkout/sessions/cs_live_one")
      return Response.json(previousSession);
    throw Error(`Unexpected Stripe route ${url.pathname}`);
  }
  assert.equal(url.hostname, "live-tests.supabase.co");
  if (url.pathname === "/auth/v1/user")
    return Response.json({
      id: owner,
      email: anonymous ? "" : "agent@example.com",
      is_anonymous: anonymous,
      new_email: signupEmail,
      role: "authenticated",
      aud: "authenticated",
    });
  if (url.pathname === "/rest/v1/properties") {
    assert.equal(
      method,
      "GET",
      "Only the atomic SQL function may change publication after refund",
    );
    assert.equal(url.searchParams.get("owner_id"), `eq.${owner}`);
    return available
      ? Response.json({ ...demo.properties[0], id, owner_id: owner })
      : Response.json({ code: "PGRST116" }, { status: 406 });
  }
  if (url.pathname === "/rest/v1/profiles") return Response.json(demo.profile);
  if (url.pathname.endsWith("/rpc/white_label_manage_property")) {
    assert.equal(headers.get("authorization"), "Bearer user-token");
    const args = JSON.parse(String(init?.body));
    assert.equal(args.p_agent, "22222222-2222-4222-8222-222222222222");
    assert.equal(args.p_id, id);
    return agencyAllowed
      ? Response.json({
          property: { ...demo.properties[0], id, owner_id: args.p_agent },
          profile: { ...demo.profile, id: args.p_agent },
        })
      : Response.json(
          { code: "42501", message: "Access denied" },
          { status: 403 },
        );
  }
  assert.equal(headers.get("authorization"), "Bearer test-service-key");
  if (url.pathname.endsWith("/rpc/activate_property_billing")) {
    active = true;
    activationCalls++;
    return Response.json(true);
  }
  if (
    url.pathname.endsWith("/rpc/property_has_live_access") ||
    url.pathname.endsWith("/rpc/property_has_video_access")
  )
    return Response.json(
      allowed &&
        !(url.pathname.endsWith("/rpc/property_has_video_access") && upgrading),
    );
  if (url.pathname.endsWith("/property_billing_settings"))
    return Response.json({ enabled: active });
  if (url.pathname.endsWith("/rpc/publish_property_photos")) {
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body, {
      listing_id: id,
      agent_id: owner,
      expected_attempt: order.attempt,
      expected_session: order.checkout_session_id,
    });
    if (order.checkout_session_id) assert.equal(expiredSessions, 1);
    order = {
      ...order,
      amount: 0,
      includes_video: false,
      checkout_session_id: null,
      attempt: Number(order.attempt) + 1,
    };
    allowed = true;
    return Response.json({
      published: true,
      allowed: true,
      package: "photos",
      videoIncluded: false,
      paid: false,
    });
  }
  if (url.pathname.endsWith("/rpc/prepare_property_video_upgrade")) {
    preparations++;
    upgrading = true;
    order = {
      ...order,
      includes_video: true,
      amount: 17500,
      attempt: Number(order.attempt) + 1,
    };
    return new Response(null, { status: 204 });
  }
  if (
    url.pathname.endsWith("/rpc/request_property_publication") ||
    url.pathname.endsWith("/rpc/reserve_property_order")
  ) {
    const body = JSON.parse(String(init?.body));
    if (
      order.status === "pending" &&
      !order.checkout_session_id &&
      typeof body.include_video === "boolean"
    )
      order = {
        ...order,
        includes_video: body.include_video,
        amount: body.include_video ? 17500 : 14900,
      };
    return Response.json(
      url.pathname.endsWith("/rpc/request_property_publication")
        ? allowed && !upgrading
          ? { published: true, paid: true }
          : { order }
        : order,
    );
  }
  if (url.pathname.endsWith("/rpc/change_publication_package")) {
    const body = JSON.parse(String(init?.body));
    assert.equal(
      expiredSessions,
      1,
      "The previous checkout is expired before changing the package",
    );
    assert.equal(body.expected_attempt, order.attempt);
    assert.equal(body.expected_session, order.checkout_session_id);
    order = {
      ...order,
      includes_video: body.include_video,
      amount: body.include_video ? 17500 : 14900,
      attempt: Number(order.attempt) + 1,
      checkout_session_id: null,
    };
    return Response.json(order);
  }
  if (url.pathname.endsWith("/rpc/apply_property_payment")) {
    if (failSave) return Response.json({ message: "failed" }, { status: 500 });
    const update = JSON.parse(String(init?.body));
    applications.push(update);
    order.status = update.new_status;
    allowed = update.new_status === "paid";
    return Response.json(update.new_status);
  }
  if (url.pathname === "/rest/v1/property_video_jobs") {
    const enabled = process.env.HIGGSFIELD_ENABLED === "true";
    assert.equal(
      url.searchParams.get("select")?.includes("provider_phase"),
      enabled,
      "The existing checkout must work before the optional video migration is applied",
    );
    return Response.json({
      status: "processing",
      attempts: 1,
      updated_at: new Date().toISOString(),
      ...(enabled ? { provider_phase: "uncertain" } : {}),
    });
  }
  assert.equal(url.pathname, "/rest/v1/property_orders");
  if (method === "PATCH") {
    if (fenceCheckout) return Response.json([]);
    order = { ...order, ...JSON.parse(String(init?.body)) };
    return Response.json(
      headers.get("accept")?.includes("application/vnd.pgrst.object")
        ? order
        : [order],
    );
  }
  return Response.json(order);
};
after(() => {
  globalThis.fetch = realFetch;
});
const req = () =>
  new Request("https://app.example/api/billing/checkout", {
    method: "POST",
    headers: { authorization: "Bearer user-token" },
    body: JSON.stringify({ propertyId: id, amount: 1 }),
  });
const statusReq = () =>
  new Request(`https://app.example/api/billing/checkout?propertyId=${id}`, {
    headers: { authorization: "Bearer user-token" },
  });
const session = (overrides = {}) => ({
  id: "cs_live_one",
  livemode: true,
  mode: "payment",
  payment_status: "paid",
  payment_intent: "pi_live_one",
  currency: "ron",
  amount_total: 17500,
  client_reference_id: orderId,
  metadata,
  ...overrides,
});
function webhook(
  type = "checkout.session.completed",
  object = session(),
  live = true,
) {
  const payload = JSON.stringify({
    id: "evt_live_one",
    livemode: live,
    type,
    created: 1000,
    data: { object },
  });
  const signature = new Stripe(
    "sk_live_fake",
  ).webhooks.generateTestHeaderString({ payload, secret: "whsec_fake_live" });
  return new Request("https://app.example/api/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": signature },
    body: payload,
  });
}
test("live keys can be configured now without enabling charges or the publication gate", async () => {
  process.env.STRIPE_LIVE_PAYMENTS_ENABLED = "false";
  assert.equal((await POST(req())).status, 503);
  const status = await (await GET(statusReq())).json();
  assert.equal(status.mode, "live");
  assert.equal(status.canPurchase, false);
  assert.equal(status.requiresPayment, false);
  assert.equal(activationCalls, 0);
  assert.equal(stripePosts.length, 0);
});
test("live checkout verifies ownership, charges exactly 175 RON, and resumes the same session", async () => {
  available = false;
  assert.equal((await POST(req())).status, 404);
  available = true;
  const result = await POST(req());
  assert.equal(result.status, 200);
  assert.equal(
    (await result.json()).url,
    "https://checkout.stripe.com/c/pay/cs_live_one",
  );
  const params = stripePosts[0];
  assert.equal(params.get("line_items[0][price_data][unit_amount]"), "17500");
  assert.equal(params.get("line_items[0][price_data][currency]"), "ron");
  assert.equal(params.get("payment_intent_data[metadata][order_id]"), orderId);
  assert.equal(params.get("mode"), "payment");
  assert.equal((await POST(req())).status, 200);
  assert.equal(stripePosts.length, 1);
});
test("live launch checks persisted access, and paid or legacy properties are not charged again", async () => {
  const state = await (await GET(statusReq())).json();
  assert.equal(state.requiresPayment, true);
  assert.equal(state.allowed, false);
  allowed = true;
  const included = await (await POST(req())).json();
  assert.equal(included.allowed, true);
  assert.equal(
    included.paid,
    false,
    "An included publication is not a paid Stripe receipt",
  );
  assert.equal(stripePosts.length, 0);
});
test("mismatched test keys and test payment events cannot unlock live purchases", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_wrong";
  assert.equal((await POST(req())).status, 503);
  process.env.STRIPE_SECRET_KEY = "sk_live_fake";
  assert.equal(
    (await WEBHOOK(webhook("checkout.session.completed", session(), false)))
      .status,
    400,
  );
  assert.equal(
    (
      await WEBHOOK(
        webhook("checkout.session.completed", session({ amount_total: 1 })),
      )
    ).status,
    400,
  );
  assert.equal(applications.length, 0);
});
test("verified live payment records entitlement through the atomic database function", async () => {
  assert.equal((await WEBHOOK(webhook())).status, 200);
  assert.deepEqual(applications[0], {
    order_id: orderId,
    intent_id: "pi_live_one",
    new_status: "paid",
    event_created: 1000,
  });
});
test("historical 249 RON receipts still fulfil only their exact saved order", async () => {
  order.amount = 24900;
  stripeAmount = 24900;
  assert.equal(
    (
      await WEBHOOK(
        webhook("checkout.session.completed", session({ amount_total: 24900 })),
      )
    ).status,
    200,
  );
  assert.equal(applications[0].new_status, "paid");
});
test("legacy photo access does not restore a refunded or unpaid video entitlement", async () => {
  allowed = true;
  upgrading = true;
  order.free_photos_granted_at = null;
  order.includes_video = true;
  for (const state of ["pending", "refunded"]) {
    order.status = state;
    const response = await GET(statusReq());
    assert.equal(response.status, 200);
    const status = await response.json();
    assert.equal(status.allowed, false);
    assert.equal(status.pendingVideoUpgrade, true);
  }
});
test("an unpaid old 249 RON session is expired before the new 175 RON checkout", async () => {
  order.amount = 24900;
  order.checkout_session_id = "cs_live_one";
  const response = await POST(req());
  assert.equal(response.status, 200);
  assert.equal(expiredSessions, 1);
  assert.equal(order.amount, 17500);
});
test("refund before checkout completion is resolved from current Stripe state, not the stale event", async () => {
  refunded = 17500;
  assert.equal((await WEBHOOK(webhook())).status, 200);
  assert.equal(applications[0].new_status, "refunded");
  refunded = 3000;
  applications = [];
  assert.equal(
    (
      await WEBHOOK(
        webhook("charge.refunded", { payment_intent: "pi_live_one" } as never),
      )
    ).status,
    200,
  );
  assert.equal(applications[0].new_status, "paid");
});
test("disputes revoke access and a won dispute restores purchase rights without publishing", async () => {
  disputed = true;
  assert.equal(
    (
      await WEBHOOK(
        webhook("charge.dispute.created", {
          payment_intent: "pi_live_one",
        } as never),
      )
    ).status,
    200,
  );
  assert.equal(applications[0].new_status, "disputed");
  disputeStatus = "won";
  assert.equal(
    (
      await WEBHOOK(
        webhook("charge.dispute.closed", {
          payment_intent: "pi_live_one",
        } as never),
      )
    ).status,
    200,
  );
  assert.equal(applications[1].new_status, "paid");
});
test("webhooks keep processing when sales are paused and failed saves are retryable", async () => {
  process.env.STRIPE_LIVE_PAYMENTS_ENABLED = "false";
  failSave = true;
  assert.equal((await WEBHOOK(webhook())).status, 503);
  failSave = false;
  assert.equal((await WEBHOOK(webhook())).status, 200);
  assert.equal(applications.length, 1);
});

test("card checkout uses the saved profile, disables Link and saving, and fixes the price", async () => {
  const response = await POST(
    new Request("https://app.example/api/billing/checkout", {
      method: "POST",
      headers: { authorization: "Bearer user-token" },
      body: JSON.stringify({
        propertyId: id,
        embedded: true,
        email: "forged@example.com",
        name: "Forged contact",
      }),
    }),
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.clientSecret, "cs_live_one_secret_fake");
  assert.equal(body.publishableKey, "pk_live_fake");
  assert.equal(body.url, undefined);
  const params = stripePosts[0];
  assert.equal(params.get("ui_mode"), "elements");
  assert.equal(params.get("redirect_on_completion"), null);
  assert.equal(params.get("customer"), "cus_profile");
  assert.equal(params.get("wallet_options[link][display]"), "never");
  assert.equal(
    params.get("saved_payment_method_options[payment_method_save]"),
    "disabled",
  );
  assert.equal(params.get("payment_intent_data[setup_future_usage]"), null);
  assert.equal(params.get("allowed_payment_method_types[0]"), "card");
  assert.equal(
    params.get("return_url"),
    `https://urmatoarea-proprietate.ro/preview/${id}`,
  );
  for (const field of ["name", "email", "phone"] as const) {
    assert.equal(customerPosts[0].get(field), demo.profile[field].trim());
    assert.equal(body.billingDetails[field], demo.profile[field].trim());
  }
  assert.equal(params.get("success_url"), null);
  assert.equal(params.get("line_items[0][price_data][unit_amount]"), "17500");
});
test("paid publication skips checkout and a missing public key cannot create an embedded charge", async () => {
  const embedded = () =>
    new Request("https://app.example/api/billing/checkout", {
      method: "POST",
      headers: { authorization: "Bearer user-token" },
      body: JSON.stringify({ propertyId: id, embedded: true }),
    });
  delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  assert.equal((await POST(embedded())).status, 503);
  assert.equal(stripePosts.length, 0);
  allowed = true;
  assert.deepEqual(await (await POST(embedded())).json(), {
    published: true,
    paid: true,
  });
  assert.equal(stripePosts.length, 0);
});

test("publication status keeps working before optional Higgsfield activation and exposes recovery state after activation", async () => {
  const status = () =>
    GET(
      new Request(
        `https://app.example/api/billing/checkout?propertyId=${id}&workflow=publish`,
        {
          headers: { authorization: "Bearer user-token" },
        },
      ),
    );
  const before = await status();
  assert.equal(before.status, 200);
  assert.equal((await before.json()).videoNeedsReview, false);
  process.env.HIGGSFIELD_ENABLED = "true";
  const enabled = await status();
  assert.equal(enabled.status, 200);
  assert.equal((await enabled.json()).videoNeedsReview, true);
});

for (const embedded of [false, true]) {
  test(`a complimentary publication fences an in-flight ${embedded ? "embedded" : "hosted"} checkout`, async () => {
    fenceCheckout = true;
    const request = embedded
      ? new Request("https://app.example/api/billing/checkout", {
          method: "POST",
          headers: { authorization: "Bearer user-token" },
          body: JSON.stringify({ propertyId: id, embedded: true }),
        })
      : req();
    const result = await POST(request);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { processing: true });
    assert.equal(expiredSessions, 1);
  });
}

for (const oldMode of ["embedded_page", "hosted_page"]) {
  test(`an open ${oldMode} session is expired before creating card checkout`, async () => {
    order.checkout_session_id = "cs_live_one";
    previousSession.ui_mode = oldMode;
    const response = await POST(
      new Request("https://app.example/api/billing/checkout", {
        method: "POST",
        headers: { authorization: "Bearer user-token" },
        body: JSON.stringify({ propertyId: id, embedded: true }),
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(expiredSessions, 1);
    assert.equal(order.attempt, 2);
    assert.equal(stripePosts.length, 1);
    assert.equal(stripePosts[0].get("ui_mode"), "elements");
  });
}
test("an existing card session is reused and its customer is refreshed from the saved profile", async () => {
  order.checkout_session_id = "cs_live_one";
  previousSession.ui_mode = "elements";
  previousSession.customer = "cus_profile";
  const response = await POST(
    new Request("https://app.example/api/billing/checkout", {
      method: "POST",
      headers: { authorization: "Bearer user-token" },
      body: JSON.stringify({ propertyId: id, embedded: true }),
    }),
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).clientSecret, "cs_live_one_secret_fake");
  assert.equal(stripePosts.length, 0);
  assert.equal(expiredSessions, 0);
  assert.equal(customerPosts[0].get("name"), demo.profile.name);
});
test("a completed old embedded session waits for reconciliation instead of offering another charge", async () => {
  order.checkout_session_id = "cs_live_one";
  previousSession.status = "complete";
  const response = await POST(
    new Request("https://app.example/api/billing/checkout", {
      method: "POST",
      headers: { authorization: "Bearer user-token" },
      body: JSON.stringify({ propertyId: id, embedded: true }),
    }),
  );
  assert.deepEqual(await response.json(), { processing: true });
  assert.equal(expiredSessions, 0);
  assert.equal(stripePosts.length, 0);
  assert.equal(customerPosts.length, 0);
});

const photoRequest = (publishFree = true) =>
  new Request("https://app.example/api/billing/checkout", {
    method: "POST",
    headers: { authorization: "Bearer user-token" },
    body: JSON.stringify({
      propertyId: id,
      embedded: true,
      package: "photos",
      publishFree,
      amount: 1,
      includes_video: true,
    }),
  });

test("photos publish from the signup session without email confirmation or a Stripe charge", async () => {
  anonymous = true;
  signupEmail = "agent@example.com";
  delete process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_CHECKOUT_MODE = "off";
  const response = await POST(photoRequest());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.package, "photos");
  assert.equal(body.published, true);
  assert.equal(body.paid, false);
  assert.equal(order.amount, 0);
  assert.equal(order.includes_video, false);
  assert.equal(stripePosts.length, 0);
  assert.equal(customerPosts.length, 0);
  const refreshed = await GET(
    new Request(
      `https://app.example/api/billing/checkout?propertyId=${id}&workflow=publish`,
      {
        headers: { authorization: "Bearer user-token" },
      },
    ),
  );
  assert.equal(refreshed.status, 200);
  assert.deepEqual(await refreshed.json(), {
    enabled: false,
    mode: "off",
    allowed: true,
    paid: false,
    published: true,
    package: "photos",
    videoIncluded: false,
    upgradeAvailable: true,
    publicPath: `/p/${demo.properties[0].slug}`,
  });
});

test("an anonymous browser that has not submitted a registration cannot publish", async () => {
  anonymous = true;
  const response = await POST(photoRequest());
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Finalizează înscrierea/);
  assert.equal(allowed, false);
});

test("switching to free photos expires the existing video checkout before publication", async () => {
  order.checkout_session_id = "cs_live_one";
  const response = await POST(photoRequest());
  assert.equal(response.status, 200);
  assert.equal(expiredSessions, 1);
  assert.equal(order.attempt, 2);
  assert.equal(order.checkout_session_id, null);
  assert.equal((await response.json()).published, true);
  assert.equal(stripePosts.length, 0);
});

test("a request from an old photo checkout screen requires an explicit free publish action", async () => {
  const response = await POST(photoRequest(false));
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /Reîncarcă pagina/);
  assert.equal(order.amount, 17500);
  assert.equal(stripePosts.length, 0);
});

test("free publication status remains available when live Stripe is not configured", async () => {
  delete process.env.STRIPE_SECRET_KEY;
  const response = await GET(statusReq());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).canPurchase, false);
  assert.equal(activationCalls, 0);
  assert.equal((await POST(photoRequest())).status, 200);
  assert.equal(stripePosts.length, 0);
});

test("a completing old payment prevents package switching and never offers a second charge", async () => {
  order.checkout_session_id = "cs_live_one";
  previousSession.status = "complete";
  assert.deepEqual(await (await POST(photoRequest())).json(), {
    processing: true,
  });
  assert.equal(stripePosts.length, 0);
  assert.equal(expiredSessions, 0);
  assert.equal(order.amount, 17500);
});

test("a verified 149 RON payment is accepted only for an exact photo-only order", async () => {
  order.amount = 14900;
  order.includes_video = false;
  stripeAmount = 14900;
  const response = await WEBHOOK(
    webhook("checkout.session.completed", session({ amount_total: 14900 })),
  );
  assert.equal(response.status, 200);
  assert.equal(applications.length, 1);
  assert.equal(applications[0].new_status, "paid");
});

test("a 149 RON receipt cannot fulfil the video package even when other identifiers match", async () => {
  order.amount = 14900;
  order.includes_video = true;
  stripeAmount = 14900;
  const response = await WEBHOOK(
    webhook("checkout.session.completed", session({ amount_total: 14900 })),
  );
  assert.equal(response.status, 400);
  assert.equal(applications.length, 0);
});

test("adding video to a free photo publication opens card checkout and reuses it on retry", async () => {
  order = {
    ...order,
    includes_video: false,
    amount: 0,
    free_photos_granted_at: new Date().toISOString(),
  };
  allowed = true;
  const request = () =>
    new Request("https://app.example/api/billing/checkout", {
      method: "POST",
      headers: { authorization: "Bearer user-token" },
      body: JSON.stringify({
        propertyId: id,
        package: "video",
        embedded: true,
      }),
    });
  const first = await POST(request());
  assert.equal(first.status, 200);
  assert.equal((await first.json()).amount, 17500);
  assert.equal(preparations, 1);
  assert.equal(stripePosts.length, 1);
  assert.equal(order.status, "pending");
  previousSession = {
    ...previousSession,
    ui_mode: "elements",
    customer: "cus_profile",
  };
  const again = await POST(request());
  assert.equal(again.status, 200);
  assert.equal(preparations, 1);
  assert.equal(stripePosts.length, 1);
});

test("an authorized agency manager can open video checkout for the agent, and a revoked membership cannot charge", async () => {
  const agent = "22222222-2222-4222-8222-222222222222";
  order = { ...order, owner_id: agent };
  const request = () =>
    new Request("https://app.example/api/billing/checkout", {
      method: "POST",
      headers: { authorization: "Bearer user-token" },
      body: JSON.stringify({
        propertyId: id,
        ownerId: agent,
        package: "video",
        embedded: true,
      }),
    });
  assert.equal((await POST(request())).status, 403);
  assert.equal(stripePosts.length, 0);
  agencyAllowed = true;
  assert.equal((await POST(request())).status, 200);
  assert.equal(stripePosts.length, 1);
  assert.equal(stripePosts[0].get("metadata[owner_id]"), agent);
  agencyAllowed = false;
  assert.equal((await POST(request())).status, 403);
  assert.equal(stripePosts.length, 1);
});
