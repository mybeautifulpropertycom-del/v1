import assert from "node:assert/strict";
import { test } from "node:test";
import {
  promotionEmailPayload,
  runPromotionEmailWorker,
  type PromotionEmailJob,
} from "../src/lib/promotion-emails";
import type { LeadEmailPayload } from "../src/lib/lead-notifications";

const site = "https://urmatoarea-proprietate.ro";
const env = {
  RESEND_API_KEY: "test-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service",
  NEXT_PUBLIC_SUPABASE_URL: "https://promotion-test.supabase.co",
  NEXT_PUBLIC_SITE_URL: site,
};
const job: PromotionEmailJob = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  lease_token: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  recipient: "private-login@example.com",
  email_payload: null,
  details: { fullName: "Maria Ionescu" },
};

test("promotion follow-up keeps the requested letter, subject, shared design and a single action to My Properties", () => {
  const payload = promotionEmailPayload(job, site);
  assert.equal(
    payload.subject,
    "O proprietate frumoasă merită să fie descoperită",
  );
  assert.deepEqual(payload.to, [job.recipient]);
  assert.equal(
    payload.from,
    "Următoarea Proprietate <contact@urmatoarea-proprietate.ro>",
  );
  assert.equal(payload.reply_to, "contact@urmatoarea-proprietate.ro");
  for (const text of [
    "Bună, Maria Ionescu,",
    "Chiar și o proprietate care are multe de oferit poate trece neobservată atunci când este prezentată alături de sute de alte anunțuri.",
    "Undeva, cineva caută poate exact locuința pe care tu o vinzi sau o închiriezi. Tot ce lipsește este oportunitatea de a o descoperi.",
    "De aceea, pe Următoarea Proprietate ai posibilitatea de a-ți promova anunțurile și de a le oferi mai multă vizibilitate.",
    "Pentru că fiecare proprietate merită șansa de a fi descoperită de persoana potrivită.",
    "Cu drag,\nEchipa Următoarea Proprietate",
  ])
    assert.ok(payload.text.includes(text), text);
  assert.equal(
    payload.html.split("Descoperă opțiunile de promovare").length - 1,
    1,
  );
  assert.match(payload.html, /mso-hide:all/);
  assert.match(payload.html, /background:#193f31/);
  assert.match(payload.html, /max-width:640px/);
  assert.match(payload.html, /bgcolor="#d96947"/);
  assert.ok(payload.html.includes(`href="${site}/panou"`));
  assert.ok(
    payload.text.includes(`Descoperă opțiunile de promovare: ${site}/panou`),
  );
  assert.doesNotMatch(
    payload.html,
    /<script|<iframe|access_token|token_hash|payment_intent|fonts\.google/,
  );
  assert.ok(Buffer.byteLength(payload.html) < 100 * 1024);
});

test("untrusted names and addresses cannot inject HTML, headers or a different action origin", () => {
  const payload = promotionEmailPayload(
    { ...job, details: { fullName: '<img src=x onerror="bad">\r\nNume' } },
    site,
  );
  assert.match(payload.html, /&lt;img/);
  assert.doesNotMatch(payload.html, /<img src=x/);
  assert.match(
    promotionEmailPayload({ ...job, details: { fullName: "" } }, site).text,
    /^Bună,/,
  );
  for (const origin of [
    "http://example.com",
    "https://user:pass@example.com",
    "https://example.com/path",
    "https://example.com/?token=bad",
  ])
    assert.throws(() => promotionEmailPayload(job, origin));
  assert.throws(() =>
    promotionEmailPayload(
      { ...job, recipient: "a@example.com\r\nBcc: other@example.com" },
      site,
    ),
  );
});

test("promotion retries reuse the frozen provider payload and stable key, including non-retryable failures", async () => {
  let frozen: LeadEmailPayload | null = null;
  const sends: { key: string | null; body: unknown }[] = [];
  const finishes: Record<string, unknown>[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input),
      body = JSON.parse(String(init?.body || "{}"));
    if (url.endsWith("/rpc/claim_promotion_emails"))
      return Response.json([{ ...job, email_payload: frozen }]);
    if (url.endsWith("/rpc/begin_promotion_email")) {
      frozen ||= body.delivery_payload;
      return Response.json(frozen);
    }
    if (url.endsWith("/rpc/finish_promotion_email")) {
      finishes.push(body);
      return Response.json(true);
    }
    if (url === "https://api.resend.com/emails") {
      sends.push({
        key: new Headers(init?.headers).get("Idempotency-Key"),
        body,
      });
      if (sends.length === 1)
        return Response.json({ error: "temporary" }, { status: 429 });
      if (sends.length === 2)
        return Response.json({ id: "provider-promotion" });
      return Response.json({ error: "invalid" }, { status: 400 });
    }
    throw new Error("Unexpected request");
  };
  assert.equal((await runPromotionEmailWorker({ env, fetcher })).sent, 0);
  assert.equal(
    (
      await runPromotionEmailWorker({
        env: {
          ...env,
          RESEND_FROM_EMAIL: "changed@example.com",
          NEXT_PUBLIC_SITE_URL: "https://changed.example",
        },
        fetcher,
      })
    ).sent,
    1,
  );
  assert.deepEqual(sends[0], sends[1]);
  assert.equal(sends[0].key, `promotion-email/${job.id}`);
  assert.equal(finishes[0].failure_code, "provider_http_429");
  assert.equal(finishes[1].delivered_id, "provider-promotion");
  assert.equal((await runPromotionEmailWorker({ env, fetcher })).sent, 0);
  assert.equal(finishes[2].retryable, false);
});

test("unconfigured, uninstalled, stale and invalid promotion jobs do not contact the provider", async () => {
  let providerCalls = 0;
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/rpc/claim_promotion_emails"))
      return Response.json([job]);
    if (url.endsWith("/rpc/begin_promotion_email")) return Response.json(null);
    providerCalls++;
    throw new Error("Unexpected request");
  };
  assert.equal(
    (await runPromotionEmailWorker({ env: {}, fetcher })).configured,
    false,
  );
  assert.equal((await runPromotionEmailWorker({ env, fetcher })).sent, 0);
  assert.equal(
    (
      await runPromotionEmailWorker({
        env,
        fetcher: async () =>
          Response.json({ code: "PGRST202" }, { status: 404 }),
      })
    ).configured,
    false,
  );
  const invalidFetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/rpc/claim_promotion_emails"))
      return Response.json([{ ...job, details: null }]);
    if (String(input).endsWith("/rpc/finish_promotion_email")) {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.failure_code, "invalid_promotion_details");
      assert.equal(body.retryable, false);
      return Response.json(true);
    }
    providerCalls++;
    throw new Error("Unexpected request");
  };
  assert.equal(
    (await runPromotionEmailWorker({ env, fetcher: invalidFetcher })).sent,
    0,
  );
  assert.equal(providerCalls, 0);
});
