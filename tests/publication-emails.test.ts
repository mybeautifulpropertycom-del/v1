import assert from "node:assert/strict";
import { test } from "node:test";
import {
  publicationEmailPayload,
  runPublicationEmailWorker,
  type PublicationEmailJob,
} from "../src/lib/publication-emails";
import { type LeadEmailPayload } from "../src/lib/lead-notifications";

const site = "https://urmatoarea-proprietate.ro";
const env = {
  RESEND_API_KEY: "test-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service",
  NEXT_PUBLIC_SUPABASE_URL: "https://email-test.supabase.co",
  NEXT_PUBLIC_SITE_URL: site,
};
export const publicationJob: PublicationEmailJob = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  lease_token: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  recipient: "login@example.com",
  kind: "confirmation",
  email_payload: null,
  details: {
    recipientName: "Mara Ionescu",
    agencyName: "Agenția Verde",
    publishedAt: "2026-12-27T12:00:00Z",
    contact: {
      name: "Mara Ionescu",
      agency: "Agenția Verde",
      phone: "+40 700 000 000",
      email: "public@example.com",
      role: "agent",
    },
    property: {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      slug: "apartament-publicat",
      address_slug: "apartament-de-vanzare-2-camere/strada-test-10-bucuresti",
      title: "Apartament cu balcon <test>",
      description:
        "Un apartament luminos, cu balcon și camere bine proporționate.",
      location: "Strada Test 10, București",
      city: "București",
      county: "Ilfov",
      type: "Condo",
      transaction: "sale",
      price: 250000,
      currency: "EUR",
      area: 65,
      area_unit: "sqm",
      floor: 2,
      total_floors: 5,
      construction_year: 2020,
      bedrooms: 2,
      bathrooms: 1,
      amenities: ["Balcon", "Lift", "Balcon", "<script>alert(1)</script>"],
      images: ["/images/villa.jpg"],
      template: "editorial",
    },
  },
};

test("publication receipt includes subject, preheader, details and the same public button and full URL", () => {
  const p = publicationEmailPayload(publicationJob, site);
  assert.equal(p.subject, "Anunțul a fost publicat cu succes");
  assert.deepEqual(p.to, ["login@example.com"]);
  assert.equal(
    p.from,
    "Următoarea Proprietate <contact@urmatoarea-proprietate.ro>",
  );
  assert.equal(p.reply_to, "contact@urmatoarea-proprietate.ro");
  assert.match(p.html, /mso-hide:all/);
  assert.match(p.html, /este online/);
  for (const value of [
    "Mara Ionescu",
    "250.000 EUR",
    "Preț de vânzare",
    "Etaj: 2 din 5",
    "65 m²",
    "2020",
    "Dormitoare: 2",
    "Băi: 1",
    "Balcon",
    "Lift",
    "+40 700 000 000",
    "public@example.com",
    "Agenția Verde",
  ])
    assert.ok(p.text.replace(/\u00a0/g, " ").includes(value), value);
  assert.match(p.text, /Strada Test 10, București, Ilfov/);
  assert.doesNotMatch(p.text, /București, București/);
  assert.doesNotMatch(p.html, /<script>|<test>/);
  assert.match(p.html, /&lt;script&gt;/);
  const url = `${site}/${publicationJob.details.property.address_slug}`;
  assert.ok(p.html.includes(`href="${url}"`));
  assert.ok(p.html.indexOf("Vezi detalii") < p.html.indexOf("linkul complet"));
  assert.ok(p.html.includes(`>${url}</a>`));
  assert.ok(p.text.includes(url));
  assert.ok(p.html.includes(`href="${site}/panou"`));
  assert.ok(p.text.includes(`Intră în cont: ${site}/panou`));
  assert.doesNotMatch(
    p.html,
    /Model de prezentare|The Editorial|payment_intent|access_token|TVA/,
  );
  assert.doesNotMatch(p.text, /Model de prezentare|The Editorial/);
  assert.ok(Buffer.byteLength(p.html) < 100 * 1024);
});

test("White Label manager receives the agent subject, correct agency and public contact reply-to", () => {
  const notice = publicationEmailPayload(
    {
      ...publicationJob,
      kind: "agency_notice",
      recipient: "manager@example.com",
      details: {
        ...publicationJob.details,
        recipientName: "Proprietar Agenție",
      },
    },
    site,
  );
  assert.equal(notice.subject, "Agentul Mara Ionescu a postat un anunț");
  assert.deepEqual(notice.to, ["manager@example.com"]);
  assert.match(
    notice.text,
    /Agentul Mara Ionescu a postat un anunț imobiliar în contul agenției Agenția Verde/,
  );
  assert.match(notice.text, /Bună, Proprietar Agenție,/);
  assert.equal(notice.reply_to, "public@example.com");
  assert.match(notice.html, /ACTIVITATEA AGENȚIEI/);
  assert.ok(notice.html.includes(`href="${site}/panou"`));
  assert.doesNotMatch(notice.html, /Model de prezentare|The Editorial/);
});

