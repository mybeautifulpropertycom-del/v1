import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  agencyPublicPath,
  parseAgencyListingFilters,
  isAgencyPublicSlug,
  legacyAgencyRedirect,
} from "../src/lib/agency-public-page";

test("agency public links validate routes and preserve filters and pagination", () => {
  assert.equal(
    agencyPublicPath("agentia-verde"),
    "/agentie-imobiliara/agentia-verde",
  );
  const filters = parseAgencyListingFilters({
    oferta: "inchiriere",
    tip: "case",
    pagina: "2",
  });
  assert.deepEqual(filters, { offer: "rent", kind: "case", page: 2 });
  assert.equal(
    agencyPublicPath("agentia-verde", filters!),
    "/agentie-imobiliara/agentia-verde?oferta=inchiriere&tip=case&pagina=2",
  );
  for (const query of [
    { oferta: ["vanzare"] },
    { tip: "other" },
    { pagina: "5001" },
    { pagina: "0" },
  ])
    assert.equal(parseAgencyListingFilters(query), null);
  for (const slug of [
    "de-vanzare",
    "de-inchiriat",
    "../agentie",
    "Agenție",
    "abc/def",
    "",
  ])
    assert.equal(isAgencyPublicSlug(slug), false);
});

test("legacy agency links redirect with valid filters and advertising attribution", () => {
  assert.equal(
    legacyAgencyRedirect("agentia-verde", {
      oferta: "inchiriere",
      tip: "case",
      pagina: "2",
      utm_campaign: "Case și apartamente",
      gclid: "test-click",
      ignored: "private-value",
    }),
    "/agentie-imobiliara/agentia-verde?oferta=inchiriere&tip=case&pagina=2&utm_campaign=Case+%C8%99i+apartamente&gclid=test-click",
  );
  assert.equal(legacyAgencyRedirect("../agentie", {}), null);
  assert.equal(legacyAgencyRedirect("agentia-verde", { pagina: "0" }), null);
  assert.equal(
    legacyAgencyRedirect("agentia-verde", { utm_source: ["a", "b"] }),
    "/agentie-imobiliara/agentia-verde",
  );
});

