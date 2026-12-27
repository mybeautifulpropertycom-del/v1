import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("adding video retains free photo publication and requires verified video payment", async () => {
  const db = new PGlite();
  const owner = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      grant usage on schema auth,public,storage to anon,authenticated;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant select,insert,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;`);

    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(directory))
      .sort()
      .filter((name) => name.endsWith(".sql")))
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    const migration = await readFile(
      new URL("202612150001_photo_video_upgrade.sql", directory),
      "utf8",
    );
    await db.exec(migration);
    const optionalVideo = await readFile(
      new URL("202612260005_optional_property_video.sql", directory),
      "utf8",
    );
    await db.exec(optionalVideo);
    await db.exec(optionalVideo);
    await db.query(
      "insert into auth.users(id,email) values($1,'agent@example.com')",
      [owner],
    );
    await db.exec("update profiles set name='Agent Test',phone='+40755436284'");
    await db.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,'test-video-upgrade','Locuința test','O locuință de test cu spațiu pentru întreaga familie.','Strada Test 9, București',850000,302,array['https://example.com/home.jpg'])",
      [id, owner],
    );
    await db.query(
      "insert into auth.users(id,email) values($1,'admin@example.com')",
      [other],
    );
    await db.query("select grant_platform_admin('admin@example.com')");
    await db.query("update properties set city='București' where id=$1", [id]);
    await db.query("select activate_property_billing()");
    const photo = (
      await db.query<any>(
        "select publish_property_photos($1,$2,null,null) as result",
        [id, owner],
      )
    ).rows[0].result;
    assert.equal(photo.published, true);
    const promotion = (
      await db.query<any>("select * from grant_featured_order($1,$2)", [
        other,
        id,
      ])
    ).rows[0];

    const order = async () =>
      (
        await db.query<any>(
          "select * from property_orders where property_id=$1",
          [id],
        )
      ).rows[0];
    const access = async () =>
      (
        await db.query<any>(
          "select p.status,property_has_live_access(p.id,p.owner_id) as photos,property_has_video_access(p.id,p.owner_id) as video, property_order_fulfilled(o.id) as fulfilled from properties p join property_orders o on o.property_id=p.id where p.id=$1",
          [id],
        )
      ).rows[0];
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(
        db.query("select prepare_property_video_upgrade($1,$2)", [id, owner]),
        /permission denied/,
      );
      await db.exec("reset role");
    }
    await assert.rejects(
      db.query("select prepare_property_video_upgrade($1,$2)", [id, other]),
      /not available/,
    );
    await db.query("select prepare_property_video_upgrade($1,$2)", [id, owner]);
    const pending = await order();
    assert.equal(pending.amount, 17500);
    assert.equal(pending.includes_video, true);
    assert.ok(pending.free_photos_granted_at);
    assert.deepEqual(await access(), {
      status: "published",
      photos: true,
      video: false,
      fulfilled: false,
    });
    await db.query(
      "update properties set description=description||' Actualizat.' where id=$1",
      [id],
    );
    await db.query("select prepare_property_video_upgrade($1,$2)", [id, owner]);
    assert.equal((await order()).attempt, pending.attempt);
    const reservation = (
      await db.query<any>(
        "select request_property_publication($1,$2,true) as result",
        [id, owner],
      )
    ).rows[0].result;
    assert.equal(reservation.published, false);
    assert.equal(reservation.order.id, pending.id);
    assert.equal(
      (
        await db.query<any>(
          "select finish_property_publication($1) as finished",
          [pending.id],
        )
      ).rows[0].finished,
      false,
    );
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int as count from property_video_jobs",
        )
      ).rows[0].count,
      0,
    );
    await db.query(
      "select apply_property_payment($1,'pi_upgrade','paid',100)",
      [pending.id],
    );
    assert.deepEqual(await access(), {
      status: "published",
      photos: true,
      video: true,
      fulfilled: true,
    });
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int as count from property_video_jobs",
        )
      ).rows[0].count,
      1,
    );
    await db.query(
      "select apply_property_payment($1,'pi_upgrade','paid',100)",
      [pending.id],
    );
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int as count from property_video_jobs",
        )
      ).rows[0].count,
      1,
    );
    await db.query(
      "select apply_property_payment($1,'pi_upgrade','refunded',101)",
      [pending.id],
    );
    assert.deepEqual(await access(), {
      status: "published",
      photos: true,
      video: false,
      fulfilled: false,
    });
    const jobs = (await db.query<any>("select status from property_video_jobs"))
      .rows;
    assert.equal(jobs[0].status, "cancelled");
    await db.query(
      "update properties set description=description||' Actualizat după rambursare.' where id=$1",
      [id],
    );
    const retainedPromotion = (
      await db.query<any>(
        "select state,ends_at from featured_orders where id=$1",
        [promotion.id],
      )
    ).rows[0];
    assert.equal(retainedPromotion.state, "active");
    assert.equal(
      new Date(retainedPromotion.ends_at).toISOString(),
      new Date(promotion.ends_at).toISOString(),
    );
    const adminListing = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const legacyListing = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    for (const [listing, slug] of [
      [adminListing, "admin-video"],
      [legacyListing, "legacy-video"],
    ])
      await db.query(
        "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,$3,'Locuința test','O locuință de test cu spațiu pentru întreaga familie.','Strada Test 9, București',350000,80,array['https://example.com/home.jpg'])",
        [listing, owner, slug],
      );
    await db.query("select publish_property_photos($1,$2,null,null)", [
      adminListing,
      owner,
    ]);
    await db.query("select prepare_property_video_upgrade($1,$2)", [
      adminListing,
      owner,
    ]);
    const adminOrder = (
      await db.query<any>(
        "select * from property_orders where property_id=$1",
        [adminListing],
      )
    ).rows[0];
    assert.equal(adminOrder.amount, 17500);
    const granted = (
      await db.query<any>(
        "select admin_publish_property($1,$2,'test',null,$3,true) result",
        [adminListing, other, adminOrder.attempt],
      )
    ).rows[0].result;
    assert.equal(granted.published, true);
    assert.equal(granted.videoIncluded, true);
    await db.query(
      "insert into property_legacy_access(property_id,owner_id) values($1,$2)",
      [legacyListing, owner],
    );
    await db.query("update properties set status='published' where id=$1", [
      legacyListing,
    ]);
    const legacy = (
      await db.query<any>(
        "select request_property_publication($1,$2,true) result",
        [legacyListing, owner],
      )
    ).rows[0].result;
    assert.equal(legacy.order.amount, 17500);
    assert.equal(legacy.published, false);
    assert.equal(
      (
        await db.query<any>("select status from properties where id=$1", [
          legacyListing,
        ])
      ).rows[0].status,
      "published",
    );
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from property_video_jobs where property_id=$1",
          [legacyListing],
        )
      ).rows[0].count,
      0,
    );

    const oldListing = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const draftListing = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    await db.exec("update property_billing_settings set enabled=false");
    for (const [listing, slug, status] of [
      [oldListing, "old-unentitled", "published"],
      [draftListing, "private-draft", "draft"],
    ])
      await db.query(
        "insert into properties(id,owner_id,slug,title,description,location,price,area,images,status) values($1,$2,$3,'Locuința veche','O locuință cu fotografii și detalii complete pentru întreaga familie.','Strada Test 9, București',350000,80,array['https://example.com/home.jpg'],$4)",
        [listing, owner, slug, status],
      );
    await db.exec("update property_billing_settings set enabled=true");
    await assert.rejects(
      db.query(
        "update properties set description=description||' Actualizat.' where id=$1",
        [oldListing],
      ),
      /PHOTO_PUBLICATION_REQUIRED/,
    );
    const snapshot = JSON.stringify(
      (await db.query("select * from property_orders order by id")).rows,
    );
    const repair = await readFile(
      new URL("../supabase/sql-editor-free-photo-editing.sql", import.meta.url),
      "utf8",
    );
    await db.exec(repair);
    await db.exec(repair);
    assert.equal(
      JSON.stringify(
        (await db.query("select * from property_orders order by id")).rows,
      ),
      snapshot,
    );
    await db.query(
      "update properties set description=description||' Actualizat.' where id=$1",
      [oldListing],
    );
    const restored = (
      await db.query<any>(
        "select status,property_has_live_access(id,owner_id) photos,property_has_video_access(id,owner_id) video from properties where id=$1",
        [oldListing],
      )
    ).rows[0];
    assert.deepEqual(restored, {
      status: "published",
      photos: true,
      video: false,
    });
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from property_legacy_access where property_id=$1",
          [oldListing],
        )
      ).rows[0].count,
      1,
    );
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from property_orders where property_id=$1",
          [oldListing],
        )
      ).rows[0].count,
      0,
    );
    await assert.rejects(
      db.query("update properties set status='published' where id=$1", [
        draftListing,
      ]),
      /PHOTO_PUBLICATION_REQUIRED/,
    );
  } finally {
    await db.close();
  }
});