test("rental, house and land facts use the correct labels and never invent floor or room details", () => {
  const property = publicationJob.details.property;
  const render = (change: Partial<typeof property>) =>
    publicationEmailPayload(
      {
        ...publicationJob,
        details: {
          ...publicationJob.details,
          property: { ...property, ...change },
        },
      },
      site,
    );
  assert.match(
    render({ transaction: "rent", price: 650 }).text,
    /Chirie lunară: 650\s+EUR \/ lună/,
  );
  assert.match(
    render({ type: "House", land_area: 350 }).text,
    /Suprafață teren: 350 m²/,
  );
  const land = render({
    type: "Land",
    floor: null,
    total_floors: null,
    construction_year: null,
  });
  assert.match(land.text, /Suprafață teren: 65 m²/);
  assert.doesNotMatch(land.text, /Dormitoare:|Băi:|Etaj:|Anul construcției:/);
});

test("untrusted headers and links cannot redirect a publication receipt or inject HTML", () => {
  const changed = structuredClone(publicationJob);
  changed.kind = "agency_notice";
  changed.details.contact.name = "Mara\r\nBcc: other@example.com";
  changed.details.recipientName = '<img src=x onerror="bad">';
  const p = publicationEmailPayload(changed, site);
  assert.doesNotMatch(p.subject, /[\r\n]/);
  assert.doesNotMatch(p.html, /<img src=x/);
  assert.throws(() =>
    publicationEmailPayload(
      { ...changed, recipient: "a@example.com\r\nBcc:b@example.com" },
      site,
    ),
  );
  changed.details.property.address_slug = "/evil.example/private";
  assert.throws(() => publicationEmailPayload(changed, site), /URL is invalid/);
});

test("publication delivery freezes its body and reuses the provider idempotency key after a retry", async () => {
  let stored: LeadEmailPayload | null = null;
  const sends: { key: string | null; body: string }[] = [];
  const finished: Record<string, unknown>[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/rpc/claim_publication_emails"))
      return Response.json([{ ...publicationJob, email_payload: stored }]);
    if (url.includes("/rpc/begin_publication_email")) {
      stored ??= JSON.parse(String(init?.body)).delivery_payload;
      return Response.json(stored);
    }
    if (url.includes("/rpc/finish_publication_email")) {
      finished.push(JSON.parse(String(init?.body)));
      return Response.json(true);
    }
    if (url === "https://api.resend.com/emails") {
      sends.push({
        key: new Headers(init?.headers).get("Idempotency-Key"),
        body: String(init?.body),
      });
      return sends.length === 1
        ? Response.json({}, { status: 429 })
        : Response.json({ id: "publication-sent" });
    }
    throw new Error("Unexpected request");
  };
  assert.equal((await runPublicationEmailWorker({ env, fetcher })).sent, 0);
  assert.equal(
    (
      await runPublicationEmailWorker({
        env: {
          ...env,
          RESEND_FROM_EMAIL: "other@example.com",
          NEXT_PUBLIC_SITE_URL: "https://changed.example",
        },
        fetcher,
      })
    ).sent,
    1,
  );
  assert.deepEqual(sends[0], sends[1]);
  assert.equal(sends[0].key, `publication-email/${publicationJob.id}`);
  assert.equal(finished[0].failure_code, "provider_http_429");
  assert.equal(finished[0].retryable, true);
  assert.equal(finished[1].delivered_id, "publication-sent");
});

test("unconfigured, not-yet-installed and lost-lease workers never contact the email provider", async () => {
  let sends = 0;
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/rpc/claim_publication_emails"))
      return Response.json([{ ...publicationJob }]);
    if (url.includes("/rpc/begin_publication_email"))
      return Response.json(null);
    sends++;
    throw new Error("Unexpected send");
  };
  assert.equal(
    (await runPublicationEmailWorker({ env: {}, fetcher })).configured,
    false,
  );
  assert.equal((await runPublicationEmailWorker({ env, fetcher })).sent, 0);
  const missing = await runPublicationEmailWorker({
    env,
    fetcher: async () => Response.json({ code: "PGRST202" }, { status: 404 }),
  });
  assert.equal(missing.configured, false);
  assert.equal(sends, 0);
});