test("public agency listings isolate owners and current members, retain private data, and keep stable unique paths", async () => {
  const db = new PGlite();
  const manager = "11111111-1111-4111-8111-111111111111";
  const agent = "22222222-2222-4222-8222-222222222222";
  const other = "33333333-3333-4333-8333-333333333333";
  const reserved = "44444444-4444-4444-8444-444444444444";
  const read = (name: string) =>
    readFile(new URL("../supabase/" + name, import.meta.url), "utf8");
  const asAnon = () => db.exec("reset role; set role anon");
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      create table auth.users(id uuid primary key,email text,email_change text,email_confirmed_at timestamptz,is_anonymous boolean,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);
      grant usage on schema auth,public,storage to authenticated,anon;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
    `);
    await db.exec(await read("sql-editor-setup.sql"));
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at,is_anonymous) values($1,'owner@example.com',now(),false),($2,'agent@example.com',now(),false),($3,'other@example.com',now(),false),($4,'reserved@example.com',now(),false)",
      [manager, agent, other, reserved],
    );
    await db.exec("update profiles set name='Agent Test',phone='0712345678'");
    // Existing agencies get a path during migration; later names cannot steal it.
    await db.query(
      "insert into white_label_agencies(owner_id,name) values($1,'Agenția Verde')",
      [manager],
    );
    await db.exec(await read("sql-editor-white-label-public-listings.sql"));
    await db.exec(await read("sql-editor-white-label-public-listings.sql"));
    await db.query(
      "insert into white_label_agencies(owner_id,name) values($1,'Agenția Verde'),($2,'De Vânzare')",
      [other, reserved],
    );
    const agencies = (
      await db.query<{ owner_id: string; id: string; public_slug: string }>(
        "select owner_id,id,public_slug from white_label_agencies",
      )
    ).rows;
    const agency = agencies.find((a) => a.owner_id === manager)!;
    assert.equal(agency.public_slug, "agentia-verde");
    assert.equal(
      agencies.find((a) => a.owner_id === other)!.public_slug,
      "agentia-verde-2",
    );
    assert.equal(
      agencies.find((a) => a.owner_id === reserved)!.public_slug,
      "agentia-de-vanzare",
    );
    await db.query(
      "update white_label_agencies set name='Numele Nou',public_slug='furat' where id=$1",
      [agency.id],
    );
    assert.equal(
      (
        await db.query<{ public_slug: string }>(
          "select public_slug from white_label_agencies where id=$1",
          [agency.id],
        )
      ).rows[0].public_slug,
      "agentia-verde",
    );
    // Reproduce the live failure: bypassing RLS still requires SQL column grants.
    await db.exec(
      "revoke select(owner_id,public_slug,active) on white_label_agencies from service_role; set role service_role",
    );
    const contactOwner = () =>
      db.query<{ owner_id: string }>(
        "select owner_id from white_label_agencies where public_slug='agentia-verde' and active=true",
      );
    await assert.rejects(contactOwner(), /permission denied/);
    await db.exec("reset role");
    await db.exec(await read("sql-editor-agency-public-contact.sql"));
    await db.exec(await read("sql-editor-agency-public-contact.sql"));
    await db.exec("set role service_role");
    assert.deepEqual((await contactOwner()).rows, [{ owner_id: manager }]);
    const sitemapRows = await db.query<{ public_slug: string; total: number }>(
      "select public_slug, count(*) over()::int as total from white_label_agencies where active=true order by public_slug limit 1000 offset 0",
    );
    assert.equal(sitemapRows.rows.length, 3);
    assert.equal(sitemapRows.rows[0].total, 3);
    assert.equal(
      (
        await db.query<{ phone: string }>(
          "select phone from profiles where id=$1",
          [manager],
        )
      ).rows[0].phone,
      "0712345678",
    );
    assert.deepEqual(
      (
        await db.query(
          "select target_id from account_cleanup_jobs where kind='account' and owner_id=$1 limit 1",
          [manager],
        )
      ).rows,
      [],
    );
    await assert.rejects(
      db.query("select name from white_label_agencies"),
      /permission denied/,
    );
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`reset role; set role ${role}`);
      await assert.rejects(contactOwner(), /permission denied/);
    }
    await db.exec("reset role");
    await db.query(
      "insert into white_label_members(account_id,agency_id) values($1,$2)",
      [agent, agency.id],
    );
    for (const [owner, slug, status, offer] of [
      [manager, "manager-home", "published", "sale"],
      [agent, "agent-home", "published", "rent"],
      [agent, "agent-draft", "draft", "sale"],
      [other, "other-home", "published", "sale"],
    ] as const) {
      await db.query(
        "insert into properties(owner_id,slug,title,description,location,price,area,area_unit,images,status,transaction) values($1,$2,'Proprietate publică','O descriere suficient de lungă pentru această proprietate.','Strada Florilor 12, București',50000,80,'sqm',array['https://example.com/property.jpg'],$3,$4)",
        [owner, slug, status, offer],
      );
    }
    const search = async (
      slug = "agentia-verde",
      offer: string | null = null,
      kind: string | null = null,
      page = 1,
    ) =>
      (
        await db.query<{ data: any }>(
          "select find_public_agency_listings($1,$2,$3,$4) as data",
          [slug, offer, kind, page],
        )
      ).rows[0].data;
    await asAnon();
    const data = await search();
    assert.equal(data.total, 2);
    assert.deepEqual(data.items.map((p: any) => p.slug).sort(), [
      "agent-home",
      "manager-home",
    ]);
    assert.deepEqual(Object.keys(data.agency).sort(), [
      "logo_path",
      "name",
      "slug",
    ]);
    assert.equal(data.agency.name, "Numele Nou");
    for (const item of data.items)
      for (const key of ["owner_id", "email", "id", "updated_at", "created_at"])
        assert.equal(key in item, false);
    assert.equal(
      (await search("agentia-verde", "rent")).items[0].slug,
      "agent-home",
    );
    assert.equal((await search("agentia-verde", null, "terenuri")).total, 0);
    assert.equal((await search("agentia-verde-2")).total, 1);
    assert.equal(await search("unknown-agency"), null);
    assert.equal(
      (await search("agentia-verde", null, null, 2)).items.length,
      0,
    );
    await assert.rejects(
      db.query("select * from white_label_agencies"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select find_public_agency_listings('agentia-verde','invalid')"),
      /Invalid agency listing filters/,
    );
    await assert.rejects(
      db.query(
        "select find_public_agency_listings('agentia-verde',null,null,5001)",
      ),
      /Invalid agency listing filters/,
    );
    await db.exec("reset role");
    await db.query("delete from white_label_members where account_id=$1", [
      agent,
    ]);
    await asAnon();
    assert.equal((await search()).total, 1);
    await db.exec("reset role");
    // Pagination operates inside agency scope, never over a global results page.
    await db.query(
      "insert into properties(owner_id,slug,title,description,location,price,area,images,status) select $1,'page-'||i,'Proprietate paginată','O descriere suficient de lungă pentru această proprietate.','Strada Nouă '||i||', București',60000,90,array['https://example.com/photo.jpg'],'published' from generate_series(1,25) i",
      [manager],
    );
    await asAnon();
    const first = await search();
    const next = await search("agentia-verde", null, null, 2);
    assert.equal(first.total, 26);
    assert.equal(first.items.length, 24);
    assert.equal(next.items.length, 2);
    assert.equal(
      new Set([...first.items, ...next.items].map((p) => p.slug)).size,
      26,
    );
    await db.exec("reset role");
    await db.query(
      "insert into account_cleanup_jobs(kind,target_id,owner_id,paths) select 'property',id,owner_id,'{}' from properties where slug='manager-home'",
    );
    await asAnon();
    assert.equal((await search()).total, 25);
    await db.exec("reset role");
    await db.query("update white_label_agencies set active=false where id=$1", [
      agency.id,
    ]);
    await asAnon();
    assert.equal(await search(), null);
    await db.exec("reset role");
    await db.query("update white_label_agencies set active=true where id=$1", [
      agency.id,
    ]);
    await db.query(
      "insert into account_cleanup_jobs(kind,target_id,owner_id,paths) values('account',$1,$1,'{}')",
      [manager],
    );
    await asAnon();
    assert.equal(await search(), null);
  } finally {
    await db.close();
  }
});
