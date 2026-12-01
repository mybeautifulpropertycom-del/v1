import assert from "node:assert/strict";
import { test } from "node:test";
import {
  inquiryEmailPayload,
  runInquiryEmailWorker,
} from "../src/lib/inquiry-emails";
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
  assert.doesNotMatch(confirmation.text, /opreste-email|reamintire/);
  assert.doesNotMatch(confirmation.html, /opreste-email|reamintire/);
  const contact = inquiryEmailPayload({ ...job, preferred_date: null }, site);
  assert.equal(contact.subject, "Am primit mesajul dumneavoastră");
  assert.ok(!contact.text.includes("opreste-email"));
  assert.ok(!contact.text.includes("Data preferată"));
});

test("the viewing reminder includes the requested date and public contact details", () => {
  const reminder = inquiryEmailPayload(
    { ...job, sequence_step: "followup" },
    site,
  );
  assert.equal(
    reminder.subject,
    "Detalii despre cererea ta de vizionare pentru Apartamentul din Traian <test>",
  );
  for (const value of [
    "Data preferată pentru vizionare",
    "Strada Traian 15, București",
    "Mara Ionescu",
    "+40 700 000 000",
    "public@example.com",
  ])
    assert.ok(reminder.text.includes(value), value);
  assert.doesNotMatch(
    reminder.text,
    /De ce să|Vezi proprietatea|Dotări și facilități|Balcon|Preț/,
  );
  assert.doesNotMatch(
    reminder.html,
    /<test>|Vezi proprietatea|Dotări și facilități|Preț/,
  );
});

test("the contact form follow-up refers to the submitted message and its property", () => {
  const followup = inquiryEmailPayload(
    { ...job, sequence_step: "followup", preferred_date: null },
    site,
  );
  assert.equal(
    followup.subject,
    "Detalii despre mesajul tău pentru Apartamentul din Traian <test>",
  );
  assert.match(followup.text, /mesajului transmis/);
  assert.match(followup.text, /public@example.com/);
  assert.doesNotMatch(
    followup.text,
    /vizionare|opreste-email|reamintire|De ce să/,
  );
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
        {
          ...job,
          preferred_date: null,
          sequence_step: step,
          email_payload: stored,
        },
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

test("a frozen legacy promotional follow-up is retired without calling Resend", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    calls += 1;
    if (url.includes("/rpc/claim_inquiry_emails"))
      return Response.json([
        {
          ...job,
          sequence_step: "followup",
          consented_at: "2026-11-27T01:15:00Z",
          email_payload: { subject: "De ce să cumperi" },
        },
      ]);
    if (url.includes("/rpc/finish_inquiry_email")) {
      assert.equal(
        JSON.parse(String(init?.body)).failure_code,
        "followup_replaced",
      );
      return Response.json(true);
    }
    assert.fail(`Unexpected request to ${url}`);
  };
  assert.equal((await runInquiryEmailWorker({ env, fetcher })).sent, 0);
  assert.equal(calls, 2);
});
