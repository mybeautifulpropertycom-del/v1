import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agencyJsonLd,
  agencyMetadata,
  agencySeoCopy,
} from "../src/lib/agency-seo";
import { serializeJsonLd } from "../src/lib/seo";
import type { AgencyListingResult } from "../src/lib/discover-listings";

const portfolio: AgencyListingResult = {
  agency: { name: "Agenția Verde", slug: "agentia-verde", logo_path: null },
  total: 1,
  items: [
    {
      slug: "casa-test",
      address_slug: null,
      title: "Casa din portofoliu",
      location: "București",
      price: 250000,
      currency: "EUR",
      transaction: "sale",
      area: 100,
      area_unit: "sqm",
      city: "București",
      image: "/images/villa.jpg",
      kind: "case",
    },
  ],
};

test("agency SEO prioritizes its real name and keeps active profiles indexable without inventory", () => {
  const metadata = agencyMetadata(portfolio, { page: 1 });
  assert.deepEqual(metadata.title, {
    absolute: "Agenția Verde | Agenție imobiliară",
  });
  assert.equal(
    metadata.alternates?.canonical,
    "https://urmatoarea-proprietate.ro/agentie-imobiliara/agentia-verde",
  );
  assert.equal((metadata.robots as { index: boolean }).index, true);
  assert.equal(
    (metadata.twitter as { title: string }).title,
    "Agenția Verde | Agenție imobiliară",
  );
  const empty = { ...portfolio, items: [], total: 0 };
  const emptyMetadata = agencyMetadata(empty, { page: 1 });
  assert.equal((emptyMetadata.robots as { index: boolean }).index, true);
  const description =
    "Descoperă toate proprietățile de vânzare sau închiriere ale agenției Agenția Verde. Pentru vânzarea sau închirierea unei proprietăți contactați agenția Agenția Verde.";
  assert.equal(metadata.description, description);
  assert.equal(emptyMetadata.description, description);
  const second = agencyMetadata(portfolio, { page: 2 });
  assert.match((second.title as { absolute: string }).absolute, /Pagina 2$/);
  assert.equal(
    second.alternates?.canonical,
    "https://urmatoarea-proprietate.ro/agentie-imobiliara/agentia-verde?pagina=2",
  );
  const filtered = agencyMetadata(portfolio, {
    page: 1,
    offer: "rent",
    kind: "case",
  });
  assert.equal((filtered.robots as { index: boolean }).index, false);
  assert.equal(
    filtered.alternates?.canonical,
    "https://urmatoarea-proprietate.ro/agentie-imobiliara/agentia-verde?oferta=inchiriere&tip=case",
  );
  const longName = "A".repeat(120);
  const copy = agencySeoCopy(longName);
  assert.equal(
    copy.description,
    `Descoperă toate proprietățile de vânzare sau închiriere ale agenției ${longName}. Pentru vânzarea sau închirierea unei proprietăți contactați agenția ${longName}.`,
  );
  assert.ok(copy.title.startsWith(longName));
});

test("agency entities describe only public facts and use stable canonical IDs", () => {
  const result = agencyJsonLd(portfolio, { page: 2 }, "40712345678");
  const agency = result["@graph"].find(
    (node) => node["@type"] === "RealEstateAgent",
  )!;
  assert.deepEqual(agency, {
    "@type": "RealEstateAgent",
    "@id":
      "https://urmatoarea-proprietate.ro/agentie-imobiliara/agentia-verde#agency",
    name: "Agenția Verde",
    url: "https://urmatoarea-proprietate.ro/agentie-imobiliara/agentia-verde",
    telephone: "+40712345678",
  });
  const list = result["@graph"].find((node) => node["@type"] === "ItemList")!;
  assert.equal(
    (list as { itemListElement: { position: number }[] }).itemListElement[0]
      .position,
    25,
  );
  const empty = agencyJsonLd(
    { ...portfolio, total: 0, items: [] },
    { page: 1 },
    null,
  );
  assert.equal(empty["@graph"].length, 2);
  assert.equal("telephone" in empty["@graph"][0], false);
  assert.doesNotMatch(
    serializeJsonLd(result),
    /rating|review|streetAddress|areaServed|owner_id/,
  );
  const escaped = agencyJsonLd(
    {
      ...portfolio,
      agency: {
        ...portfolio.agency,
        name: "</script><script>alert(1)</script>",
      },
    },
    { page: 1 },
    null,
  );
  assert.doesNotMatch(serializeJsonLd(escaped), /<script|<\/script/);
});

test("agency SEO keeps preview deployments out of search and shares the actual agency logo", () => {
  const previous = process.env.VERCEL_ENV;
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://agency-test.supabase.co";
    const branded = {
      ...portfolio,
      agency: {
        ...portfolio.agency,
        logo_path:
          "11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.webp",
      },
    };
    const metadata = agencyMetadata(branded, { page: 1 });
    assert.equal((metadata.robots as { index: boolean }).index, false);
    assert.equal((metadata.twitter as { card: string }).card, "summary");
    assert.match(JSON.stringify(metadata.openGraph), /agent-avatars/);
    assert.doesNotMatch(JSON.stringify(metadata.openGraph), /villa.jpg/);
    assert.match(
      JSON.stringify(agencyJsonLd(branded, { page: 1 }, null)),
      /agent-avatars/,
    );
  } finally {
    if (previous === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previous;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
  }
});
