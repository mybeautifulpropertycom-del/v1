import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../src/app/api/notifications/worker/route";

test("the shared notification worker authenticates before access and isolates onboarding queue failures", async () => {
  const keys = [
    "CRON_SECRET",
    "RESEND_API_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SITE_URL",
    "SOCIAL_AUTOPUBLISH_ENABLED",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  const secret = "test-worker-secret-with-at-least-32-characters";
  let welcomeFailure = false;
  let promotionFailure = false;
  Object.assign(process.env, {
    CRON_SECRET: secret,
    RESEND_API_KEY: "test-resend-key",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
    NEXT_PUBLIC_SUPABASE_URL: "https://worker-test.supabase.co",
    NEXT_PUBLIC_SITE_URL: "https://urmatoarea-proprietate.ro",
    SOCIAL_AUTOPUBLISH_ENABLED: "false",
  });
  globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (!url.startsWith("https://worker-test.supabase.co/rest/v1/rpc/claim_"))
      throw new Error("Unexpected request; no provider delivery is allowed.");
    if (welcomeFailure && url.endsWith("claim_welcome_emails"))
      return Response.json({ code: "test-error" }, { status: 500 });
    if (promotionFailure && url.endsWith("claim_promotion_emails"))
      return Response.json({ code: "test-error" }, { status: 500 });
    return Response.json([]);
  };
  try {
    const request = (authorized: boolean) =>
      new Request(
        "https://urmatoarea-proprietate.ro/api/notifications/worker",
        {
          method: "POST",
          headers: authorized ? { authorization: `Bearer ${secret}` } : {},
        },
      );
    assert.equal((await POST(request(false))).status, 401);
    assert.equal(calls.length, 0);
    const result = await POST(request(true));
    assert.equal(result.status, 200);
    const success = await result.json();
    assert.deepEqual(success.welcome, {
      configured: true,
      processed: 0,
      sent: 0,
    });
    assert.deepEqual(success.promotion, {
      configured: true,
      processed: 0,
      sent: 0,
    });
    for (const queue of [
      "lead",
      "inquiry",
      "publication",
      "welcome",
      "promotion",
    ])
      assert.ok(calls.some((url) => url.endsWith(`claim_${queue}_emails`)));
    welcomeFailure = true;
    const isolated = await POST(request(true));
    assert.equal(isolated.status, 200);
    const body = await isolated.json();
    assert.deepEqual(body.welcome, { error: "queue_unavailable" });
    assert.deepEqual(body.publication, {
      configured: true,
      processed: 0,
      sent: 0,
    });
    assert.equal(body.inquiry.configured, true);
    welcomeFailure = false;
    promotionFailure = true;
    const promotionIsolated = await POST(request(true));
    assert.equal(promotionIsolated.status, 200);
    const promotionBody = await promotionIsolated.json();
    assert.deepEqual(promotionBody.promotion, { error: "queue_unavailable" });
    assert.deepEqual(promotionBody.welcome, {
      configured: true,
      processed: 0,
      sent: 0,
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
