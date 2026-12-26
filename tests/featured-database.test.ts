import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { discoveryBudgets } from "../src/lib/discovery-budgets";

test("featured inventory is paid, isolated by city/category/budget, capped at five, and excluded from White Label", async () => {
  const db = new PGlite();
  const owner = "11111111-1111-4111-8111-111111111111";
  const admin = "22222222-2222-4222-8222-222222222222";
  const outsider = "33333333-3333-4333-8333-333333333333";
  const id = (n: number) =>
    `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
  const read = (file: string) =>
    readFile(new URL("../supabase/" + file, import.meta.url), "utf8");
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      create table auth.users(id uuid primary key,email text,email_change text,email_confirmed_at timestamptz,is_anonymous boolean,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);
      grant usage on schema auth,public,storage to authenticated,anon,service_role;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
    `);
    await db.exec(await read("sql-editor-setup.sql"));
    await db.exec(await read("sql-editor-featured-listings.sql"));
    await db.exec(await read("sql-editor-featured-listings.sql"));
    await db.exec(await read("sql-editor-featured-access.sql"));
    await db.exec(await read("sql-editor-featured-access.sql"));
    await db.exec(await read("sql-editor-featured-reservation.sql"));
    await db.exec(await read("sql-editor-featured-reservation.sql"));
    for (const offer of ["sale", "rent"] as const)
      for (const budget of discoveryBudgets[offer]) {
        const [min, max] = budget as readonly [number, number?];
        const segment = (
          await db.query<{ value: { min: number; max: number | null } }>(
            "select featured_segment_data(jsonb_populate_record(null::public.properties,$1::jsonb)) value",
            [
              JSON.stringify({
                price: Math.max(1, min),
                city: "București",
                type: "Condo",
                transaction: offer,
                currency: "EUR",
              }),
            ],
          )
        ).rows[0].value;
        assert.equal(segment.min, min);
        assert.equal(segment.max, max ?? null);
      }
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at,is_anonymous) values($1,'owner@example.com',now(),false),($2,'admin@example.com',now(),false),($3,'other@example.com',now(),false)",
      [owner, admin, outsider],
    );
    await db.exec("update profiles set name='Agent',phone='0712345678'");
    await db.query("insert into platform_admins(user_id) values($1)", [admin]);
    await db.query(
      "insert into white_label_agencies(owner_id,name) values($1,'Agenția Test')",
      [owner],
    );
    for (let n = 1; n <= 12; n++) {
      await db.query(
        `insert into properties(id,owner_id,slug,title,description,location,city,price,currency,type,area,images,status)
        values($1,$2,$3,$4,'O descriere suficient de lungă pentru această proprietate.','Strada Nouă 1, București',$5,$6,$7,$8,80,array['https://example.com/photo.jpg'],'published')`,
        [
          id(n),
          owner,
          `listing-${n}`,
          `Proprietatea ${n}`,
          n === 7 ? "Brașov" : "București",
          n === 8 ? 250000 : 150000,
          n === 10 ? "RON" : "EUR",
          n === 9 ? "House" : "Condo",
        ],
      );
    }
    const reserve = async (n: number, actor = owner, live = true) =>
      (
        await db.query<{ id: string; amount: number; state: string }>(
          "select * from reserve_featured_order($1,$2,$3)",
          [actor, id(n), live],
        )
      ).rows[0];
    const quote = async (n: number, actor = owner) =>
      (
        await db.query<{ result: any }>(
          "select featured_quote($1,$2,true) result",
          [actor, id(n)],
        )
      ).rows[0].result;
    const search = async (
      offer = "sale",
      kind = "apartamente",
      city = "bucuresti",
      page = 1,
    ) =>
      (
        await db.query<{ result: any }>(
          "select find_public_listings($1,$2,null,$3,null,null,null,$4) result",
          [offer, kind, city, page],
        )
      ).rows[0].result;
    await db.exec("set role authenticated");
    await assert.rejects(reserve(1), /permission denied/);
    await assert.rejects(
      db.exec("select * from featured_orders"),
      /permission denied/,
    );
    await db.exec("reset role; set role service_role");
    await assert.rejects(reserve(1, outsider), /Property unavailable/);
    await assert.rejects(quote(1, outsider), /Property unavailable/);
    const orders = [];
    for (let n = 1; n <= 5; n++) orders.push(await reserve(n));
    assert.equal(orders[0].amount, 9500);
    assert.equal(
      (
        await db.query<{ seconds: number }>(
          "select extract(epoch from reserved_until-created_at)::int seconds from featured_orders where id=$1",
          [orders[0].id],
        )
      ).rows[0].seconds,
      180,
    );
    assert.equal((await reserve(1)).id, orders[0].id);
    await assert.rejects(reserve(6), /five places/);
    await assert.rejects(
      db.query("select grant_featured_order($1,$2)", [owner, id(6)]),
      /Administrator required/,
    );
    await assert.rejects(
      db.query("select grant_featured_order($1,$2)", [admin, id(6)]),
      /five places/,
    );
    assert.equal((await quote(6)).occupied, 5);
    assert.ok((await quote(6)).nextAvailableAt);
    for (const n of [7, 8, 9, 10])
      assert.equal((await reserve(n)).state, "pending");
    const testOrder = await reserve(11, owner, false);
    for (const [index, order] of [...orders, testOrder].entries()) {
      assert.equal(
        (
          await db.query<{ attached: boolean }>(
            "select attach_featured_intent($1,$2) attached",
            [order.id, `pi_feature_${index}`],
          )
        ).rows[0].attached,
        true,
      );
    }
    const apply = async (
      order: string,
      intent: string,
      state = "paid",
      refund = 0,
      event = 100,
    ) =>
      (
        await db.query<{ state: string; starts_at: string; ends_at: string }>(
          "select * from apply_featured_payment($1,$2,$3,$4,$5)",
          [order, intent, state, refund, event],
        )
      ).rows[0];
    const first = await apply(orders[0].id, "pi_feature_0");
    assert.equal(first.state, "active");
    assert.equal(
      Date.parse(first.ends_at) - Date.parse(first.starts_at),
      86400000,
    );
    assert.deepEqual(
      (await apply(orders[0].id, "pi_feature_0")).ends_at,
      first.ends_at,
    );
    await apply(testOrder.id, "pi_feature_5");
    await db.exec("reset role; set role anon");
    let results = await search();
    assert.equal(results.items[0].slug, "listing-1");
    assert.equal(results.items[0].is_featured, true);
    assert.equal(
      results.items.find((p: any) => p.slug === "listing-11").is_featured,
      false,
    );
    assert.ok(results.items.every((p: any) => p.verified));
    assert.doesNotMatch(
      JSON.stringify(results),
      /payment_intent|payer_id|owner_id|segment_key/,
    );
    const whiteLabel = (
      await db.query<{ result: any }>(
        "select find_public_agency_listings('agentia-test') result",
      )
    ).rows[0].result;
    assert.ok(whiteLabel.items.every((p: any) => p.is_featured === undefined));
    await db.exec("reset role");
    await assert.rejects(
      db.query("update properties set price=250000 where id=$1", [id(1)]),
      /segmentul de preț/,
    );
    await db.query("update properties set price=155000 where id=$1", [id(1)]);
    await db.exec("set role service_role");
    await apply(orders[0].id, "pi_feature_0", "refunded", 9500, 200);
    assert.equal(
      (await apply(orders[0].id, "pi_feature_0", "paid", 0, 300)).state,
      "refunded",
    );
    const grant = (
      await db.query<{ id: string; starts_at: string; ends_at: string }>(
        "select * from grant_featured_order($1,$2)",
        [admin, id(6)],
      )
    ).rows[0];
    assert.equal(
      Date.parse(grant.ends_at) - Date.parse(grant.starts_at),
      86400000,
    );
    assert.equal(
      (
        await db.query<{ id: string }>(
          "select * from grant_featured_order($1,$2)",
          [admin, id(6)],
        )
      ).rows[0].id,
      grant.id,
    );
    await db.exec("reset role");
    await db.query(
      "update featured_orders set starts_at=now()-interval '25 hours',ends_at=now()-interval '1 hour' where id=$1",
      [grant.id],
    );
    await db.exec("set role anon");
    results = await search();
    assert.ok(results.items.every((p: any) => !p.is_featured));
    await db.exec("reset role; set role service_role");
    const renewed = (
      await db.query<{ id: string }>(
        "select * from grant_featured_order($1,$2)",
        [admin, id(6)],
      )
    ).rows[0];
    assert.notEqual(renewed.id, grant.id);
    await db.exec("reset role");
    await db.query("update properties set status='draft' where id=$1", [id(6)]);
    assert.equal(
      (
        await db.query<{ state: string }>(
          "select state from featured_orders where id=$1",
          [renewed.id],
        )
      ).rows[0].state,
      "stopped",
    );
    // Broader searches still show no more than five recommendations, while
    // exact budget searches only sell priority within their own segment.
    for (const n of [7, 8, 9, 10]) {
      await db.exec("set role service_role");
      const current = await reserve(n);
      await db.query("select attach_featured_intent($1,$2)", [
        current.id,
        `pi_broad_${n}`,
      ]);
      await apply(current.id, `pi_broad_${n}`);
      await db.exec("reset role");
    }
    for (const n of [13, 14])
      await db.query(
        `insert into properties(id,owner_id,slug,title,description,location,city,price,currency,type,area,images,status)
      values($1,$2,$3,'Proprietate suplimentară','O descriere suficient de lungă pentru această proprietate.','Strada Nouă 2, București','București',200000,'EUR',$4,80,array['https://example.com/photo.jpg'],'published')`,
        [id(n), owner, `listing-${n}`, n === 13 ? "Condo" : "Studio"],
      );
    await db.exec("set role service_role");
    for (const n of [12, 13, 14])
      await db.query("select grant_featured_order($1,$2)", [admin, id(n)]);
    await db.exec("reset role; set role anon");
    const broad = (
      await db.query<{ result: any }>(
        "select find_public_listings('sale',null,null,null,null,null,null,1) result",
      )
    ).rows[0].result;
    assert.equal(broad.items.filter((p: any) => p.is_featured).length, 5);
    assert.ok(broad.items.slice(0, 5).every((p: any) => p.is_featured));
    assert.equal(
      new Set(broad.items.map((p: any) => p.slug)).size,
      broad.items.length,
    );
    const bounded = (
      await db.query<{ result: any }>(
        "select find_public_listings('sale','apartamente',null,'bucuresti',100000,200000,'EUR',1) result",
      )
    ).rows[0].result;
    assert.equal(
      bounded.items.find((p: any) => p.slug === "listing-13").is_featured,
      false,
    );
    assert.equal(
      bounded.items.find((p: any) => p.slug === "listing-12").is_featured,
      true,
    );
    await db.exec("reset role");
    const manager = "44444444-4444-4444-8444-444444444444";
    const member = "55555555-5555-4555-8555-555555555555";
    await db.query(
      "insert into auth.users(id,email,is_anonymous) values($1,'manager@example.com',false),($2,'member@example.com',false)",
      [manager, member],
    );
    await db.query(
      "update profiles set name='Agent',phone='0712345678' where id in ($1,$2)",
      [manager, member],
    );
    await db.query(
      "insert into white_label_agencies(owner_id,name) values($1,'Agenția Manager')",
      [manager],
    );
    await db.query(
      "insert into white_label_members(account_id,agency_id) select $1,id from white_label_agencies where owner_id=$2",
      [member, manager],
    );
    await db.query(
      `insert into properties(id,owner_id,slug,title,description,location,city,price,currency,type,area,images,status)
      values($1,$2,'member-promotion','Proprietatea agentului','O descriere suficient de lungă pentru această proprietate.','Strada Nouă 2, Cluj-Napoca','Cluj-Napoca',150000,'EUR','Condo',80,array['https://example.com/photo.jpg'],'published')`,
      [id(20), member],
    );
    await db.exec("set role service_role");
    const managedOrder = await reserve(20, manager);
    await db.exec("reset role");
    await db.query("delete from white_label_members where account_id=$1", [
      member,
    ]);
    await db.exec("set role service_role");
    assert.equal(
      (
        await db.query<{ attached: boolean }>(
          "select attach_featured_intent($1,'pi_managed') attached",
          [managedOrder.id],
        )
      ).rows[0].attached,
      false,
    );
    await db.exec("reset role");
    await db.query(
      "insert into white_label_members(account_id,agency_id) select $1,id from white_label_agencies where owner_id=$2",
      [member, manager],
    );
    await db.exec("set role service_role");
    assert.equal(
      (
        await db.query<{ attached: boolean }>(
          "select attach_featured_intent($1,'pi_managed') attached",
          [managedOrder.id],
        )
      ).rows[0].attached,
      true,
    );
    await db.exec("reset role");
    await db.query("delete from white_label_members where account_id=$1", [
      member,
    ]);
    await db.exec("set role service_role");
    assert.equal(
      (await apply(managedOrder.id, "pi_managed")).state,
      "unfulfilled",
    );
    await db.exec("reset role");
    for (const n of [30, 31])
      await db.query(
        `insert into properties(id,owner_id,slug,title,description,location,city,price,currency,type,area,images,status)
        values($1,$2,$3,'Proprietate cont nou','O descriere suficient de lungă pentru această proprietate.','Strada Nouă, Sibiu','Sibiu',350000,'EUR','Condo',80,array['https://example.com/photo.jpg'],'published')`,
        [id(n), owner, `registration-${n}`],
      );
    await db.query(
      "update auth.users set is_anonymous=true,email_change='submitted@example.com' where id=$1",
      [owner],
    );
    await db.exec("set role service_role");
    assert.equal((await quote(30)).property.id, id(30));
    await assert.rejects(quote(30, outsider), /Property unavailable/);
    const pendingRegistrationOrder = await reserve(30);
    assert.equal(
      (
        await db.query<{ attached: boolean }>(
          "select attach_featured_intent($1,'pi_pending_registration') attached",
          [pendingRegistrationOrder.id],
        )
      ).rows[0].attached,
      true,
    );
    assert.equal(
      (await apply(pendingRegistrationOrder.id, "pi_pending_registration"))
        .state,
      "active",
    );
    await db.exec("reset role");
    await db.query("update auth.users set email_change='' where id=$1", [
      owner,
    ]);
    await db.exec("set role service_role");
    await assert.rejects(quote(31), /Property unavailable/);
    await assert.rejects(reserve(31), /Property unavailable/);
    await db.exec("reset role");
    await db.query("update auth.users set is_anonymous=null where id=$1", [
      owner,
    ]);
    await db.exec("set role service_role");
    assert.equal((await quote(31)).property.id, id(31));
    const oldHold = await reserve(31);
    await db.exec("reset role");
    await db.query(
      "update featured_orders set reserved_until=created_at+interval '10 minutes' where id in ($1,$2)",
      [oldHold.id, pendingRegistrationOrder.id],
    );
    await db.exec(await read("sql-editor-featured-reservation.sql"));
    await db.exec(await read("sql-editor-featured-reservation.sql"));
    const migrated = await db.query<{ id: string; seconds: number }>(
      "select id,extract(epoch from reserved_until-created_at)::int seconds from featured_orders where id in ($1,$2)",
      [oldHold.id, pendingRegistrationOrder.id],
    );
    assert.equal(
      migrated.rows.find((item) => item.id === oldHold.id)!.seconds,
      180,
    );
    assert.equal(
      migrated.rows.find((item) => item.id === pendingRegistrationOrder.id)!
        .seconds,
      600,
    );
  } finally {
    await db.close();
  }
});
