import assert from "node:assert/strict";
import { test } from "node:test";
import {
  inquiryEmailPayload,
  runInquiryEmailWorker,
} from "../src/lib/inquiry-emails";
import { validateInquiry } from "../src/lib/validation";
import type { LeadEmailPayload } from "../src/lib/lead-notifications";

const site = "https://urmatoarea-proprietate.ro";
const env = {
  RESEND_API_KEY: "test-provider-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  NEXT_PUBLIC_SUPABASE_URL: "https://test.supabase.co",
  NEXT_PUBLIC_SITE_URL: site,
};
const job = {
  inquiry_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  lease_token: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  cancel_token: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  recipient: "buyer@example.com",
  sequence_step: "confirmation" as const,
  preferred_date: "2027-02-01",
  details: {
    property: {
      title: "Apartamentul din Traian <test>",
      slug: "abc",
      address_slug: "strada-traian-15",
      type: "Condo" as const,
      transaction: "rent" as const,
      location: "Strada Traian 15",
      city: "București",
      price: 450,
      currency: "EUR" as const,
      area: 60,
      area_unit: "sqm" as const,
      bedrooms: 2,
      bathrooms: 1,
      construction_year: 2000,
      floor: 2,
      total_floors: 5,
      amenities: ["Balcon", "Lift", "<test>"],
    },
    contact: {
      name: "Mara Ionescu",
      agency: "",
      phone: "+40 700 000 000",
      email: "public@example.com",
      role: "owner" as const,
    },
  },
};

test("buyer confirmation uses a viewing or contact subject and lists all verified public details", () => {
  const confirmation = inquiryEmailPayload(job, site);
  assert.equal(confirmation.subject, "Am primit cererea de vizionare");
  assert.deepEqual(confirmation.to, ["buyer@example.com"]);
  assert.equal(confirmation.reply_to, "public@example.com");
  for (const text of [
    "Strada Traian 15, București",
    "Data preferată",
    "Etaj: 2 din 5",
    "450",
    "Balcon",
    "Lift",
    "Mara Ionescu",
    "+40 700 000 000",
    "Vă mulțumim!",
  ])
    assert.ok(confirmation.text.includes(text), text);
  assert.ok(confirmation.html.includes("&lt;test&gt;"));
  assert.ok(!confirmation.html.includes("<test>"));
  assert.ok(confirmation.text.includes(`${site}/strada-traian-15`));
  assert.ok(
    confirmation.text.includes(`opreste-email?cod=${job.cancel_token}`),
  );
  const contact = inquiryEmailPayload(
    { ...job, preferred_date: null, cancel_token: null },
    site,
  );
  assert.equal(contact.subject, "Am primit mesajul dumneavoastră");
  assert.ok(!contact.text.includes("opreste-email"));
  assert.ok(!contact.text.includes("Data preferată"));
});

test("follow-ups reflect the offer and only use amenities indicated by the listing", () => {
  const followupJob = { ...job, sequence_step: "followup" as const };
  const rented = inquiryEmailPayload(followupJob, site);
  assert.match(rented.subject, /^De ce să închiriezi/);
  assert.match(rented.text, /cafea pe balcon/);
  assert.doesNotMatch(rented.text, /piscină/);
  const sold = inquiryEmailPayload(
    {
      ...followupJob,
      details: {
        ...job.details,
        property: {
          ...job.details.property,
          transaction: "sale",
          amenities: [],
        },
      },
    },
    site,
  );
  assert.match(sold.subject, /^De ce să cumperi/);
  assert.doesNotMatch(sold.text, /balcon/i);
});

test("inquiry delivery uses one frozen Resend payload and a distinct key for each stage", async () => {
  let step: "confirmation" | "followup" = "confirmation";
  let stored: LeadEmailPayload | null = null;
  const sends: { key: string | null; body: string }[] = [];
  const finishes: Record<string, unknown>[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/rpc/claim_inquiry_emails"))
      return Response.json([
        { ...job, sequence_step: step, email_payload: stored },
      ]);
    if (url.includes("/inquiry_email_sequences?")) {
      stored = JSON.parse(String(init?.body)).email_payload;
      return Response.json({ email_payload: stored });
    }
    if (url.includes("/rpc/finish_inquiry_email")) {
      finishes.push(JSON.parse(String(init?.body)));
      return Response.json(true);
    }
    if (url === "https://api.resend.com/emails") {
      sends.push({
        key: new Headers(init?.headers).get("Idempotency-Key"),
        body: String(init?.body),
      });
      return sends.length === 1
        ? Response.json({}, { status: 429 })
        : Response.json({ id: "accepted" });
    }
    throw new Error("Unexpected request");
  };
  assert.equal((await runInquiryEmailWorker({ env, fetcher })).sent, 0);
  assert.equal(
    (
      await runInquiryEmailWorker({
        env: { ...env, NEXT_PUBLIC_SITE_URL: "https://changed.example.com" },
        fetcher,
      })
    ).sent,
    1,
  );
  assert.deepEqual(sends[0], sends[1]);
  assert.equal(finishes[0].retryable, true);
  assert.equal(finishes[1].delivered_id, "accepted");
  step = "followup";
  stored = null;
  assert.equal((await runInquiryEmailWorker({ env, fetcher })).sent, 1);
  assert.equal(sends[1].key, `inquiry-confirmation/${job.inquiry_id}`);
  assert.equal(sends[2].key, `inquiry-followup/${job.inquiry_id}`);
});

test("only an explicit boolean opt-in enables a follow-up", () => {
  const form = {
    slug: "abc",
    name: "Test User",
    email: "buyer@example.com",
    phone: "",
    message: "A message for this property",
  };
  for (const value of [undefined, false, "true", 1, true]) {
    const result = validateInquiry({ ...form, wantsFollowup: value });
    assert.ok(result.ok);
    assert.equal(result.value.wantsFollowup, value === true);
  }
});
