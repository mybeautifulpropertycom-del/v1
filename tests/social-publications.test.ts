import assert from "node:assert/strict";
import { test } from "node:test";
import { demoWorkspace } from "../src/lib/demo";
import {
  socialPublicationConfiguration,
  socialPublicationPayload,
  runSocialPublicationWorker,
  type SocialPublicationPayload,
} from "../src/lib/social-publications";

process.env.NEXT_PUBLIC_SITE_URL = "https://urmatoarea-proprietate.ro";
const env = {
  SOCIAL_AUTOPUBLISH_ENABLED: "true",
  MAKE_SOCIAL_WEBHOOK_URL: "https://hook.eu1.make.com/test-only-webhook-123456",
  MAKE_SOCIAL_WEBHOOK_API_KEY: "test-only-api-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  NEXT_PUBLIC_SUPABASE_URL: "https://social-test.supabase.co",
  NEXT_PUBLIC_SITE_URL: "https://urmatoarea-proprietate.ro",
};
const eventId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const propertyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function property() {
  return {
    ...demoWorkspace().properties[0],
    id: propertyId,
    owner_id: "11111111-1111-4111-8111-111111111111",
    slug: "social-test-home",
    images: Array.from(
      { length: 40 },
      (_, i) => `https://photos.example/${i}.webp`,
    ),
    website_copy: {
      description: 'O casă cu "grădină".\nUn spațiu pentru familie. O terasă.',
    },
  };
}
const contact = {
  name: "Agent Proprietar",
  agency: "Agenția Publică",
  phone: "+40 700 000 000",
  email: "private-contact@example.com",
};

test("social publication requires explicit activation, the platform origin and a genuine Make HTTPS endpoint", () => {
  assert.ok(socialPublicationConfiguration(env));
  for (const change of [
    { SOCIAL_AUTOPUBLISH_ENABLED: "false" },
    { MAKE_SOCIAL_WEBHOOK_API_KEY: "" },
    { MAKE_SOCIAL_WEBHOOK_API_KEY: "key\r\nInjected: yes" },
    { NEXT_PUBLIC_SITE_URL: "https://white-label.example" },
    {
      MAKE_SOCIAL_WEBHOOK_URL:
        "http://hook.eu1.make.com/test-only-webhook-123456",
    },
    {
      MAKE_SOCIAL_WEBHOOK_URL:
        "https://hook.eu1.make.com.evil.example/test-only-webhook-123456",
    },
    {
      MAKE_SOCIAL_WEBHOOK_URL:
        "https://hook.eu1.make.com/test-only-webhook-123456?secret=x",
    },
    {
      MAKE_SOCIAL_WEBHOOK_URL:
        "https://someone@hook.eu1.make.com/test-only-webhook-123456",
    },
    {
      MAKE_SOCIAL_WEBHOOK_URL:
        "https://hook.eu1.make.com:444/test-only-webhook-123456",
    },
  ])
    assert.equal(socialPublicationConfiguration({ ...env, ...change }), null);
});

test("social payload retains every gallery photo, exact text escaping, the owner's contact and no email", () => {
  const payload = socialPublicationPayload(eventId, property(), contact);
  assert.equal(payload.event_type, "property.published");
  assert.equal(payload.is_test, false);
  assert.equal(payload.image_count, 40);
  assert.deepEqual(
    payload.images.map((image) => image.position),
    Array.from({ length: 40 }, (_, i) => i + 1),
  );
  assert.equal(payload.images[39].url, "https://photos.example/39.webp");
  assert.match(
    payload.post_text,
    /Agent Proprietar\nAgenția Publică\nTelefon \/ WhatsApp: \+40 700 000 000/,
  );
  assert.ok(!JSON.stringify(payload).includes(contact.email));
  assert.equal(JSON.parse(payload.post_text_json), payload.post_text);
  assert.ok(payload.post_text.includes('O casă cu "grădină".\n'));
  assert.ok(payload.post_text.endsWith(payload.property_url));
  assert.throws(() =>
    socialPublicationPayload(
      eventId,
      { ...property(), status: "draft" },
      contact,
    ),
  );
  assert.throws(() =>
    socialPublicationPayload(
      eventId,
      { ...property(), images: ["http://photos.example/image.jpg"] },
      contact,
    ),
  );
});

