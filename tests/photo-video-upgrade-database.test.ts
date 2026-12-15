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
    await db.query(
      "insert into auth.users(id,email) values($1,'agent@example.com')",
      [owner],
    );
    await db.exec("update profiles set name='Agent Test',phone='+40755436284'");
    await db.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,'test-video-upgrade','Locuința test','O locuință de test cu spațiu pentru întreaga familie.','Strada Test 9, București',850000,302,array['https://example.com/home.jpg'])",
      [id, owner],
    );
    await db.query("select activate_property_billing()");
    const photo = (
      await db.query<any>(
        "select publish_property_photos($1,$2,null,null) as result",
        [id, owner],
      )
    ).rows[0].result;
    assert.equal(photo.published, true);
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
    assert.equal(pending.amount, 24900);
    assert.equal(pending.includes_video, true);
    assert.ok(pending.free_photos_granted_at);
    assert.deepEqual(await access(), {
      status: "published",
      photos: true,
      video: false,
      fulfilled: false,
    });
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
  } finally {
    await db.close();
  }
});
