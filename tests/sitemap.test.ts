import assert from "node:assert/strict";
import { test, after } from "node:test";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://sitemap-test.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public-test-key";
process.env.SUPABASE_SERVICE_ROLE_KEY = "private-test-key";
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
});

test("agency sitemap pages scale beyond 1000 agencies and reject partial cleanup failures", async () => {
  const { readAgencySitemapPage, sitemapIndex } =
    await import("../src/lib/sitemap");
  const owners = Array.from({ length: 1001 }, (_, index) => ({
    owner_id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`,
    public_slug: `agentie-${index}`,
  }));
  let cleanupCalls = 0;
  let failCleanup = false;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/rest/v1/account_cleanup_jobs") {
      cleanupCalls++;
      assert.ok(url.href.length < 5000);
      return failCleanup
        ? Response.json({ message: "unavailable" }, { status: 503 })
        : Response.json([]);
    }
    const offset = Number(url.searchParams.get("offset"));
    const limit = Number(url.searchParams.get("limit"));
    return Response.json(owners.slice(offset, offset + limit), {
      headers: { "Content-Range": "*/1001" },
    });
  };
  const first = await readAgencySitemapPage(0);
  assert.equal(first.items.length, 1000);
  assert.equal(first.total, 1001);
  assert.equal(cleanupCalls, 10);
  assert.deepEqual((await readAgencySitemapPage(1)).items, ["agentie-1000"]);
  assert.equal(cleanupCalls, 11);
  assert.match(sitemapIndex(0, false, first.total), /agencies-2.xml/);
  await assert.rejects(
    readAgencySitemapPage(-1),
    /Invalid agency sitemap page/,
  );
  failCleanup = true;
  await assert.rejects(readAgencySitemapPage(1), /cleanup check unavailable/);
});

test("sitemaps paginate canonical URLs, exclude private routes and fail safely on database errors", async () => {
  const { GET: index } = await import("../src/app/sitemap.xml/route");
  const { GET: page } = await import("../src/app/sitemap.xml/[page]/route");
  const { xmlEscape } = await import("../src/lib/sitemap");
  let fail = false;
  globalThis.fetch = async (url, init) => {
    if (fail) return Response.json({ message: "missing RPC" }, { status: 404 });
    const requestUrl = new URL(String(url));
    if (requestUrl.pathname === "/rest/v1/white_label_agencies") {
      assert.equal(
        new Headers(init?.headers).get("authorization"),
        "Bearer private-test-key",
      );
      assert.equal(
        requestUrl.searchParams.get("select"),
        "owner_id,public_slug",
      );
      assert.equal(requestUrl.searchParams.get("active"), "eq.true");
      assert.equal(requestUrl.searchParams.get("order"), "public_slug.asc");
      return Response.json(
        Number(requestUrl.searchParams.get("offset")) >= 1000
          ? []
          : [
              {
                owner_id: "11111111-1111-4111-8111-111111111111",
                public_slug: "agentia-verde",
              },
              {
                owner_id: "22222222-2222-4222-8222-222222222222",
                public_slug: "agentie-stearsa",
              },
            ],
        { headers: { "Content-Range": "*/2" } },
      );
    }
    if (requestUrl.pathname === "/rest/v1/account_cleanup_jobs") {
      assert.equal(requestUrl.searchParams.get("kind"), "eq.account");
      return Response.json([
        { owner_id: "22222222-2222-4222-8222-222222222222" },
      ]);
    }
    if (String(url).includes("get_public_listing_categories"))
      return Response.json([
        {
          transaction: "sale",
          kind: "apartamente",
          rooms: 2,
          city_slug: "bucuresti",
        },
      ]);
    const { sitemap_page } = JSON.parse(String(init?.body));
    return Response.json({
      total: 1001,
      items: [
        {
          slug: "original-home",
          address_slug: sitemap_page === 0 ? "palm-drive" : null,
          updated_at: "2026-10-31T12:00:00Z",
        },
      ],
    });
  };
  const response = await index();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type")!, /application\/xml/);
  const xml = await response.text();
  assert.match(xml, /properties-1.xml/);
  assert.match(xml, /properties-2.xml/);
  assert.match(xml, /cautari.xml/);
  assert.match(xml, /agencies-1.xml/);
  assert.doesNotMatch(xml, /properties-3.xml|dashboard|preview|login|register/);
  const getPage = (file: string) =>
    page(new Request("https://example.com"), {
      params: Promise.resolve({ page: file }),
    });
  const first = await (await getPage("properties-1.xml")).text();
  const agencies = await (await getPage("agencies-1.xml")).text();
  assert.match(agencies, /\/agentie-imobiliara\/agentia-verde<\/loc>/);
  assert.doesNotMatch(
    agencies,
    /agentie-stearsa|owner_id|11111111|private-test-key|lastmod/,
  );
  assert.equal((await getPage("agencies-2.xml")).status, 404);
  assert.equal((await getPage("agencies-0.xml")).status, 404);
  assert.match(
    await (await getPage("cautari.xml")).text(),
    /\/cauta\/de-vanzare\/apartamente\/2-camere\/bucuresti<\/loc>/,
  );
  assert.match(first, /\/palm-drive<\/loc>/);
  assert.doesNotMatch(first, /original-home/);
  assert.match(first, /2026-10-31T12:00:00.000Z/);
  assert.match(
    await (await getPage("properties-2.xml")).text(),
    /\/p\/original-home/,
  );
  assert.equal((await getPage("properties-3.xml")).status, 404);
  assert.equal((await getPage("properties-0.xml")).status, 404);
  assert.equal((await getPage("invalid.xml")).status, 404);
  assert.equal(xmlEscape("<&>\"'"), "&lt;&amp;&gt;&quot;&apos;");
  fail = true;
  assert.equal((await index()).status, 503);
  assert.equal((await getPage("cautari.xml")).status, 503);
  assert.equal((await getPage("properties-1.xml")).status, 503);
  assert.equal((await getPage("agencies-1.xml")).status, 503);
  assert.equal((await getPage("main.xml")).status, 200);
});