async function runCase(
  options: {
    response?: () => Promise<Response>;
    begin?: boolean;
    published?: boolean;
    stored?: SocialPublicationPayload | null;
    propertyReadError?: boolean;
  } = {},
) {
  const outcomes: string[] = [];
  const requests: Record<string, unknown>[] = [];
  let begins = 0;
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (url.pathname === "/rest/v1/rpc/claim_social_publications")
      return Response.json([
        {
          id: eventId,
          property_id: propertyId,
          lease_token: "lease-one",
          payload: options.stored || null,
        },
      ]);
    if (url.pathname === "/rest/v1/properties") {
      if (options.propertyReadError)
        return Response.json({ message: "unavailable" }, { status: 503 });
      return Response.json({
        ...property(),
        status: options.published === false ? "draft" : "published",
      });
    }
    if (url.pathname === "/rest/v1/profiles") {
      assert.equal(url.searchParams.get("select"), "name,agency,phone");
      return Response.json(contact);
    }
    if (url.pathname === "/rest/v1/rpc/begin_social_publication_delivery") {
      begins += 1;
      return Response.json(
        options.begin === false ? null : body.delivery_payload,
      );
    }
    if (url.pathname === "/rest/v1/rpc/finish_social_publication_delivery") {
      outcomes.push(body.outcome);
      return Response.json(true);
    }
    assert.equal(url.href, env.MAKE_SOCIAL_WEBHOOK_URL);
    assert.equal(
      begins,
      1,
      "A durable begin must precede the external request",
    );
    assert.equal(init?.redirect, "error");
    assert.equal(
      new Headers(init?.headers).get("x-make-apikey"),
      env.MAKE_SOCIAL_WEBHOOK_API_KEY,
    );
    requests.push(body);
    return options.response
      ? options.response()
      : new Response("Accepted", { status: 200 });
  };
  const result = await runSocialPublicationWorker({ env, fetcher });
  return { result, outcomes, requests, begins };
}

test("worker marks Make acknowledgements as accepted, never as published", async () => {
  const result = await runCase();
  assert.equal(result.requests.length, 1);
  assert.deepEqual(result.outcomes, ["accepted"]);
  assert.deepEqual(result.result, {
    configured: true,
    processed: 1,
    accepted: 1,
  });
});

test("lost reservations, unavailable properties and recoverable preparation failures do not call Make", async () => {
  let result = await runCase({ begin: false });
  assert.equal(result.requests.length, 0);
  result = await runCase({ published: false });
  assert.deepEqual(result.outcomes, ["skipped"]);
  assert.equal(result.begins, 0);
  result = await runCase({ propertyReadError: true });
  assert.deepEqual(result.outcomes, ["queued"]);
  assert.equal(result.requests.length, 0);
});

test("network timeouts, 5xx and misleading HTML acknowledgements are held without automatic resend", async () => {
  for (const response of [
    async () => {
      throw new Error("network timeout");
    },
    async () => new Response("upstream failure", { status: 502 }),
    async () => new Response("<html>sign in</html>", { status: 200 }),
  ]) {
    const result = await runCase({ response });
    assert.equal(result.requests.length, 1);
    assert.deepEqual(result.outcomes, ["uncertain"]);
    assert.equal(result.result.accepted, 0);
  }
  const rejected = await runCase({
    response: async () => new Response("Unauthorized", { status: 401 }),
  });
  assert.deepEqual(rejected.outcomes, ["rejected"]);
});

test("a previously frozen payload survives later price, description and profile edits", async () => {
  const frozen = socialPublicationPayload(
    eventId,
    { ...property(), price: 123000 },
    { ...contact, name: "Numele inițial" },
  );
  const result = await runCase({ stored: frozen });
  assert.deepEqual(result.requests, [frozen]);
  assert.ok(String(result.requests[0].post_text).includes("Numele inițial"));
});

test("disabled workers make no database or webhook calls", async () => {
  const result = await runSocialPublicationWorker({
    env: { ...env, SOCIAL_AUTOPUBLISH_ENABLED: "false" },
    fetcher: async () => {
      throw new Error("Unexpected request");
    },
  });
  assert.deepEqual(result, {
    configured: false,
    processed: 0,
    accepted: 0,
    configuration_issues: ["SOCIAL_AUTOPUBLISH_ENABLED"],
  });
});

test("worker configuration diagnostics identify missing or invalid settings without exposing values or making requests", async () => {
  let requests = 0;
  for (const [name, invalid] of [
    ["SOCIAL_AUTOPUBLISH_ENABLED", "enabled-but-not-true"],
    ["MAKE_SOCIAL_WEBHOOK_API_KEY", "invalid\r\nprivate-test-key"],
    ["SUPABASE_SERVICE_ROLE_KEY", ""],
    ["NEXT_PUBLIC_SUPABASE_URL", " "],
    [
      "MAKE_SOCIAL_WEBHOOK_URL",
      "https://someone:private-test-key@hook.eu1.make.com/test-only-webhook-123456",
    ],
    ["MAKE_SOCIAL_WEBHOOK_URL", "not-a-url-private-test-key"],
    ["NEXT_PUBLIC_SITE_URL", "https://white-label.example"],
    ["NEXT_PUBLIC_SITE_URL", ""],
  ]) {
    const result = await runSocialPublicationWorker({
      env: { ...env, [name]: invalid },
      fetcher: async () => {
        requests++;
        throw new Error("Unexpected request");
      },
    });
    assert.deepEqual(result, {
      configured: false,
      processed: 0,
      accepted: 0,
      configuration_issues: [name],
    });
    const diagnostic = JSON.stringify(result);
    for (const sensitive of [
      env.MAKE_SOCIAL_WEBHOOK_API_KEY,
      env.SUPABASE_SERVICE_ROLE_KEY,
      env.MAKE_SOCIAL_WEBHOOK_URL,
      "private-test-key",
    ])
      assert.ok(!diagnostic.includes(sensitive));
  }
  assert.equal(requests, 0);
});
