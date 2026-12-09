import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("descriptive URLs apply on first publication and preserve legacy links, lookup and withdrawal", async () => {
  const db = new PGlite();
  const owner = "11111111-1111-4111-8111-111111111111";
  const location = "Șoseaua Éroilor 12, București";
  const description =
    "O locuință cu spațiu și lumină, potrivită pentru întreaga familie.";
  const address = "soseaua-eroilor-12-bucuresti";

  async function draft(
    slug: string,
    type: string,
    bedrooms: number,
    transaction = "sale",
    title = "Locuință luminoasă",
  ) {
    await db.query(
      `insert into properties(owner_id, slug, title, description, location, city,
      price, area, type, bedrooms, bathrooms, transaction, images, address_slug)
      values ($1,$2,$3,$4,$5,'București',500000,150,$6,$7,1,$8,array['https://example.com/cover.jpg'],'client-chosen')`,
      [owner, slug, title, description, location, type, bedrooms, transaction],
    );
  }
  async function publish(slug: string) {
    return (
      await db.query<{ result: { publicPath: string } }>(
        "select publish_property_photos(id,owner_id,null,null) result from properties where slug=$1",
        [slug],
      )
    ).rows[0].result.publicPath;
  }
  async function read(key: string) {
    return (
      await db.query<{
        result: {
          property: {
            slug: string;
            address_slug: string;
            title: string;
            description: string;
          };
        } | null;
      }>("select get_public_property($1) result", [key])
    ).rows[0].result;
  }

  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      grant usage on schema auth,public,storage to anon,authenticated;
      grant execute on function auth.uid() to anon,authenticated;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant select,insert,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
    `);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(directory))
      .filter(
        (name) =>
          name.endsWith(".sql") &&
          name < "202612090002_descriptive_property_urls.sql",
      )
      .sort())
      await db.exec(await readFile(new URL(file, directory), "utf8"));
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at) values ($1,'agent@example.com',now())",
      [owner],
    );
    await db.exec("update profiles set name='Agent Test',phone='+40700000000'");
    await draft("original-home", "Condo", 1);
    assert.equal(await publish("original-home"), `/${address}`);
    const original = await read(address);
    await draft("pending-apartment", "Condo", 1);

    const migration = await readFile(
      new URL(
        "../supabase/sql-editor-descriptive-property-urls.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await db.exec(migration);
    await db.exec(migration);
    assert.deepEqual(await read(address), original);
    assert.deepEqual(await read("original-home"), original);
    assert.equal(await read("pending-apartment"), null);
    assert.equal(await read(`apartament-de-vanzare-2-camere/${address}`), null);

    for (const [slug, type, bedrooms, transaction, title, key] of [
      [
        "pending-apartment",
        "Condo",
        1,
        "sale",
        "Locuință luminoasă",
        `apartament-de-vanzare-2-camere/${address}`,
      ],
      [
        "another-apartment",
        "Condo",
        1,
        "sale",
        "Apartament nou",
        `apartament-de-vanzare-2-camere/${address}-2`,
      ],
      [
        "family-house",
        "House",
        4,
        "sale",
        "Casă cu grădină",
        `casa-de-vanzare-4-camere/${address}`,
      ],
      [
        "villa-for-rent",
        "House",
        4,
        "rent",
        "VILĂ cu terasă",
        `vila-de-inchiriat-4-camere/${address}`,
      ],
      [
        "small-studio",
        "Studio",
        0,
        "rent",
        "Garsonieră luminoasă",
        `garsoniera-de-inchiriat-1-camera/${address}`,
      ],
      [
        "building-land",
        "Land",
        0,
        "sale",
        "Teren construibil",
        `teren-de-vanzare/${address}`,
      ],
    ] as const) {
      if (slug !== "pending-apartment")
        await draft(slug, type, bedrooms, transaction, title);
      assert.equal(await publish(slug), `/${key}`);
      await db.exec("set role anon");
      const listing = await read(key);
      assert.equal(listing?.property.slug, slug);
      assert.equal(listing?.property.address_slug, key);
      assert.equal(listing?.property.title, title);
      assert.equal(listing?.property.description, description);
      await db.exec("reset role");
    }

    const apartmentKey = `apartament-de-vanzare-2-camere/${address}`;
    await db.exec(`set role authenticated; set app.user_id='${owner}'`);
    await db.exec(
      "update properties set bedrooms=2,location='Strada Nouă 13, București',address_slug='client-chosen' where slug='pending-apartment'",
    );
    await db.exec("reset role");
    assert.equal(await publish("pending-apartment"), `/${apartmentKey}`);
    const sitemap = (
      await db.query<{ result: { items: { address_slug: string }[] } }>(
        "select get_public_sitemap(0) result",
      )
    ).rows[0].result;
    assert.ok(sitemap.items.some((item) => item.address_slug === apartmentKey));
    assert.ok(sitemap.items.some((item) => item.address_slug === address));

    const rentKey = `vila-de-inchiriat-4-camere/${address}`;
    await db.exec(
      "update properties set status='draft' where slug='villa-for-rent'; set role anon",
    );
    assert.equal(await read(rentKey), null);
    assert.equal(
      (
        await db.query<{ offer: string }>(
          "select get_unavailable_property_offer($1) offer",
          [rentKey],
        )
      ).rows[0].offer,
      "rent",
    );
    await db.exec("reset role");
    assert.equal(await publish("villa-for-rent"), `/${rentKey}`);
    assert.ok(await read(rentKey));
  } finally {
    await db.close();
  }
});
