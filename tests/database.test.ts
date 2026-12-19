import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { validateInquiry } from "../src/lib/validation";
import { createProperty } from "../src/lib/model";

// Real PostgreSQL semantics in WASM; only Supabase-owned auth/storage scaffolding
// is stubbed. This does not replace a staging test against Supabase Auth/Storage.
let db: PGlite;
const agentA = "11111111-1111-4111-8111-111111111111";
const agentB = "22222222-2222-4222-8222-222222222222";
const propertyA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const propertyB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
async function asAgent(id: string) {
  await db.exec(
    `reset role; set role authenticated; set app.user_id = '${id}';`,
  );
}
async function asAnon() {
  await db.exec("reset role; set role anon; set app.user_id = ''; ");
}

async function createTestDatabase() {
  const database = new PGlite();
  await database.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
    grant usage on schema auth, public, storage to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant select, insert, delete on storage.objects to authenticated;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
  `);
  return database;
}

before(async () => {
  db = await createTestDatabase();
  const migration = await readFile(
    new URL("../supabase/sql-editor-setup.sql", import.meta.url),
    "utf8",
  );
  await db.exec(migration);
  await db.query(
    "insert into auth.users(id,email,raw_user_meta_data) values ($1,'a@example.com','{\"name\":\"Agent A\"}'), ($2,'b@example.com','{\"name\":\"Agent B\"}')",
    [agentA, agentB],
  );
  await db.exec("update public.profiles set phone = '+1 202 555 0148';");
  await asAgent(agentA);
  await db.query(
    "insert into public.properties(id,owner_id,slug,title,description,location,price,area,images,status) values ($1,$2,'published-home','A beautiful home','A long and meaningful description of a lovely home.','Austin, TX',500000,2000,array['https://example.com/home.jpg'],'published')",
    [propertyA, agentA],
  );
  await asAgent(agentB);
  await db.query(
    "insert into public.properties(id,owner_id,slug) values ($1,$2,'private-draft')",
    [propertyB, agentB],
  );
});
after(async () => {
  await db?.close();
});

test("BytePlus recovery preserves completed scenes and refuses uncertain, accepted or unauthorized retries", async () => {
  const database = await createTestDatabase();
  try {
    for (const name of [
      "sql-editor-setup.sql",
      "sql-editor-higgsfield-films.sql",
      "sql-editor-byteplus-recovery.sql",
      "sql-editor-byteplus-recovery.sql",
      "sql-editor-byteplus-duration.sql",
      "sql-editor-byteplus-duration.sql",
    ])
      await database.exec(
        await readFile(new URL(`../supabase/${name}`, import.meta.url), "utf8"),
      );
    await database.query(
      "insert into auth.users(id,email) values($1,'admin@example.com'),($2,'agent@example.com')",
      [agentA, agentB],
    );
    await database.exec(
      "update profiles set name='Agent Name',phone='+1 555 123 4567'; select grant_platform_admin('admin@example.com'); select activate_property_billing()",
    );
    await database.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,'resume-home','A home','A detailed property description for our cinematic film.','Austin',500000,1500,array['https://example.com/front.jpg'])",
      [propertyB, agentB],
    );
    await database.exec("set role service_role");
    await database.query("select admin_publish_property($1,$2,'Showcase')", [
      propertyB,
      agentA,
    ]);
    await database.exec("reset role");
    const model = JSON.stringify({
      provider: "byteplus",
      endpoint: "seedance",
    });
    const plan = JSON.stringify({
      shots: [{ seconds: 4 }, { seconds: 2 }],
      generationBudget: { maxUsd: 20 },
    });
    await database.query(
      `update property_video_jobs set status='failed',provider_phase='provider_failed', attempts=1,
      model_config=jsonb_build_object('engine','higgsfield-montage-v1','profile',$1::jsonb),
      montage_plan=$2::jsonb,montage_next_shot=1,montage_edited_shots=0,montage_generation=gen_random_uuid(),
      last_error='BytePlus rejected scene 2 (HTTP 400; code InvalidParameter.Duration; duration 2s). Saved scenes are retained. No automatic resubmission.'`,
      [model, plan],
    );
    await database.query(
      `insert into property_film_scenes(order_id,generation,shot_index,status,model_config,model_input,request_id)
      select order_id,montage_generation,i,case when i=0 then 'completed' else 'submitting' end,$1::jsonb,'{"duration":2}',case when i=0 then 'task-paid' else null end
      from property_video_jobs cross join generate_series(0,1) i`,
      [model],
    );
    const before = (
      await database.query<Record<string, unknown>>(
        "select montage_generation,montage_plan,source from property_video_jobs",
      )
    ).rows[0];
    const resume = (actor = agentA) =>
      database.query("select admin_resume_byteplus_film($1,$2)", [
        propertyB,
        actor,
      ]);
    await database.exec("set role authenticated");
    await assert.rejects(resume(), /permission denied/);
    await database.exec("reset role; set role service_role");
    await assert.rejects(resume(agentB), /Administrator access/);
    await database.exec(
      "reset role; update property_film_scenes set status='uncertain' where shot_index=1; set role service_role",
    );
    await assert.rejects(resume(), /reconciliation/);
    await database.exec(
      "reset role; update property_film_scenes set status='submitted',request_id='accepted-task' where shot_index=1; set role service_role",
    );
    await assert.rejects(resume(), /reconciliation/);
    await database.exec(
      // Undo the synthetic accepted-task fixture in both durable records.
      "reset role; update property_film_scenes set status='submitting',request_id=null where shot_index=1; update byteplus_scene_slots set request_id=null where shot_index=1; set role service_role",
    );
    await resume();
    await assert.rejects(resume(), /cannot be resumed safely/);
    const after = (
      await database.query<Record<string, unknown>>(
        "select montage_generation,montage_plan,source,status,attempts,montage_next_shot from property_video_jobs",
      )
    ).rows[0];
    for (const key of ["montage_generation", "montage_plan", "source"])
      assert.deepEqual(after[key], before[key]);
    assert.equal(after.status, "processing");
    assert.equal(after.attempts, 2);
    assert.equal(after.montage_next_shot, 1);
    assert.deepEqual(
      (
        await database.query(
          "select shot_index,request_id,status from property_film_scenes",
        )
      ).rows,
      [{ shot_index: 0, request_id: "task-paid", status: "completed" }],
    );
    assert.equal(
      (
        await database.query(
          "select * from platform_admin_audit where action='resume_byteplus_film'",
        )
      ).rows.length,
      1,
    );
    // The one-time minimum-duration repair also works after the old retry limit,
    // without resetting attempts or discarding completed/provider-accepted work.
    await database.exec("reset role");
    const profile = {
      provider: "byteplus",
      endpoint: "dreamina-seedance-2-5-260628",
      input: { resolution: "720p", generate_audio: false },
    };
    const legacyPlan = {
      timing: "variable-v1",
      duration: 7,
      shots: [{ seconds: 4 }, { seconds: 3 }],
      generationBudget: {
        version: 2,
        model: profile.endpoint,
        resolution: "720p",
        usdPerSecond: 0.28,
        maxUsd: 20,
        sceneSeconds: [4, 3],
        generatedSeconds: 7,
        plannedScenes: 2,
        estimatedGenerationUsd: 1.96,
        reserveUsd: 4,
      },
    };
    await database.query(
      `update property_video_jobs set status='failed',provider_phase='provider_failed',attempts=3,
      model_config=jsonb_build_object('engine','higgsfield-montage-v1','profile',$1::jsonb),montage_plan=$2::jsonb,
      last_error='BytePlus rejected scene 2 (HTTP 400; code InvalidParameter; duration 3s). Saved scenes are retained.'`,
      [JSON.stringify(profile), JSON.stringify(legacyPlan)],
    );
    await database.query(
      "update property_film_scenes set model_config=$1::jsonb,model_input='{\"duration\":4}'",
      [JSON.stringify(profile)],
    );
    await database.query(
      `insert into property_film_scenes(order_id,generation,shot_index,status,model_config,model_input)
      select order_id,montage_generation,1,'submitting',$1::jsonb,'{"duration":3}' from property_video_jobs`,
      [JSON.stringify(profile)],
    );
    const repair = (cap = 20, actor = agentA) =>
      database.query<{ admin_repair_byteplus_duration: any }>(
        "select admin_repair_byteplus_duration($1,$2,0.28,$3)",
        [propertyB, actor, cap],
      );
    await database.exec("set role authenticated");
    await assert.rejects(repair(), /permission denied/);
    await database.exec("reset role; set role service_role");
    await assert.rejects(repair(20, agentB), /Administrator access/);
    await assert.rejects(repair(1), /approved budget/);
    await database.exec(
      "reset role; update property_film_scenes set request_id='accepted-task' where shot_index=1; set role service_role",
    );
    await assert.rejects(repair(), /reconciliation/);
    await database.exec(
      "reset role; update property_film_scenes set request_id=null where shot_index=1; set role service_role",
    );
    const repaired = (await repair()).rows[0].admin_repair_byteplus_duration;
    assert.equal(repaired.budget.version, 3);
    assert.equal(repaired.budget.estimatedGenerationUsd, 2.24);
    assert.deepEqual(repaired.budget.sceneSeconds, [4, 4]);
    const saved = (
      await database.query<any>(
        "select montage_generation,montage_plan,source,attempts,montage_next_shot from property_video_jobs",
      )
    ).rows[0];
    assert.equal(saved.montage_generation, before.montage_generation);
    assert.equal(saved.attempts, 4);
    assert.equal(saved.montage_next_shot, 1);
    assert.deepEqual(saved.montage_plan.shots, legacyPlan.shots);
    assert.equal(saved.montage_plan.duration, 7);
    assert.deepEqual(saved.source, before.source);
    assert.deepEqual(
      (await database.query("select request_id from property_film_scenes"))
        .rows,
      [{ request_id: "task-paid" }],
    );
    await assert.rejects(repair(), /not eligible/);
  } finally {
    await database.close();
  }
});

test("protected administrators grant publication and video without faking payment or opening agent privileges", async () => {
  const database = await createTestDatabase();
  try {
    await database.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    const upgrade = await readFile(
      new URL("../supabase/sql-editor-platform-admin.sql", import.meta.url),
      "utf8",
    );
    await database.exec(upgrade);
    await database.exec(upgrade);
    await database.query(
      "insert into auth.users(id,email,raw_user_meta_data) values($1,'admin@example.com','{}'),($2,'agent@example.com','{\"role\":\"admin\"}')",
      [agentA, agentB],
    );
    await database.exec(
      "update profiles set name='Agent Name',phone='+1 555 123 4567'",
    );
    await database.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,'admin-test-home','A lovely home','A meaningful description of a beautiful home with room to live.','Austin, TX',500000,1500,array['https://example.com/home.jpg'])",
      [propertyB, agentB],
    );
    await database.exec("select activate_property_billing()");
    await database.exec(`set role authenticated; set app.user_id='${agentB}'`);
    assert.equal(
      (
        await database.query<{ is_platform_admin: boolean }>(
          "select is_platform_admin()",
        )
      ).rows[0].is_platform_admin,
      false,
      "Editable metadata cannot grant administrator access",
    );
    await assert.rejects(
      database.query("select grant_platform_admin('agent@example.com')"),
      /permission denied/i,
    );
    await assert.rejects(
      database.query("insert into platform_admins(user_id) values($1)", [
        agentB,
      ]),
      /permission denied/i,
    );
    await assert.rejects(
      database.query("select * from platform_account_directory"),
      /permission denied/i,
    );
    await assert.rejects(
      database.query("update properties set status='published' where id=$1", [
        propertyB,
      ]),
      /PAYMENT_REQUIRED/,
    );
    await assert.rejects(
      database.query("select admin_publish_property($1,$2,'free')", [
        propertyB,
        agentB,
      ]),
      /permission denied/i,
    );
    await database.exec("reset role; set role service_role");
    await assert.rejects(
      database.query("select grant_platform_admin('admin@example.com')"),
      /permission denied/i,
    );
    await assert.rejects(
      database.query("select admin_publish_property($1,$2,'free')", [
        propertyB,
        agentB,
      ]),
      /Administrator access required/i,
    );
    await database.exec("reset role");
    assert.equal(
      (
        await database.query<{ grant_platform_admin: string }>(
          "select grant_platform_admin('ADMIN@example.com')",
        )
      ).rows[0].grant_platform_admin,
      "MBP_ADMIN_GRANTED",
    );
    await database.exec(`set role authenticated; set app.user_id='${agentA}'`);
    assert.equal(
      (
        await database.query<{ is_platform_admin: boolean }>(
          "select is_platform_admin()",
        )
      ).rows[0].is_platform_admin,
      true,
    );
    assert.equal(
      (
        await database.query("select * from properties where id=$1", [
          propertyB,
        ])
      ).rows.length,
      0,
      "Client RLS still scopes direct access to the owner; admin reads use verified server routes",
    );
    await database.exec("reset role; set role service_role");
    const publish = async (
      attempt: number | null = null,
      session: string | null = null,
    ) =>
      (
        await database.query<{
          admin_publish_property: {
            published: boolean;
            complimentary: boolean;
            paid: boolean;
          };
        }>(
          "select admin_publish_property($1,$2,'Owner complimentary showcase',$3,$4)",
          [propertyB, agentA, session, attempt],
        )
      ).rows[0].admin_publish_property;
    // Validation failure rolls back the grant, order, audit and queued work.
    await database.exec("reset role");
    await database.query(
      "insert into properties(id,owner_id,slug) values($1,$2,'incomplete-admin-home')",
      [propertyA, agentB],
    );
    await database.exec("set role service_role");
    await assert.rejects(
      database.query(
        "select admin_publish_property($1,$2,'Incomplete draft')",
        [propertyA, agentA],
      ),
      /Complete the property/,
    );
    assert.equal(
      (
        await database.query(
          "select * from property_orders where property_id=$1",
          [propertyA],
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await database.query(
          "select * from property_admin_grants where property_id=$1",
          [propertyA],
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await database.query(
          "select * from platform_admin_audit where property_id=$1",
          [propertyA],
        )
      ).rows.length,
      0,
    );
    const result = await publish();
    assert.equal(result.published, true);
    assert.equal(result.complimentary, true);
    assert.equal(result.paid, false);
    const order = (
      await database.query<{
        id: string;
        status: string;
        paid_at: string | null;
        attempt: number;
        payment_intent_id: string | null;
      }>(
        "select id,status,paid_at,attempt,payment_intent_id from property_orders where property_id=$1",
        [propertyB],
      )
    ).rows[0];
    assert.equal(order.status, "pending");
    assert.equal(order.paid_at, null);
    assert.equal(order.payment_intent_id, null);
    assert.equal(
      (await database.query("select * from property_video_jobs")).rows.length,
      1,
    );
    await publish(order.attempt);
    assert.equal(
      (await database.query("select * from property_video_jobs")).rows.length,
      1,
      "Repeated admin publication cannot create another video job",
    );
    await assert.rejects(publish(order.attempt), /Checkout changed/);
    const lease = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    assert.ok(
      (
        await database.query<{ claim_property_montage: unknown }>(
          "select claim_property_montage($1,$2)",
          [order.id, lease],
        )
      ).rows[0].claim_property_montage,
      "Complimentary access starts the actual film worker",
    );
    const plan = {
      engine: "photo-montage-v1",
      shots: [{ image: "https://example.com/home.jpg" }],
    };
    await database.query("select checkpoint_property_montage($1,$2,1,$3)", [
      order.id,
      lease,
      JSON.stringify(plan),
    ]);
    await database.exec(
      "update property_video_jobs set next_poll_at=now()-interval '1 second'",
    );
    await database.query("select claim_property_montage($1,$2)", [
      order.id,
      lease,
    ]);
    await database.query("select checkpoint_property_montage($1,$2,1,null,1)", [
      order.id,
      lease,
    ]);
    await database.exec(
      "update property_video_jobs set next_poll_at=now()-interval '1 second'",
    );
    await database.query("select claim_property_montage($1,$2)", [
      order.id,
      lease,
    ]);
    assert.equal(
      (
        await database.query<{ checkpoint_property_montage: boolean }>(
          "select checkpoint_property_montage($1,$2,1,null,null,'https://example.com/film.mp4')",
          [order.id, lease],
        )
      ).rows[0].checkpoint_property_montage,
      true,
    );
    await database.exec("reset role; set role anon");
    const publicPage = (
      await database.query<{ get_public_property: { film: { src: string } } }>(
        "select get_public_property('admin-test-home')",
      )
    ).rows[0].get_public_property;
    assert.equal(publicPage.film.src, "https://example.com/film.mp4");
    await assert.rejects(
      database.query("select * from property_admin_grants"),
      /permission denied/i,
    );
    await database.exec("reset role; set role service_role");
    // Rebuild is an admin-only operation, preserves the old public film and
    // creates a new private generation so stale workers cannot overwrite clips.
    await database.exec("reset role");
    const cinemaUpgrade = await readFile(
      new URL("../supabase/sql-editor-cinematic-films.sql", import.meta.url),
      "utf8",
    );
    await database.exec(cinemaUpgrade);
    await database.exec(cinemaUpgrade);
    await database.exec("set role authenticated");
    await assert.rejects(
      database.query("select admin_rebuild_property_film($1,$2)", [
        propertyB,
        agentA,
      ]),
      /permission denied/,
    );
    await database.exec("reset role; set role service_role");
    await assert.rejects(
      database.query("select admin_rebuild_property_film($1,$2)", [
        propertyB,
        agentB,
      ]),
      /Administrator access/,
    );
    await database.query("select admin_rebuild_property_film($1,$2)", [
      propertyB,
      agentA,
    ]);
    const rebuilt = (
      await database.query<{
        montage_generation: string;
        video_url: string;
        status: string;
      }>("select montage_generation,video_url,status from property_video_jobs")
    ).rows[0];
    assert.ok(rebuilt.montage_generation);
    assert.equal(rebuilt.video_url, "https://example.com/film.mp4");
    assert.equal(rebuilt.status, "queued");
    await assert.rejects(
      database.query("select admin_rebuild_property_film($1,$2)", [
        propertyB,
        agentA,
      ]),
      /already processing/,
    );
    await database.exec("reset role; set role anon");
    assert.equal(
      (
        await database.query<{
          get_public_property: { film: { src: string } };
        }>("select get_public_property('admin-test-home')")
      ).rows[0].get_public_property.film.src,
      "https://example.com/film.mp4",
    );
    await database.exec("reset role; set role service_role");
    assert.equal(
      (
        await database.query<{ checkpoint_property_montage: boolean }>(
          "select checkpoint_property_montage($1,$2,1,null,null,'https://example.com/stale.mp4')",
          [order.id, lease],
        )
      ).rows[0].checkpoint_property_montage,
      false,
    );
    const nextLease = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await database.query("select claim_property_montage($1,$2)", [
      order.id,
      nextLease,
    ]);
    await database.query("select checkpoint_property_montage($1,$2,1,$3)", [
      order.id,
      nextLease,
      JSON.stringify(plan),
    ]);
    await database.exec(
      "update property_video_jobs set next_poll_at=now()-interval '1 second'",
    );
    await database.query("select claim_property_montage($1,$2)", [
      order.id,
      nextLease,
    ]);
    await database.query("select checkpoint_property_montage($1,$2,1,null,1)", [
      order.id,
      nextLease,
    ]);
    await database.exec(
      "update property_video_jobs set next_poll_at=now()-interval '1 second'",
    );
    await database.query("select claim_property_montage($1,$2)", [
      order.id,
      nextLease,
    ]);
    await database.query(
      "select checkpoint_property_montage($1,$2,1,null,null,'https://example.com/new-film.mp4')",
      [order.id, nextLease],
    );
    // Real payment events remain truthful and cannot revoke independent admin access.
    await database.query(
      "select apply_property_payment($1,'pi_late_real_payment','paid',100)",
      [order.id],
    );
    await database.query(
      "select apply_property_payment($1,'pi_late_real_payment','refunded',200)",
      [order.id],
    );
    assert.equal(
      (
        await database.query<{ status: string }>(
          "select status from property_orders where id=$1",
          [order.id],
        )
      ).rows[0].status,
      "refunded",
    );
    assert.equal(
      (
        await database.query<{ status: string }>(
          "select status from properties where id=$1",
          [propertyB],
        )
      ).rows[0].status,
      "published",
    );
    assert.equal(
      (
        await database.query<{ status: string }>(
          "select status from property_video_jobs",
        )
      ).rows[0].status,
      "completed",
    );
    const accounts = await database.query<Record<string, unknown>>(
      "select * from platform_account_directory",
    );
    assert.equal(accounts.rows.length, 2);
    assert.ok(!("encrypted_password" in accounts.rows[0]));
    const audit = await database.query<{ actor_id: string }>(
      "select actor_id from platform_admin_audit",
    );
    assert.ok(audit.rows.every((row) => row.actor_id === agentA));
    await database.exec("reset role");
    await database.query("delete from platform_admins where user_id=$1", [
      agentA,
    ]);
    await database.exec("set role service_role");
    await assert.rejects(publish(), /Administrator access required/i);
  } finally {
    await database.close();
  }
});

test("photo films resume shots after crashes and disputes, enforce paid leases, and deliver only complete films", async () => {
  const database = await createTestDatabase();
  try {
    await database.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    const installer = await readFile(
      new URL("../supabase/sql-editor-property-films.sql", import.meta.url),
      "utf8",
    );
    await database.exec(installer);
    await database.exec(installer);
    await database.query(
      "insert into auth.users(id,email) values($1,'filmmaker@example.com')",
      [agentA],
    );
    await database.exec(
      "update profiles set name='Agent Name',phone='+1 555 123 4567'",
    );
    await database.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,'film-home','A lovely home','A long and meaningful description of this lovely home.','Austin, TX',500000,1500,array['https://example.com/front.jpg','https://example.com/living.jpg'])",
      [propertyA, agentA],
    );
    await database.exec("select activate_property_billing()");
    const purchase = await database.query<{
      request_property_publication: { order: { id: string } };
    }>("select request_property_publication($1,$2)", [propertyA, agentA]);
    const order = purchase.rows[0].request_property_publication.order.id;
    const leaseA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      leaseB = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const claim = async (lease: string) =>
      (
        await database.query<{
          claim_property_montage: {
            attempts: number;
            montage_next_shot: number;
          } | null;
        }>("select claim_property_montage($1,$2)", [order, lease])
      ).rows[0].claim_property_montage;
    const checkpoint = async (
      lease: string,
      plan: unknown = null,
      next: number | null = null,
      url: string | null = null,
      error: string | null = null,
    ) =>
      (
        await database.query<{ checkpoint_property_montage: boolean }>(
          "select checkpoint_property_montage($1,$2,1,$3,$4,$5,$6)",
          [order, lease, plan ? JSON.stringify(plan) : null, next, url, error],
        )
      ).rows[0].checkpoint_property_montage;
    const due = () =>
      database.exec(
        "update property_video_jobs set next_poll_at=now()-interval '1 second',lease_until=now()-interval '1 second'",
      );
    await database.exec("set role authenticated");
    await assert.rejects(claim(leaseA), /permission denied/i);
    await assert.rejects(checkpoint(leaseA), /permission denied/i);
    await database.exec("reset role; set role service_role");
    assert.equal(await claim(leaseA), null);
    await database.query(
      "select apply_property_payment($1,'pi_film','paid',100)",
      [order],
    );
    assert.equal((await claim(leaseA))?.attempts, 1);
    assert.equal(await claim(leaseB), null);
    const plan = {
      engine: "photo-montage-v1",
      shots: [
        { image: "https://example.com/front.jpg" },
        { image: "https://example.com/living.jpg" },
      ],
    };
    assert.equal(await checkpoint(leaseA, plan), true);
    await due();
    assert.equal((await claim(leaseB))?.attempts, 1);
    assert.equal(
      await checkpoint(leaseA, null, 1),
      false,
      "Stale lease cannot advance progress",
    );
    assert.equal(
      await checkpoint(leaseB, null, null, "https://example.com/premature.mp4"),
      false,
    );
    assert.equal(
      await checkpoint(leaseB, null, 2),
      false,
      "Cannot skip a shot",
    );
    assert.equal(await checkpoint(leaseB, null, 1), true);
    await due();
    assert.equal((await claim(leaseA))?.montage_next_shot, 1);
    // A renderer crash has no paid-provider ambiguity; resume the same shot.
    await due();
    assert.equal((await claim(leaseB))?.montage_next_shot, 1);
    assert.equal(await checkpoint(leaseA, null, 2), false);
    await database.query(
      "select apply_property_payment($1,'pi_film','disputed',200)",
      [order],
    );
    assert.equal(await checkpoint(leaseB, null, 2), false);
    await database.query(
      "select apply_property_payment($1,'pi_film','paid',300)",
      [order],
    );
    await database.query("select request_property_publication($1,$2)", [
      propertyA,
      agentA,
    ]);
    await due();
    const restored = await claim(leaseA);
    assert.equal(restored?.attempts, 1);
    assert.equal(restored?.montage_next_shot, 1);
    assert.equal(await checkpoint(leaseA, null, 2), true);
    await due();
    await claim(leaseB);
    assert.equal(
      await checkpoint(leaseB, null, null, "https://example.com/film.mp4"),
      true,
    );
    assert.equal(
      await checkpoint(leaseB, null, null, "https://example.com/film.mp4"),
      false,
    );
    const state = await database.query<{
      status: string;
      video_status: string;
    }>(
      "select v.status,o.video_status from property_video_jobs v join property_orders o on o.id=v.order_id",
    );
    assert.deepEqual(state.rows[0], {
      status: "completed",
      video_status: "delivered",
    });
    await database.exec("reset role");
    const bucket = await database.query<{ public: boolean }>(
      "select public from storage.buckets where id='property-video-work'",
    );
    assert.equal(bucket.rows[0].public, false);
  } finally {
    await database.close();
  }
});

test("signup creates a private profile and agents see only their own data", async () => {
  await asAgent(agentA);
  const profiles = await db.query<{ id: string }>(
    "select id from public.profiles",
  );
  assert.deepEqual(
    profiles.rows.map((x) => x.id),
    [agentA],
  );
  const properties = await db.query<{ id: string }>(
    "select id from public.properties",
  );
  assert.deepEqual(
    properties.rows.map((x) => x.id),
    [propertyA],
  );
  const update = await db.query(
    "update public.properties set title = 'Stolen listing' where id = $1 returning id",
    [propertyB],
  );
  assert.equal(update.rows.length, 0);
  await assert.rejects(
    db.query(
      "insert into public.properties(owner_id,slug) values ($1,'spoofed-owner')",
      [agentB],
    ),
    /row-level security/i,
  );
});
test("public access exposes published content, hides drafts and private profile fields", async () => {
  await asAgent(agentA);
  await db.query(
    "update public.properties set construction_year=1987 where id=$1",
    [propertyA],
  );
  await asAnon();
  await assert.rejects(
    db.query("select * from public.profiles"),
    /permission denied/i,
  );
  await assert.rejects(
    db.query("select * from public.properties"),
    /permission denied/i,
  );
  const published = await db.query<{
    data: {
      property: Record<string, unknown>;
      profile: Record<string, unknown>;
    };
  }>("select public.get_public_property('published-home') as data");
  assert.equal(published.rows[0].data.property.title, "A beautiful home");
  assert.equal(published.rows[0].data.property.construction_year, 1987);
  assert.equal(published.rows[0].data.property.owner_id, undefined);
  assert.equal(published.rows[0].data.profile.id, undefined);
  const draft = await db.query<{ data: null }>(
    "select public.get_public_property('private-draft') as data",
  );
  assert.equal(draft.rows[0].data, null);
});
test("profile changes appear immediately on every public design", async () => {
  await asAgent(agentA);
  await db.query(
    "update public.profiles set name='Updated Agent' where id=$1",
    [agentA],
  );
  for (const template of ["editorial", "minimal", "panorama"]) {
    await asAgent(agentA);
    await db.query("update public.properties set template=$1 where id=$2", [
      template,
      propertyA,
    ]);
    await asAnon();
    const data = await db.query<{ name: string }>(
      "select public.get_public_property('published-home')->'profile'->>'name' as name",
    );
    assert.equal(data.rows[0].name, "Updated Agent");
  }
});
test("database validation prevents incomplete publication and changes to public URLs", async () => {
  await asAgent(agentB);
  await assert.rejects(
    db.query("update public.properties set status='published' where id=$1", [
      propertyB,
    ]),
    /published_details_complete/i,
  );
  await asAgent(agentA);
  await assert.rejects(
    db.query("update public.profiles set phone='' where id=$1", [agentA]),
    /complete contact details/i,
  );
  await assert.rejects(
    db.query("update public.properties set slug='renamed' where id=$1", [
      propertyA,
    ]),
    /cannot be changed/i,
  );
  await assert.rejects(
    db.query(
      "update public.properties set images=array['javascript:alert(1)'] where id=$1",
      [propertyA],
    ),
    /HTTPS storage/i,
  );
});
test("contact forms route to the correct owner, limit repeat sends, and hide messages from other accounts", async () => {
  await asAnon();
  const args = [
    "published-home",
    "Visitor Name",
    "visitor@example.com",
    "",
    "I would love to arrange a showing.",
  ];
  for (let i = 0; i < 3; i++) {
    const result = await db.query<{ result: string }>(
      "select public.submit_property_inquiry($1,$2,$3,$4,$5) as result",
      args,
    );
    assert.equal(result.rows[0].result, "received");
  }
  const limited = await db.query<{ result: string }>(
    "select public.submit_property_inquiry($1,$2,$3,$4,$5) as result",
    args,
  );
  assert.equal(limited.rows[0].result, "rate_limited");
  const draft = await db.query<{ result: string }>(
    "select public.submit_property_inquiry($1,$2,$3,$4,$5) as result",
    ["private-draft", ...args.slice(1)],
  );
  assert.equal(draft.rows[0].result, "unavailable");
  await assert.rejects(
    db.query("select * from public.inquiries"),
    /permission denied/i,
  );
  await asAgent(agentB);
  assert.equal(
    (await db.query("select * from public.inquiries")).rows.length,
    0,
  );
  await asAgent(agentA);
  assert.equal(
    (await db.query("select * from public.inquiries where not is_demo")).rows
      .length,
    3,
  );
});
test("a contact request without a message reaches the existing inbox", async () => {
  const parsed = validateInquiry({
    slug: "published-home",
    name: "Contact Guest",
    email: "no-message@example.com",
    phone: "",
    message: "",
  });
  assert.ok(parsed.ok);
  const value = parsed.value;
  await asAnon();
  const result = await db.query<{ result: string }>(
    "select public.submit_property_inquiry($1,$2,$3,$4,$5) as result",
    [value.slug, value.name, value.email, value.phone, value.message],
  );
  assert.equal(result.rows[0].result, "received");
  await asAgent(agentA);
  const saved = await db.query<{ message: string }>(
    "select message from public.inquiries where email = 'no-message@example.com'",
  );
  assert.equal(saved.rows[0].message, "Nu a fost completat niciun mesaj.");
});

test("a preferred viewing date reaches only the listing agent’s existing inbox", async () => {
  const future = new Date();
  future.setUTCDate(future.getUTCDate() + 2);
  const preferredDate = future.toISOString().slice(0, 10);
  const parsed = validateInquiry({
    slug: "published-home",
    name: "Viewing Guest",
    email: "viewing@example.com",
    phone: "+1 202 555 0100",
    message: "Please call to confirm.",
    preferredDate,
  });
  assert.ok(parsed.ok);
  const value = parsed.value;
  await asAnon();
  const result = await db.query<{ result: string }>(
    "select public.submit_property_inquiry($1,$2,$3,$4,$5) as result",
    [value.slug, value.name, value.email, value.phone, value.message],
  );
  assert.equal(result.rows[0].result, "received");
  await asAgent(agentB);
  assert.equal(
    (
      await db.query(
        "select * from public.inquiries where email = 'viewing@example.com'",
      )
    ).rows.length,
    0,
  );
  await asAgent(agentA);
  const saved = await db.query<{ message: string; property_id: string }>(
    "select message, property_id from public.inquiries where email = 'viewing@example.com'",
  );
  assert.equal(saved.rows[0].message, value.message);
  assert.ok(saved.rows[0].message.includes(preferredDate));
  assert.equal(saved.rows[0].property_id, propertyA);
});

test("property stories remain owner-controlled, are public only with the listing, and have a durable budget", async () => {
  await asAnon();
  await assert.rejects(
    db.query("select public.reserve_property_story($1)", [propertyA]),
    /permission denied/i,
  );
  await asAgent(agentB);
  assert.equal(
    (
      await db.query<{ result: string }>(
        "select public.reserve_property_story($1) as result",
        [propertyA],
      )
    ).rows[0].result,
    "unavailable",
  );
  await asAgent(agentA);
  await assert.rejects(
    db.query("select * from public.property_story_usage"),
    /permission denied/i,
  );
  await assert.rejects(
    db.query("delete from public.property_story_usage"),
    /permission denied/i,
  );
  const reserve = async () =>
    (
      await db.query<{ result: string }>(
        "select public.reserve_property_story($1) as result",
        [propertyA],
      )
    ).rows[0].result;
  assert.equal(await reserve(), "reserved");
  assert.equal(await reserve(), "cooldown");
  for (let i = 1; i < 20; i++) {
    await db.exec(
      "reset role; update public.property_story_usage set last_started_at = now() - interval '2 minutes';",
    );
    await asAgent(agentA);
    assert.equal(await reserve(), "reserved");
  }
  await db.exec(
    "reset role; update public.property_story_usage set last_started_at = now() - interval '2 minutes';",
  );
  await asAgent(agentA);
  assert.equal(await reserve(), "daily_limit");
  await db.exec(
    "reset role; update public.property_story_usage set usage_day = current_date - 1;",
  );
  await asAgent(agentA);
  assert.equal(await reserve(), "reserved");
  const copy = {
    version: 1,
    source: "example",
    content: { heroLine: "Property-specific copy" },
  };
  await db.query("update public.properties set website_copy = $1 where id=$2", [
    JSON.stringify(copy),
    propertyA,
  ]);
  await asAgent(agentB);
  assert.equal(
    (
      await db.query(
        "update public.properties set website_copy = null where id=$1 returning id",
        [propertyA],
      )
    ).rows.length,
    0,
  );
  await asAnon();
  const published = await db.query<{
    data: { property: { website_copy: unknown } };
  }>("select public.get_public_property('published-home') as data");
  assert.deepEqual(published.rows[0].data.property.website_copy, copy);
});

test("the stories update upgrades the original schema without replacing existing listings", async () => {
  const isolated = await createTestDatabase();
  try {
    await isolated.exec(
      await readFile(
        new URL(
          "../supabase/migrations/202610230001_initial.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await isolated.query(
      "insert into auth.users(id, email) values ($1, 'existing@example.com')",
      [agentA],
    );
    await isolated.query(
      "insert into public.properties(id, owner_id, slug, title) values ($1, $2, 'existing-home', 'Existing property')",
      [propertyA, agentA],
    );
    const before = (await isolated.query("select * from public.properties"))
      .rows[0];
    await isolated.exec(
      await readFile(
        new URL("../supabase/sql-editor-property-stories.sql", import.meta.url),
        "utf8",
      ),
    );
    const { website_copy, ...unchanged } = (
      await isolated.query<Record<string, unknown>>(
        "select * from public.properties",
      )
    ).rows[0];
    assert.equal(website_copy, null);
    assert.deepEqual(unchanged, before);
  } finally {
    await isolated.close();
  }
});

test("the additive stories installer can be reapplied without changing listings", async () => {
  await db.exec("reset role;");
  const before = await db.query("select * from public.properties order by id");
  const update = await readFile(
    new URL("../supabase/sql-editor-property-stories.sql", import.meta.url),
    "utf8",
  );
  await db.exec(update);
  await db.exec(update);
  assert.deepEqual(
    (await db.query("select * from public.properties order by id")).rows,
    before.rows,
  );
});

test("the daily limit upgrade preserves usage from the five-attempt limit", async () => {
  await db.exec("reset role;");
  const { rows: before } = await db.query(
    `insert into public.property_story_usage (owner_id, usage_day, attempts, last_started_at)
     values ($1, (now() at time zone 'UTC')::date, 5, now() - interval '2 minutes')
     on conflict (owner_id) do update set usage_day = excluded.usage_day,
       attempts = excluded.attempts, last_started_at = excluded.last_started_at
     returning *`,
    [agentA],
  );
  await db.exec(`
    alter table public.property_story_usage
      drop constraint property_story_usage_attempts_check,
      add constraint property_story_usage_attempts_check check (attempts between 0 and 5);
  `);
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/202610240001_property_stories.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const reserve = () =>
    db.query<{ status: string }>(
      "select public.reserve_property_story($1) as status",
      [propertyA],
    );
  await asAgent(agentA);
  assert.equal((await reserve()).rows[0].status, "daily_limit");
  await db.exec("reset role;");
  const upgrade = await readFile(
    new URL(
      "../supabase/sql-editor-property-story-daily-limit.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await db.exec(upgrade);
  await db.exec(upgrade);
  const { rows: after } = await db.query(
    "select * from public.property_story_usage where owner_id = $1",
    [agentA],
  );
  assert.deepEqual(after, before);
  await asAgent(agentA);
  assert.equal((await reserve()).rows[0].status, "reserved");
  await db.exec("reset role;");
  const {
    rows: [usage],
  } = await db.query<{ attempts: number }>(
    "select attempts from public.property_story_usage where owner_id = $1",
    [agentA],
  );
  assert.equal(usage.attempts, 6);
});

test("unpublishing removes public access immediately", async () => {
  await asAgent(agentA);
  await db.query("update public.properties set status='draft' where id=$1", [
    propertyA,
  ]);
  await asAnon();
  const data = await db.query<{ data: null }>(
    "select public.get_public_property('published-home') as data",
  );
  assert.equal(data.rows[0].data, null);
});
test("storage policies prevent uploads and deletes in another agent’s directory", async () => {
  await asAgent(agentA);
  await db.query(
    "insert into storage.objects(bucket_id,name) values ('property-images',$1)",
    [`${agentA}/${propertyA}/photo.webp`],
  );
  await assert.rejects(
    db.query(
      "insert into storage.objects(bucket_id,name) values ('property-images',$1)",
      [`${agentB}/stolen.webp`],
    ),
    /row-level security/i,
  );
  await asAgent(agentB);
  assert.equal(
    (await db.query("select * from storage.objects")).rows.length,
    0,
  );
  assert.equal(
    (await db.query("delete from storage.objects returning id")).rows.length,
    0,
  );
});

test("rerunning the SQL Editor installer preserves existing agent data", async () => {
  await db.exec("reset role;");
  const before = await db.query("select * from public.properties order by id");
  const installer = await readFile(
    new URL("../supabase/sql-editor-setup.sql", import.meta.url),
    "utf8",
  );
  await assert.rejects(db.exec(installer), /already exists/i);
  await db.exec("rollback;");
  const after = await db.query("select * from public.properties order by id");
  assert.deepEqual(after.rows, before.rows);
});

test("a late storage conflict rolls back the entire SQL Editor installation", async () => {
  const isolated = await createTestDatabase();
  try {
    await isolated.exec(`
      insert into storage.buckets(id, name, public)
      values ('property-images', 'Existing private bucket', false);
    `);
    const installer = await readFile(
      new URL("../supabase/sql-editor-setup.sql", import.meta.url),
      "utf8",
    );
    await assert.rejects(isolated.exec(installer), /duplicate key/i);
    await isolated.exec("rollback;");
    const tables = await isolated.query(`select
      to_regclass('public.profiles') as profiles,
      to_regclass('public.properties') as properties,
      to_regclass('public.inquiries') as inquiries`);
    assert.deepEqual(tables.rows, [
      { profiles: null, properties: null, inquiries: null },
    ]);
    const bucket = await isolated.query(
      "select name, public from storage.buckets",
    );
    assert.deepEqual(bucket.rows, [
      { name: "Existing private bucket", public: false },
    ]);
  } finally {
    await isolated.close();
  }
});

test("account tools upgrade safely, isolate portraits and deletes, and preserve leads after property deletion", async () => {
  const database = await createTestDatabase();
  const role = (id: string) =>
    database.exec(
      `reset role; set role authenticated; set app.user_id = '${id}';`,
    );
  try {
    await database.exec(
      await readFile(
        new URL(
          "../supabase/migrations/202610230001_initial.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await database.exec(
      `insert into auth.users(id,email,raw_user_meta_data) values ('${agentA}','a@example.com','{"name":"Agent A"}'),('${agentB}','b@example.com','{"name":"Agent B"}'); update public.profiles set phone = '+1 202 555 0148';`,
    );
    await role(agentA);
    await database.query(
      "insert into public.properties(id,owner_id,slug,title,description,location,price,area,images,status) values ($1,$2,'portrait-home','Portrait home','A complete description for this lovely property.','Austin, TX',500000,2000,array['https://example.com/home.jpg'],'published')",
      [propertyA, agentA],
    );
    await database.exec("reset role;");
    await database.query(
      "insert into public.inquiries(property_id,owner_id,name,email,message) values ($1,$2,'Buyer','buyer@example.com','Please arrange a private tour.')",
      [propertyA, agentA],
    );
    const upgrade = await readFile(
      new URL("../supabase/sql-editor-account-tools.sql", import.meta.url),
      "utf8",
    );
    await database.exec(upgrade);
    await database.exec(upgrade);
    await role(agentA);
    const avatar = `https://project.supabase.co/storage/v1/object/public/agent-avatars/${agentA}/photo.webp`;
    await database.query(
      "update public.profiles set avatar_url = $1 where id = $2",
      [avatar, agentA],
    );
    await database.query(
      "insert into storage.objects(bucket_id,name) values ('agent-avatars',$1)",
      [`${agentA}/photo.webp`],
    );
    await assert.rejects(
      database.query(
        "insert into storage.objects(bucket_id,name) values ('agent-avatars',$1)",
        [`${agentB}/photo.webp`],
      ),
    );
    await role(agentB);
    const forbidden = await database.query<{ deleted: boolean }>(
      "select public.delete_owned_property($1) as deleted",
      [propertyA],
    );
    assert.equal(forbidden.rows[0].deleted, false);
    assert.equal(
      (
        await database.query(
          "delete from public.inquiries where owner_id = $1 returning id",
          [agentA],
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await database.query(
          "update public.profiles set avatar_url = '' where id = $1 returning id",
          [agentA],
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await database.query(
          "delete from storage.objects where bucket_id = 'agent-avatars' returning id",
        )
      ).rows.length,
      0,
    );
    await database.exec("reset role; set role anon; set app.user_id = ''; ");
    const publicPage = await database.query<{
      page: { profile: { avatar_url: string } };
    }>("select public.get_public_property('portrait-home') as page");
    assert.equal(publicPage.rows[0].page.profile.avatar_url, avatar);
    await assert.rejects(
      database.query("select public.delete_owned_property($1)", [propertyA]),
    );
    await role(agentA);
    assert.equal(
      (
        await database.query<{ deleted: boolean }>(
          "select public.delete_owned_property($1) as deleted",
          [propertyA],
        )
      ).rows[0].deleted,
      true,
    );
    const leads = await database.query<{ property_id: string | null }>(
      "select property_id from public.inquiries",
    );
    assert.equal(leads.rows.length, 1);
    assert.equal(leads.rows[0].property_id, null);
    assert.equal(
      (await database.query("delete from public.inquiries returning id")).rows
        .length,
      1,
    );
    await database.exec("reset role; set role anon; set app.user_id = ''; ");
    assert.equal(
      (
        await database.query<{ page: null }>(
          "select public.get_public_property('portrait-home') as page",
        )
      ).rows[0].page,
      null,
    );
  } finally {
    await database.close();
  }
});

test("paid publication intent publishes once, preserves payment on invalid drafts, and queues one private video job", async () => {
  const database = await createTestDatabase();
  try {
    await database.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    const upgrade = await readFile(
      new URL("../supabase/sql-editor-publish-workflow.sql", import.meta.url),
      "utf8",
    );
    await database.exec(upgrade);
    await database.exec(upgrade);
    await database.query(
      "insert into auth.users(id,email,raw_user_meta_data) values($1,'agent@example.com','{\"name\":\"Agent Owner\"}')",
      [agentA],
    );
    await database.exec("update profiles set phone='+1 202 555 0123'");
    await database.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,'payment-property','A beautiful property','A generous home with light-filled living spaces.','Austin, TX',900000,2000,array['https://example.com/cover.jpg'])",
      [propertyA, agentA],
    );
    await database.exec("set role authenticated");
    await assert.rejects(
      database.query("select request_property_publication($1,$2)", [
        propertyA,
        agentA,
      ]),
      /permission denied/,
    );
    await assert.rejects(
      database.query("select * from property_video_jobs"),
      /permission denied/,
    );
    await database.exec("reset role; set role service_role");
    await database.query("select activate_property_billing()");
    await assert.rejects(
      database.query("select request_property_publication($1,$2)", [
        propertyA,
        agentB,
      ]),
      /Property not available/,
    );
    const request = await database.query<{
      request_property_publication: { order: { id: string } };
    }>("select request_property_publication($1,$2)", [propertyA, agentA]);
    const order = request.rows[0].request_property_publication.order.id;
    assert.equal(
      (await database.query("select * from property_video_jobs")).rows.length,
      0,
    );
    await database.query("select apply_property_payment($1,$2,$3,$4)", [
      order,
      "pi_publish",
      "paid",
      100,
    ]);
    await database.exec("reset role");
    assert.equal(
      (
        await database.query<{ status: string }>(
          "select status from properties where id=$1",
          [propertyA],
        )
      ).rows[0].status,
      "published",
    );
    const job = await database.query<{
      status: string;
      source: { images: string[] };
    }>("select * from property_video_jobs");
    assert.equal(job.rows.length, 1);
    assert.equal(job.rows[0].status, "queued");
    assert.equal(job.rows[0].source.images[0], "https://example.com/cover.jpg");
    await database.exec("update property_video_jobs set status='failed'");
    assert.equal(
      (
        await database.query<{ retry_property_video: boolean }>(
          "select retry_property_video($1,$2)",
          [propertyA, agentB],
        )
      ).rows[0].retry_property_video,
      false,
    );
    assert.equal(
      (
        await database.query<{ retry_property_video: boolean }>(
          "select retry_property_video($1,$2)",
          [propertyA, agentA],
        )
      ).rows[0].retry_property_video,
      true,
    );
    assert.equal(
      (
        await database.query<{ retry_property_video: boolean }>(
          "select retry_property_video($1,$2)",
          [propertyA, agentA],
        )
      ).rows[0].retry_property_video,
      false,
    );
    await database.query("update properties set status='draft' where id=$1", [
      propertyA,
    ]);
    await database.query("select apply_property_payment($1,$2,$3,$4)", [
      order,
      "pi_publish",
      "paid",
      100,
    ]);
    assert.equal(
      (
        await database.query<{ status: string }>(
          "select status from properties where id=$1",
          [propertyA],
        )
      ).rows[0].status,
      "draft",
    );
    await database.query("select request_property_publication($1,$2)", [
      propertyA,
      agentA,
    ]);
    assert.equal(
      (await database.query("select * from property_video_jobs")).rows.length,
      1,
    );
    await database.exec(
      "update property_video_jobs set status='completed',video_url='https://example.com/film.mp4'",
    );
    await database.exec("set role anon");
    const pub = await database.query<{
      get_public_property: { film: { src: string } };
    }>("select get_public_property('payment-property')");
    assert.equal(
      pub.rows[0].get_public_property.film.src,
      "https://example.com/film.mp4",
    );
    await database.exec("reset role");
    await database.query("select apply_property_payment($1,$2,$3,$4)", [
      order,
      "pi_publish",
      "refunded",
      200,
    ]);
    assert.equal(
      (
        await database.query<{ status: string }>(
          "select status from property_video_jobs",
        )
      ).rows[0].status,
      "cancelled",
    );
    assert.equal(
      (
        await database.query<{ retry_property_video: boolean }>(
          "select retry_property_video($1,$2)",
          [propertyA, agentA],
        )
      ).rows[0].retry_property_video,
      false,
    );
    assert.equal(
      (
        await database.query<{ status: string }>(
          "select status from properties where id=$1",
          [propertyA],
        )
      ).rows[0].status,
      "draft",
    );

    // If the saved facts become invalid while Checkout is open, retain the paid
    // receipt and let the owner fix the draft without paying again.
    await database.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,'review-property','Another beautiful home','A long, inviting description of this lovely property.','Austin, TX',500000,1500,array['https://example.com/home.jpg'])",
      [propertyB, agentA],
    );
    const next = await database.query<{
      request_property_publication: { order: { id: string } };
    }>("select request_property_publication($1,$2)", [propertyB, agentA]);
    const second = next.rows[0].request_property_publication.order.id;
    await database.query("update properties set description='' where id=$1", [
      propertyB,
    ]);
    await database.query("select apply_property_payment($1,$2,$3,$4)", [
      second,
      "pi_review",
      "paid",
      300,
    ]);
    const paid = await database.query<{
      status: string;
      publication_error: string;
    }>("select status,publication_error from property_orders where id=$1", [
      second,
    ]);
    assert.equal(paid.rows[0].status, "paid");
    assert.match(paid.rows[0].publication_error, /Review your property/);
    assert.equal(
      (
        await database.query<{ status: string }>(
          "select status from properties where id=$1",
          [propertyB],
        )
      ).rows[0].status,
      "draft",
    );
    await database.query(
      "update properties set description='A long, inviting description of this lovely property.' where id=$1",
      [propertyB],
    );
    await database.query("select request_property_publication($1,$2)", [
      propertyB,
      agentA,
    ]);
    assert.equal(
      (
        await database.query<{ status: string }>(
          "select status from properties where id=$1",
          [propertyB],
        )
      ).rows[0].status,
      "published",
    );
  } finally {
    await database.close();
  }
});

test("Higgsfield jobs lease one submission, recover callbacks without a second charge, pin the model, and reject refunded delivery", async () => {
  const database = await createTestDatabase();
  try {
    await database.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    await database.exec(
      await readFile(
        new URL("../supabase/sql-editor-higgsfield.sql", import.meta.url),
        "utf8",
      ),
    );
    await database.query(
      "insert into auth.users(id,email) values($1,'agent@example.com')",
      [agentA],
    );
    await database.exec(
      "update profiles set name='Agent Name',phone='+1 555 123 4567'",
    );
    await database.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$3,'video-home-one','A lovely home','A long, meaningful description of this lovely property.','Austin, TX',500000,1500,array['https://example.com/home.jpg']),($2,$3,'video-home-two','Another home','Another long, meaningful description of this lovely property.','Austin, TX',600000,1800,array['https://example.com/home2.jpg'])",
      [propertyA, propertyB, agentA],
    );
    await database.exec("select activate_property_billing()");
    const reserve = async (id: string) =>
      (
        await database.query<{
          request_property_publication: { order: { id: string } };
        }>("select request_property_publication($1,$2)", [id, agentA])
      ).rows[0].request_property_publication.order.id;
    const order = await reserve(propertyA),
      second = await reserve(propertyB);
    const model = {
      endpoint: "vendor/model-a",
      input: {},
      output: { kind: "video", path: "video.url" },
    };
    const leaseA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      leaseB = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const claim = async (id: string, lease: string, config = model) =>
      (
        await database.query<{
          claim_property_video: {
            attempts: number;
            provider_request_id: string;
            model_config: typeof model;
          } | null;
        }>("select claim_property_video($1,$2,$3,$4)", [
          id,
          lease,
          JSON.stringify(config),
          JSON.stringify({ image: "saved-image" }),
        ])
      ).rows[0].claim_property_video;
    await database.exec("set role authenticated");
    await assert.rejects(claim(order, leaseA), /permission denied/i);
    await database.exec("reset role; set role service_role");
    assert.equal(await claim(order, leaseA), null, "Unpaid jobs cannot start");
    await database.query(
      "select apply_property_payment($1,'pi_video_one','paid',100)",
      [order],
    );
    assert.equal((await claim(order, leaseA))?.attempts, 1);
    assert.equal(
      await claim(order, leaseB),
      null,
      "Concurrent workers cannot submit the same job",
    );
    await database.query(
      "update property_video_jobs set lease_until=now()-interval '1 second' where order_id=$1",
      [order],
    );
    assert.equal(
      await claim(order, leaseB),
      null,
      "Expired submissions without an ID are not retried",
    );
    assert.equal(
      (
        await database.query<{ provider_phase: string }>(
          "select provider_phase from property_video_jobs where order_id=$1",
          [order],
        )
      ).rows[0].provider_phase,
      "uncertain",
    );
    const bind = async (attempt: number, requestId: string) =>
      (
        await database.query<{ bind_property_video_request: boolean }>(
          "select bind_property_video_request($1,$2,$3)",
          [order, attempt, requestId],
        )
      ).rows[0].bind_property_video_request;
    assert.equal(await bind(2, "request-wrong-attempt"), false);
    assert.equal(
      await bind(1, "request-original"),
      true,
      "A verified late callback recovers the request",
    );
    assert.equal(await bind(1, "request-other"), false);
    const resumed = await claim(order, leaseB, {
      ...model,
      endpoint: "vendor/model-b",
    });
    assert.equal(resumed?.provider_request_id, "request-original");
    assert.equal(
      resumed?.model_config.endpoint,
      "vendor/model-a",
      "Changing models never changes a running job",
    );
    const finish = async (id: string, lease: string) =>
      (
        await database.query<{ advance_property_video: boolean }>(
          "select advance_property_video($1,$2,1,'completed','https://storage.example/video.mp4',null)",
          [id, lease],
        )
      ).rows[0].advance_property_video;
    assert.equal(
      await finish(order, leaseA),
      false,
      "A stale lease cannot deliver",
    );
    assert.equal(await finish(order, leaseB), true);
    assert.equal(
      await finish(order, leaseB),
      false,
      "Duplicate completion does not mutate finished jobs",
    );
    assert.equal(
      (
        await database.query<{ video_status: string }>(
          "select video_status from property_orders where id=$1",
          [order],
        )
      ).rows[0].video_status,
      "delivered",
    );
    await database.query(
      "select apply_property_payment($1,'pi_video_two','paid',100)",
      [second],
    );
    assert.equal((await claim(second, leaseA))?.attempts, 1);
    await database.query(
      "select bind_property_video_request($1,1,'request-second')",
      [second],
    );
    await database.query(
      "select advance_property_video($1,$2,1,'failed',null,'Provider failed')",
      [second, leaseA],
    );
    const retry = async () =>
      (
        await database.query<{ retry_property_video: boolean }>(
          "select retry_property_video($1,$2)",
          [propertyB, agentA],
        )
      ).rows[0].retry_property_video;
    assert.equal(await retry(), false, "Retries have a cooldown");
    await database.query(
      "update property_video_jobs set updated_at=now()-interval '2 minutes' where order_id=$1",
      [second],
    );
    assert.equal(await retry(), true);
    assert.equal((await claim(second, leaseB))?.attempts, 2);
    await database.query(
      "select bind_property_video_request($1,2,'request-second-attempt')",
      [second],
    );
    await database.query(
      "select apply_property_payment($1,'pi_video_two','disputed',150)",
      [second],
    );
    await database.query(
      "select apply_property_payment($1,'pi_video_two','paid',160)",
      [second],
    );
    await database.query("select request_property_publication($1,$2)", [
      propertyB,
      agentA,
    ]);
    const restored = await claim(second, leaseA);
    assert.equal(
      restored?.attempts,
      2,
      "A won dispute does not create another generation",
    );
    assert.equal(restored?.provider_request_id, "request-second-attempt");
    await database.query(
      "select apply_property_payment($1,'pi_video_two','refunded',200)",
      [second],
    );
    assert.equal(
      (
        await database.query<{ bind_property_video_request: boolean }>(
          "select bind_property_video_request($1,2,'request-new')",
          [second],
        )
      ).rows[0].bind_property_video_request,
      false,
    );
    assert.equal(
      await finish(second, leaseB),
      false,
      "A refunded job cannot publish media",
    );
    assert.equal(await retry(), false);
    await database.exec("reset role; set role anon");
    await assert.rejects(
      database.exec("select * from property_video_jobs"),
      /permission denied/i,
    );
    const publicData = await database.query<{
      get_public_property: { film: { src: string } };
    }>("select get_public_property('video-home-one')");
    assert.equal(
      publicData.rows[0].get_public_property.film.src,
      "https://storage.example/video.mp4",
    );
  } finally {
    await database.close();
  }
});

test("multi-photo Higgsfield requests are reserved once, recover by callback, keep leases and reject refunded work", async () => {
  const database = await createTestDatabase();
  try {
    await database.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    const upgrade = await readFile(
      new URL("../supabase/sql-editor-higgsfield-films.sql", import.meta.url),
      "utf8",
    );
    await database.exec(upgrade);
    await database.exec(upgrade);
    await database.query(
      "insert into auth.users(id,email) values($1,'admin@example.com'),($2,'agent@example.com')",
      [agentA, agentB],
    );
    await database.exec(
      "update profiles set name='Agent Name',phone='+1 555 123 4567'; select grant_platform_admin('admin@example.com'); select activate_property_billing()",
    );
    await database.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,'ai-film-home','A lovely home','A detailed property description for our cinematic film.','Austin',500000,1500,array['https://example.com/front.jpg','https://example.com/back.jpg'])",
      [propertyB, agentB],
    );
    await database.exec("set role service_role");
    await database.query("select admin_publish_property($1,$2,'Showcase')", [
      propertyB,
      agentA,
    ]);
    const order = (
      await database.query<{ id: string }>(
        "select id from property_orders where property_id=$1",
        [propertyB],
      )
    ).rows[0].id;
    const a = "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      b = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    let model: Record<string, unknown> = {
      endpoint: "minimax/hailuo-2.3/standard/image-to-video",
      input: { duration: 6 },
      output: { kind: "video", path: "video.url" },
    };
    const claim = async (lease: string) =>
      (
        await database.query<{
          claim_property_ai_film: { montage_generation: string } | null;
        }>("select claim_property_ai_film($1,$2,$3)", [
          order,
          lease,
          JSON.stringify(model),
        ])
      ).rows[0].claim_property_ai_film;
    const reserve = async (lease: string) =>
      (
        await database.query<{
          reserve_property_film_scene: {
            submit: boolean;
            request_id: string;
          } | null;
        }>("select reserve_property_film_scene($1,$2,1,'{\"duration\":6}')", [
          order,
          lease,
        ])
      ).rows[0].reserve_property_film_scene;
    const due = () =>
      database.exec(
        "update property_video_jobs set next_poll_at=now()-interval '1 second',lease_until=now()-interval '1 second'",
      );
    const first = await claim(a);
    assert.ok(first);
    assert.equal(await claim(b), null);
    const generation = first.montage_generation;
    assert.equal(
      (
        await database.query<{ bind_property_video_request: boolean }>(
          "select bind_property_video_request($1,1,'legacy_late_callback')",
          [order],
        )
      ).rows[0].bind_property_video_request,
      false,
      "Legacy callbacks cannot attach to a new film generation",
    );
    const plan = {
      engine: "higgsfield-montage-v1",
      shots: [
        { image: "https://example.com/front.jpg" },
        { image: "https://example.com/back.jpg" },
      ],
    };
    await database.query("select checkpoint_property_ai_film($1,$2,1,$3)", [
      order,
      a,
      JSON.stringify(plan),
    ]);
    await due();
    await claim(a);
    assert.equal((await reserve(a))?.submit, true);
    // Process dies after sending POST, before saving its request ID.
    await due();
    await claim(b);
    assert.equal(await reserve(b), null);
    assert.equal(
      (
        await database.query<{ provider_phase: string }>(
          "select provider_phase from property_video_jobs",
        )
      ).rows[0].provider_phase,
      "uncertain",
    );
    assert.equal(
      await claim(a),
      null,
      "Uncertain submissions are not automatically retried",
    );
    assert.equal(
      (
        await database.query<{ bind_property_film_scene: boolean }>(
          "select bind_property_film_scene($1,$2,0,'hf_first')",
          [order, generation],
        )
      ).rows[0].bind_property_film_scene,
      true,
    );
    await claim(b);
    assert.deepEqual((await reserve(b))?.submit, false);
    assert.equal((await reserve(b))?.request_id, "hf_first");
    assert.equal(
      (
        await database.query<{ checkpoint_property_ai_film: boolean }>(
          "select checkpoint_property_ai_film($1,$2,1,null,0)",
          [order, a],
        )
      ).rows[0].checkpoint_property_ai_film,
      false,
      "Stale lease rejected",
    );
    assert.equal(
      (
        await database.query<{ checkpoint_property_ai_film: boolean }>(
          "select checkpoint_property_ai_film($1,$2,1,null,null,0)",
          [order, b],
        )
      ).rows[0].checkpoint_property_ai_film,
      false,
      "Cannot edit before generation finishes",
    );
    await database.query("select checkpoint_property_ai_film($1,$2,1,null,0)", [
      order,
      b,
    ]);
    await due();
    await claim(a);
    assert.equal((await reserve(a))?.submit, true);
    await database.query(
      "select bind_property_film_scene($1,$2,1,'hf_second')",
      [order, generation],
    );
    await database.query("select checkpoint_property_ai_film($1,$2,1,null,1)", [
      order,
      a,
    ]);
    for (let i = 0; i < 2; i++) {
      await due();
      await claim(a);
      await database.query(
        "select checkpoint_property_ai_film($1,$2,1,null,null,$3)",
        [order, a, i],
      );
    }
    await due();
    await claim(a);
    await database.query(
      "select checkpoint_property_ai_film($1,$2,1,null,null,null,'https://example.com/ai-film.mp4')",
      [order, a],
    );
    assert.equal(
      (await database.query("select * from property_film_scenes")).rows.length,
      2,
    );
    await database.query(
      "select admin_rebuild_property_film($1,$2,'higgsfield-montage-v1')",
      [propertyB, agentA],
    );
    model = {
      provider: "byteplus",
      endpoint: "dreamina-seedance-2-5-260628",
      input: { duration: 6 },
      output: { kind: "video", path: "content.video_url" },
    };
    const rebuilt = await claim(a);
    assert.ok(rebuilt);
    const savedProvider = await database.query<{ provider: string }>(
      "select model_config->'profile'->>'provider' as provider from property_video_jobs where order_id=$1",
      [order],
    );
    assert.equal(savedProvider.rows[0].provider, "byteplus");
    assert.notEqual(rebuilt.montage_generation, generation);
    assert.equal(
      (
        await database.query<{ bind_property_film_scene: boolean }>(
          "select bind_property_film_scene($1,$2,0,'hf_stale')",
          [order, generation],
        )
      ).rows[0].bind_property_film_scene,
      false,
    );
    await database.exec("reset role; set role authenticated");
    await assert.rejects(
      database.query("select * from property_film_scenes"),
      /permission denied/,
    );
    await assert.rejects(claim(a), /permission denied/);
    // An ordinary paid order loses generation/delivery eligibility on refund.
    await database.exec("reset role");
    await database.query(
      "delete from property_admin_grants where order_id=$1",
      [order],
    );
    await database.exec("set role service_role");
    await database.query(
      "select apply_property_payment($1,'pi_ai_film','paid',100)",
      [order],
    );
    await database.query("select checkpoint_property_ai_film($1,$2,1,$3)", [
      order,
      a,
      JSON.stringify(plan),
    ]);
    await database.query(
      "select apply_property_payment($1,'pi_ai_film','disputed',150)",
      [order],
    );
    await database.query(
      "select apply_property_payment($1,'pi_ai_film','paid',200)",
      [order],
    );
    await database.query("select request_property_publication($1,$2)", [
      propertyB,
      agentB,
    ]);
    const resumed = (
      await database.query<{
        status: string;
        montage_generation: string;
        montage_plan: unknown;
      }>(
        "select status,montage_generation,montage_plan from property_video_jobs",
      )
    ).rows[0];
    assert.equal(resumed.status, "processing");
    assert.equal(resumed.montage_generation, rebuilt.montage_generation);
    assert.ok(
      resumed.montage_plan,
      "Won disputes preserve the existing provider film plan",
    );
    await database.query(
      "select apply_property_payment($1,'pi_ai_film','refunded',300)",
      [order],
    );
    assert.equal(await reserve(a), null);
    assert.equal(
      (
        await database.query<{ checkpoint_property_ai_film: boolean }>(
          "select checkpoint_property_ai_film($1,$2,1,$3)",
          [order, a, JSON.stringify(plan)],
        )
      ).rows[0].checkpoint_property_ai_film,
      false,
    );
    await due();
    assert.equal(await claim(a), null);
  } finally {
    await database.close();
  }
});

test("forty-photo migration accepts 40 saved images, rejects 41, and can be reapplied", async () => {
  await db.exec("reset role");
  const upgrade = await readFile(
    new URL("../supabase/sql-editor-forty-photos.sql", import.meta.url),
    "utf8",
  );
  await db.exec(upgrade);
  await db.exec(upgrade);
  const listing = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  await asAgent(agentA);
  await db.query(
    "insert into properties(id,owner_id,slug,images) values($1,$2,'forty-photographs',$3)",
    [
      listing,
      agentA,
      Array.from({ length: 40 }, (_, i) => `https://example.com/${i}.webp`),
    ],
  );
  await assert.rejects(
    db.query(
      "update properties set images=array_append(images,'https://example.com/extra.webp') where id=$1",
      [listing],
    ),
    /properties_images_check/,
  );
  await db.query("delete from properties where id=$1", [listing]);
});

test("lead notifications are private, owner-scoped, durable and fenced against duplicate workers", async () => {
  const database = await createTestDatabase();
  try {
    await database.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    await database.exec(
      await readFile(
        new URL(
          "../supabase/sql-editor-lead-notifications.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await database.query<Record<string, unknown>>(
      "insert into auth.users(id,email) values ($1,'login-a@example.com'),($2,'login-b@example.com')",
      [agentA, agentB],
    );
    await database.query<Record<string, unknown>>(
      "update public.profiles set name='Agent A',phone='+1 202 555 0100',email='public-contact@example.com' where id=$1",
      [agentA],
    );
    await database.query<Record<string, unknown>>(
      "insert into public.properties(id,owner_id,slug,title,description,location,price,area,images,status) values ($1,$2,'lead-notification-test','Notification home','A long and meaningful property description for buyers.','Austin, TX',500000,2000,array['https://example.com/photo.jpg'],'published')",
      [propertyA, agentA],
    );
    await database.exec("set role anon; set app.user_id='';");
    const submitted = await database.query<Record<string, unknown>>(
      "select public.submit_property_inquiry('lead-notification-test','Test Buyer','lead@example.com','1234567890','Please arrange a private viewing.') as result",
    );
    assert.equal(submitted.rows[0].result, "received");
    await assert.rejects(
      database.query<Record<string, unknown>>(
        "select * from public.lead_email_jobs",
      ),
      /permission denied/,
    );
    await assert.rejects(
      database.query<Record<string, unknown>>(
        "select * from public.claim_lead_emails(2)",
      ),
      /permission denied/,
    );
    await database.exec("reset role");
    const lead = (
      await database.query<{ id: string; read_at: string | null }>(
        "select id,read_at from public.inquiries where not is_demo",
      )
    ).rows[0];
    assert.equal(lead.read_at, null);
    const queue = (
      await database.query<{
        recipient: string;
        details: Record<string, string>;
      }>("select recipient,details from public.lead_email_jobs")
    ).rows;
    assert.equal(queue.length, 1);
    assert.equal(queue[0].recipient, "login-a@example.com");
    assert.equal(queue[0].details.propertyTitle, "Notification home");
    await database.exec(`set role authenticated; set app.user_id='${agentB}';`);
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select public.mark_inquiries_read($1) as count",
          [[lead.id]],
        )
      ).rows[0].count,
      0,
    );
    await assert.rejects(
      database.query<Record<string, unknown>>(
        "select * from public.lead_email_jobs",
      ),
      /permission denied/,
    );
    await database.exec(`set app.user_id='${agentA}';`);
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select public.mark_inquiries_read($1) as count",
          [[lead.id]],
        )
      ).rows[0].count,
      1,
    );
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select public.mark_inquiries_read($1) as count",
          [[lead.id]],
        )
      ).rows[0].count,
      0,
    );
    await assert.rejects(
      database.query<Record<string, unknown>>(
        "update public.inquiries set name='Tampered'",
      ),
      /permission denied/,
    );
    await database.exec("reset role; set role service_role");
    const claim = (
      await database.query<{ inquiry_id: string; lease_token: string }>(
        "select * from public.claim_lead_emails(2)",
      )
    ).rows[0];
    assert.equal(claim.inquiry_id, lead.id);
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select * from public.claim_lead_emails(2)",
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select public.finish_lead_email($1,$2,$3) as ok",
          [lead.id, agentB, "fake-provider"],
        )
      ).rows[0].ok,
      false,
    );
    await database.query<Record<string, unknown>>(
      "select public.finish_lead_email($1,$2,null,'provider_unavailable',true)",
      [lead.id, claim.lease_token],
    );
    await database.query<Record<string, unknown>>(
      "update public.lead_email_jobs set available_at=now()-interval '1 second'",
    );
    const retry = (
      await database.query<{ lease_token: string }>(
        "select * from public.claim_lead_emails(2)",
      )
    ).rows[0];
    assert.notEqual(retry.lease_token, claim.lease_token);
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select public.finish_lead_email($1,$2,$3) as ok",
          [lead.id, claim.lease_token, "stale-provider"],
        )
      ).rows[0].ok,
      false,
    );
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select public.finish_lead_email($1,$2,$3) as ok",
          [lead.id, retry.lease_token, "resend-message"],
        )
      ).rows[0].ok,
      true,
    );
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select * from public.claim_lead_emails(2)",
        )
      ).rows.length,
      0,
    );
    await database.query<Record<string, unknown>>(
      "update public.lead_email_jobs set status='processing',locked_until=now()-interval '1 minute',first_attempt_at=now()-interval '21 hours'",
    );
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select * from public.claim_lead_emails(2)",
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select status from public.lead_email_jobs",
        )
      ).rows[0].status,
      "failed",
    );
    await database.exec(
      `reset role; set role authenticated; set app.user_id='${agentA}';`,
    );
    await database.query<Record<string, unknown>>(
      "delete from public.inquiries where id=$1",
      [lead.id],
    );
    await database.exec("reset role");
    assert.equal(
      (
        await database.query<Record<string, unknown>>(
          "select * from public.lead_email_jobs",
        )
      ).rows.length,
      0,
    );
  } finally {
    await database.close();
  }
});

test("two-scene BytePlus window locks reservations, preserves order, and reconciles the correct ambiguous or rejected scene", async () => {
  const database = await createTestDatabase();
  try {
    for (const name of [
      "sql-editor-setup.sql",
      "sql-editor-byteplus-parallel.sql",
      "sql-editor-byteplus-parallel.sql",
    ])
      await database.exec(
        await readFile(new URL(`../supabase/${name}`, import.meta.url), "utf8"),
      );
    await database.query(
      "insert into auth.users(id,email) values($1,'admin@example.com'),($2,'agent@example.com')",
      [agentA, agentB],
    );
    await database.exec(
      "update profiles set name='Agent Name',phone='+1 555 123 4567'; select grant_platform_admin('admin@example.com'); select activate_property_billing()",
    );
    await database.query(
      "insert into properties(id,owner_id,slug,title,description,location,price,area,images) values($1,$2,'parallel-home','A home','A detailed property description for our cinematic film.','Austin',500000,1500,array['https://example.com/front.jpg'])",
      [propertyB, agentB],
    );
    await database.exec("set role service_role");
    await database.query("select admin_publish_property($1,$2,'Showcase')", [
      propertyB,
      agentA,
    ]);
    const order = (
      await database.query<{ id: string }>(
        "select id from property_orders where property_id=$1",
        [propertyB],
      )
    ).rows[0].id;
    const lease = "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      otherLease = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const profile = {
      provider: "byteplus",
      endpoint: "dreamina-seedance-2-5-260628",
      input: { duration: 4, resolution: "720p", generate_audio: false },
    };
    const input = { duration: 4, resolution: "720p", generate_audio: false };
    const plan = {
      engine: "higgsfield-montage-v1",
      shots: [{ seconds: 4 }, { seconds: 4 }, { seconds: 4 }],
      generationBudget: { version: 3, sceneSeconds: [4, 4, 4] },
    };
    const claim = async () =>
      (
        await database.query<any>("select claim_property_ai_film($1,$2,$3)", [
          order,
          lease,
          JSON.stringify(profile),
        ])
      ).rows[0].claim_property_ai_film;
    const checkpoint = (fields: string, values: unknown[] = []) =>
      database.query<any>(
        `select checkpoint_property_ai_film($1,$2,1${fields})`,
        [order, lease, ...values],
      );
    const ahead = (index: number, token = lease, body = input) =>
      database.query<any>("select reserve_byteplus_lookahead($1,$2,1,$3,$4)", [
        order,
        token,
        index,
        JSON.stringify(body),
      ]);
    const bind = (index: number, id: string) =>
      database.query<any>("select bind_property_film_scene($1,$2,$3,$4)", [
        order,
        generation,
        index,
        id,
      ]);
    const current = () =>
      database.query<any>("select reserve_property_film_scene($1,$2,1,$3)", [
        order,
        lease,
        JSON.stringify(input),
      ]);
    const first = await claim();
    const generation = first.montage_generation;
    await checkpoint(",$3", [JSON.stringify(plan)]);
    await claim();
    assert.equal(
      (await ahead(1)).rows[0].reserve_byteplus_lookahead,
      null,
      "Never submit lookahead before first task is accepted",
    );
    assert.equal(
      (await current()).rows[0].reserve_property_film_scene.submit,
      true,
    );
    await bind(0, "parallel-0");
    assert.equal(
      (await ahead(1, otherLease)).rows[0].reserve_byteplus_lookahead,
      null,
    );
    assert.equal(
      (await ahead(2)).rows[0].reserve_byteplus_lookahead,
      null,
      "No third in-flight scene",
    );
    assert.equal(
      (await ahead(1, lease, { ...input, duration: 5 })).rows[0]
        .reserve_byteplus_lookahead,
      null,
      "No source duration beyond the budget snapshot",
    );
    assert.equal(
      (await ahead(1)).rows[0].reserve_byteplus_lookahead.submit,
      true,
    );
    assert.equal(
      (await bind(1, "parallel-1")).rows[0].bind_property_film_scene,
      true,
    );
    assert.equal(
      (await ahead(1)).rows[0].reserve_byteplus_lookahead.submit,
      false,
    );
    assert.equal(
      (await checkpoint(",null,1")).rows[0].checkpoint_property_ai_film,
      false,
      "A faster second scene cannot change the film order",
    );
    assert.equal(
      (await checkpoint(",null,0")).rows[0].checkpoint_property_ai_film,
      true,
    );
    await claim();
    assert.equal(
      (await current()).rows[0].reserve_property_film_scene.request_id,
      "parallel-1",
    );
    assert.equal(
      (await current()).rows[0].reserve_property_film_scene.submit,
      false,
    );
    assert.equal(
      (await ahead(2)).rows[0].reserve_byteplus_lookahead.submit,
      true,
    );
    await database.exec("begin; savepoint accepted_late");
    await checkpoint(
      ",null,null,null,null,'Unconfirmed lookahead','uncertain'",
    );
    assert.equal(
      (
        await database.query<any>(
          "select provider_phase from property_video_jobs",
        )
      ).rows[0].provider_phase,
      "uncertain",
    );
    assert.equal(
      (
        await database.query<any>(
          "select status from property_film_scenes where shot_index=2",
        )
      ).rows[0].status,
      "uncertain",
    );
    assert.equal(await claim(), null);
    await assert.rejects(
      database.query("select admin_resume_byteplus_film($1,$2)", [
        propertyB,
        agentA,
      ]),
      /cannot be resumed safely/,
    );
    // The failed statement aborted the transaction: restore the reserved scene.
    await database.exec("rollback to accepted_late");
    await checkpoint(
      ",null,null,null,null,'Unconfirmed lookahead','uncertain'",
    );
    assert.equal(
      (await bind(2, "parallel-2-late")).rows[0].bind_property_film_scene,
      true,
      "A verified late task ID can reconcile the lookahead",
    );
    await database.exec(
      "rollback to accepted_late; release accepted_late; commit",
    );
    await checkpoint(
      ",null,null,null,null,'BytePlus rejected scene 3 (HTTP 429; code RateLimitExceeded; duration 4s). Saved scenes are retained.','failed'",
    );
    await database.query("select admin_resume_byteplus_film($1,$2)", [
      propertyB,
      agentA,
    ]);
    assert.deepEqual(
      (
        await database.query(
          "select shot_index,request_id from property_film_scenes order by shot_index",
        )
      ).rows,
      [
        { shot_index: 0, request_id: "parallel-0" },
        { shot_index: 1, request_id: "parallel-1" },
      ],
    );
    const saved = (
      await database.query<any>(
        "select montage_generation,montage_next_shot,montage_plan,byteplus_parallel from property_video_jobs",
      )
    ).rows[0];
    assert.equal(saved.montage_generation, generation);
    assert.equal(saved.montage_next_shot, 1);
    assert.deepEqual(saved.montage_plan, plan);
    assert.equal(
      saved.byteplus_parallel,
      false,
      "Manual recovery after rate limiting switches this film to sequential processing",
    );
    await database.exec("reset role; set role authenticated");
    await assert.rejects(ahead(2), /permission denied/);
  } finally {
    await database.close();
  }
});

test("Romania migration is repeatable, defaults to 249 RON and preserves historical USD receipts", async () => {
  await db.exec("reset role; begin");
  try {
    const migration = await readFile(
      new URL(
        "../supabase/migrations/202611130001_romania_package.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await db.exec(migration);
    await db.exec(migration);
    for (const table of ["property_orders", "stripe_test_orders"]) {
      const inserted = await db.query<{ amount: number; currency: string }>(
        `insert into ${table} default values returning amount,currency`,
      );
      assert.deepEqual(inserted.rows[0], { amount: 24900, currency: "ron" });
      await db.exec(
        `insert into ${table}(amount,currency,status) values(9700,'usd','paid')`,
      );
      await db.exec("savepoint bad_pair");
      await assert.rejects(
        db.exec(`insert into ${table}(amount,currency) values(9700,'ron')`),
        /check constraint/,
      );
      await db.exec("rollback to savepoint bad_pair");
    }
  } finally {
    await db.exec("rollback");
  }
});

test("public discovery filters published matches by exact or minimum bedrooms, city, transaction, currency and inclusive price", async () => {
  const discovery = await createTestDatabase();
  try {
    await discovery.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    await discovery.query(
      "insert into auth.users(id,email,raw_user_meta_data) values ($1,'search@example.com','{\"name\":\"Agent Test\"}')",
      [agentA],
    );
    await discovery.exec("update public.profiles set phone='+40 700 000 001'");
    for (const script of ["county", "bucharest-ilfov"]) {
      await discovery.exec(
        await readFile(
          new URL(
            `../supabase/sql-editor-discovery-${script}.sql`,
            import.meta.url,
          ),
          "utf8",
        ),
      );
    }
    await discovery.query(
      `
      insert into public.properties(owner_id,slug,title,description,location,city,type,transaction,currency,price,area,rooms,bedrooms,images,status)
      select $1, fixture.slug, 'Proprietate de test', 'O descriere suficient de completă pentru publicare.', fixture.address, fixture.city,
        fixture.kind, fixture.offer, fixture.currency, fixture.price, 80, fixture.rooms, fixture.bedrooms, array['https://example.com/home.jpg'], fixture.status
      from (values
        ('lower-bound','Strada Lalelelor 12, București, România',null,'Condo','sale','EUR',50000,null,2,'published'),
        ('upper-bound','Aleea Primăverii 20, București, România','București','Condo','sale','EUR',100000,3,2,'published'),
        ('too-expensive','Aleea Primăverii 22, București, România','București','Condo','sale','EUR',100001,2,2,'published'),
        ('wrong-currency','Aleea Primăverii 25, București, România','București','Condo','sale','RON',75000,2,2,'published'),
        ('rent-house','Strada Florilor 11, București, România','București','House','rent','EUR',500,3,3,'published'),
        ('seven-bedroom-villa','Strada Florilor 71, București, România','București','House','sale','EUR',450000,8,7,'published'),
        ('eight-bedroom-villa','Strada Florilor 81, București, România','București','House','sale','EUR',450000,7,8,'published'),
        ('ten-bedroom-villa','Strada Florilor 101, București, România','București','House','sale','EUR',450000,null,10,'published'),
        ('legacy-rooms','Strada Visului 17, București, România',null,'Condo','sale','EUR',75000,2,3,'published'),
        ('studio-without-bedroom','Strada Visului 19, București, România',null,'Studio','sale','EUR',45000,1,0,'published'),
        ('different-city','Strada Ilfov 12, Cluj-Napoca, România',null,'Condo','sale','EUR',75000,2,2,'published'),
        ('numeric-town','1 Decembrie, Ilfov',null,'Condo','sale','EUR',75000,2,2,'published'),
        ('legacy-voluntari','Strada Florilor 8, Voluntari, România',null,'Condo','sale','EUR',75000,2,2,'published'),
        ('postal-code','Strada Viilor 8, Tunari 077180, România',null,'Condo','sale','EUR',75000,2,2,'published'),
        ('confirmed-county','Strada Mică 17, Berceni, România','Berceni','Condo','sale','EUR',75000,2,2,'published'),
        ('ambiguous-town','Strada Mică 18, Berceni, România','Berceni','Condo','sale','EUR',75000,2,2,'published'),
        ('other-county','Strada Mică 19, Berceni, România','Berceni','Condo','sale','EUR',75000,2,2,'published'),
        ('draft-house','Aleea Primăverii 30, Iași, România','Iași','Condo','sale','EUR',75000,2,2,'draft')
      ) fixture(slug,address,city,kind,offer,currency,price,rooms,bedrooms,status)
    `,
      [agentA],
    );
    await discovery.exec(`
      update public.properties
      set bathrooms = 2, amenities = array['Terasă', 'Parcare'], google_place_id = 'ChIJ-test-discovery'
      where slug = 'lower-bound';
      update public.properties set county = 'Județul Ilfov' where slug = 'confirmed-county';
      update public.properties set county = 'Județul Prahova' where slug = 'other-county';
      set role anon;
    `);
    await assert.rejects(
      discovery.query("select * from public.property_discovery"),
      /permission denied/i,
    );
    const filtered = (
      await discovery.query<{
        data: {
          total: number;
          city: string;
          items: {
            slug: string;
            owner_id?: string;
            bedrooms: number;
            bathrooms: number;
            amenities: string[];
            google_place_id: string | null;
          }[];
        };
      }>(
        "select public.find_public_listings('sale','apartamente',2,'bucuresti',50000,100000,'EUR') as data",
      )
    ).rows[0].data;
    assert.equal(filtered.total, 2);
    assert.equal(filtered.city, "București");
    assert.deepEqual(filtered.items.map(({ slug }) => slug).sort(), [
      "lower-bound",
      "upper-bound",
    ]);
    assert.ok(filtered.items.every((row) => row.owner_id === undefined));
    assert.ok(filtered.items.every((row) => row.bedrooms === 2));
    const card = filtered.items.find((row) => row.slug === "lower-bound");
    assert.equal(card?.bathrooms, 2);
    assert.deepEqual(card?.amenities, ["Terasă", "Parcare"]);
    assert.equal(card?.google_place_id, "ChIJ-test-discovery");
    const combined = (
      await discovery.query<{
        data: {
          total: number;
          city: string;
          items: { slug: string; bucharest_ilfov?: boolean }[];
        };
      }>(
        "select public.find_public_listings('sale','apartamente',2,'bucuresti-ilfov',50000,100000,'EUR') as data",
      )
    ).rows[0].data;
    assert.equal(combined.city, "București / Ilfov");
    assert.equal(combined.total, 6);
    assert.deepEqual(combined.items.map(({ slug }) => slug).sort(), [
      "confirmed-county",
      "legacy-voluntari",
      "lower-bound",
      "numeric-town",
      "postal-code",
      "upper-bound",
    ]);
    assert.ok(combined.items.every((row) => row.bucharest_ilfov === undefined));
    const villas = async (rooms: number) =>
      (
        await discovery.query<{
          data: { total: number; items: { slug: string }[] };
        }>(
          "select public.find_public_listings('sale','case',$1,'bucuresti',300000,500000,'EUR') as data",
          [rooms],
        )
      ).rows[0].data.items
        .map(({ slug }) => slug)
        .sort();
    assert.deepEqual(await villas(-8), [
      "eight-bedroom-villa",
      "ten-bedroom-villa",
    ]);
    assert.deepEqual(await villas(8), ["eight-bedroom-villa"]);
    await assert.rejects(villas(-7), /Invalid listing filters/);
    const rent = (
      await discovery.query<{ data: { total: number } }>(
        "select public.find_public_listings('rent') as data",
      )
    ).rows[0].data;
    assert.equal(rent.total, 1);
    assert.deepEqual(
      (
        await discovery.query(
          "select slug from public.get_public_listing_cities() order by slug",
        )
      ).rows,
      ["berceni", "bucuresti", "cluj-napoca", "tunari", "voluntari"].map(
        (slug) => ({ slug }),
      ),
    );
    const categories = (
      await discovery.query<{
        transaction: string;
        kind: string | null;
        rooms: number | null;
        city_slug: string | null;
      }>("select * from public.get_public_listing_categories()")
    ).rows;
    assert.ok(
      categories.some(
        (row) =>
          row.kind === "apartamente" &&
          row.rooms === 2 &&
          row.city_slug === "bucuresti",
      ),
    );
    assert.ok(
      categories.some(
        (row) =>
          row.transaction === "rent" &&
          row.kind === null &&
          row.rooms === null &&
          row.city_slug === null,
      ),
    );
    assert.ok(categories.every((row) => row.city_slug !== "iasi"));
    assert.ok(
      categories.every(
        (row) => row.kind !== "garsoniere" || row.rooms === null,
      ),
    );
  } finally {
    await discovery.close();
  }
});

test("inquiry sequences send confirmation for new leads, schedule a viewing reminder after 16 hours and cancel when unavailable", async () => {
  const database = await createTestDatabase();
  try {
    await database.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    await database.exec(
      await readFile(
        new URL(
          "../supabase/sql-editor-inquiry-email-sequence.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await database.query(
      "insert into auth.users(id,email) values($1,'private-login@example.com')",
      [agentA],
    );
    await database.exec(
      "update profiles set name='Mara Ionescu',email='public@example.com',phone='+40 700 000 000'",
    );
    await database.query(
      `insert into properties(id,owner_id,slug,title,description,location,price,area,images,status)
      values($1,$2,'sequence-home','Apartamentul din Traian','O descriere suficient de lungă pentru publicare.','Strada Traian 15, București',120000,60,
      array['https://example.com/photo.jpg'],'published')`,
      [propertyA, agentA],
    );

    await database.exec(`select submit_property_inquiry_with_confirmation(
      'sequence-home','Nume Client','legacy-promo@example.com','0712345678',
      'Aș dori detalii despre proprietate',null,true
    );
    update inquiry_email_sequences set sequence_step='followup',email_payload='{"subject":"De ce să cumperi"}'
      where recipient='legacy-promo@example.com';`);
    const reminderMigration = await readFile(
      new URL(
        "../supabase/sql-editor-viewing-request-reminder.sql",
        import.meta.url,
      ),
      "utf8",
    );
    for (let i = 0; i < 2; i += 1)
      assert.equal(
        (await database.exec(reminderMigration)).at(-1)?.rows[0].status,
        "MBP_VIEWING_REQUEST_REMINDER_READY",
      );

    const submit = async (recipient: string, viewing = true) =>
      (
        await database.query<{ result: string }>(
          `select public.submit_property_inquiry_with_viewing_reminder('sequence-home','Nume Client',$1,'0712345678',
         'Aș dori să primesc detalii', case when $2 then timezone('UTC',now())::date + 1 end) result`,
          [recipient, viewing],
        )
      ).rows[0].result;
    await database.exec("set role anon");
    assert.equal(await submit("contact@example.com", false), "received");
    assert.equal(await submit("viewer@example.com"), "received");
    assert.equal(await submit("cancel@example.com"), "received");
    assert.equal(await submit("withdrawn@example.com"), "received");
    assert.equal(
      (
        await database.query<{
          result: string;
        }>(`select submit_property_inquiry_with_confirmation(
        'sequence-home','Nume Client','legacy-form@example.com','0712345678',
        'Aș dori să programez o vizionare',timezone('UTC',now())::date + 1,true
      ) result`)
      ).rows[0].result,
      "received",
    );
    assert.equal(
      await submit("cross@example.com,other@example.com", true),
      "invalid",
    );
    await assert.rejects(
      database.exec("select * from inquiry_email_sequences"),
      /permission denied/,
    );
    await assert.rejects(
      database.exec("select * from claim_inquiry_emails(5)"),
      /permission denied/,
    );
    await assert.rejects(
      database.exec("select cancel_inquiry_followup(gen_random_uuid())"),
      /permission denied/,
    );

    await database.exec("reset role; set role service_role");
    const claim = () =>
      database.query<{
        inquiry_id: string;
        recipient: string;
        lease_token: string;
        sequence_step: string;
        cancel_token: string | null;
        consented_at: string | null;
        details: { property: { price: number }; contact: { email: string } };
      }>("select * from claim_inquiry_emails(5)");
    const initial = (await claim()).rows;
    assert.equal(initial.length, 5);
    assert.ok(
      initial.every(
        (job) =>
          job.sequence_step === "confirmation" && job.consented_at === null,
      ),
    );
    assert.ok(
      initial.every(
        (job) => job.details.contact.email === "public@example.com",
      ),
    );
    assert.equal(
      initial.find((job) => job.recipient === "legacy-form@example.com")
        ?.cancel_token,
      null,
    );
    assert.equal((await claim()).rows.length, 0);
    const finish = async (
      job: (typeof initial)[number],
      lease = job.lease_token,
    ) =>
      (
        await database.query<{ ok: boolean }>(
          "select finish_inquiry_email($1,$2,'provider-id',null,true) ok",
          [job.inquiry_id, lease],
        )
      ).rows[0].ok;
    assert.equal(await finish(initial[0], agentB), false);
    for (const job of initial) assert.equal(await finish(job), true);
    assert.equal((await claim()).rows.length, 0);
    const scheduled = (
      await database.query<{
        recipient: string;
        delay: string;
        status: string;
      }>(
        "select recipient,(extract(epoch from available_at-confirmed_at)/3600)::int::text delay,status from inquiry_email_sequences order by recipient",
      )
    ).rows;
    assert.equal(
      scheduled.find((job) => job.recipient === "contact@example.com")?.status,
      "sent",
    );
    assert.ok(
      scheduled
        .filter((job) => job.status === "pending")
        .every((job) => job.delay === "16"),
    );
    assert.equal(scheduled.filter((job) => job.status === "pending").length, 3);
    const canceled = initial.find(
      (job) => job.recipient === "cancel@example.com",
    )!;
    await database.query("select cancel_inquiry_followup($1)", [
      canceled.cancel_token,
    ]);
    await database.exec(
      "update inquiry_email_sequences set available_at=now()-interval '1 minute' where recipient='viewer@example.com'",
    );
    await database.exec(
      "reset role; update properties set price=125000 where slug='sequence-home'; set role service_role",
    );
    const due = (await claim()).rows;
    assert.deepEqual(
      due.map((job) => job.recipient),
      ["viewer@example.com"],
    );
    assert.equal(due[0].sequence_step, "followup");
    assert.equal(due[0].details.property.price, 125000);
    assert.equal(await finish(due[0]), true);

    await database.exec(
      "reset role; update properties set status='draft' where slug='sequence-home'; set role service_role",
    );
    await database.exec(
      "update inquiry_email_sequences set available_at=now()-interval '1 minute' where recipient='withdrawn@example.com'",
    );
    assert.equal((await claim()).rows.length, 0);
    assert.deepEqual(
      (
        await database.query<{ recipient: string }>(
          "select recipient from inquiry_email_sequences where status='canceled' order by recipient",
        )
      ).rows,
      [
        { recipient: "cancel@example.com" },
        { recipient: "legacy-promo@example.com" },
        { recipient: "withdrawn@example.com" },
      ],
    );
    await database.exec("reset role");
    assert.equal(
      (
        await database.query<{ count: number }>(
          "select count(*)::int count from lead_email_jobs where recipient='private-login@example.com'",
        )
      ).rows[0].count,
      6,
    );
  } finally {
    await database.close();
  }
});

test("agent CRM captures requested days, saves appointments with their stage, and isolates agent and owner accounts", async () => {
  const database = await createTestDatabase();
  try {
    const readSql = (file: string) =>
      readFile(new URL(`../supabase/${file}`, import.meta.url), "utf8");
    await database.exec(await readSql("sql-editor-setup.sql"));
    const upgrade = await readSql("sql-editor-agent-inquiries-crm.sql");

    await database.query(
      "insert into auth.users(id,email) values($1,'crm-agent@example.com'),($2,'crm-owner@example.com')",
      [agentA, agentB],
    );
    await database.query(
      `update profiles set name='Nume Public',phone='+40 700 000 000',
      profile_role=case when id=$1 then 'agent' else 'owner' end`,
      [agentA],
    );
    await database.query(
      `insert into properties(id,owner_id,slug,title,description,location,price,area,images,status)
      values($1,$2,'crm-agent-home','Apartamentul agentului','O descriere suficient de lungă pentru publicare.','Strada Traian 15, București',120000,60,
      array['https://example.com/photo.jpg'],'published'),
      ($3,$4,'crm-owner-home','Apartamentul proprietarului','O descriere suficient de lungă pentru publicare.','Strada Traian 20, București',120000,60,
      array['https://example.com/photo.jpg'],'published')`,
      [propertyA, agentA, propertyB, agentB],
    );

    await database.exec("set role anon");
    const submit = (slug: string, email: string, viewing: boolean) =>
      database.query<{ status: string }>(
        `select submit_property_inquiry_with_viewing_reminder($1,'Nume Client',$2,'0712345678','Doresc să primesc detalii',
        case when $3 then timezone('Europe/Bucharest',now())::date + 1 end) status`,
        [slug, email, viewing],
      );
    assert.equal(
      (await submit("crm-agent-home", "crm-viewer@example.com", true)).rows[0]
        .status,
      "received",
    );
    assert.equal(
      (await submit("crm-agent-home", "crm-contact@example.com", false)).rows[0]
        .status,
      "received",
    );
    assert.equal(
      (await submit("crm-owner-home", "crm-owner-contact@example.com", false))
        .rows[0].status,
      "received",
    );
    await assert.rejects(
      database.exec("select update_agent_inquiry(gen_random_uuid(),'lost')"),
      /permission denied/,
    );
    await database.exec("reset role");

    type Lead = {
      id: string;
      email: string;
      crm_stage: string;
      requested: string | null;
    };
    const leads = () =>
      database.query<Lead>(
        "select id,email,crm_stage,viewing_requested_on::text requested from inquiries order by email",
      );
    const original = (await leads()).rows;
    const viewer = original.find(
      (lead) => lead.email === "crm-viewer@example.com",
    )!;
    const contact = original.find(
      (lead) => lead.email === "crm-contact@example.com",
    )!;
    const ownerLead = original.find(
      (lead) => lead.email === "crm-owner-contact@example.com",
    )!;
    assert.match(viewer.requested!, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(contact.requested, null);
    assert.ok(original.every((lead) => lead.crm_stage === "new"));

    await database.query(
      "update inquiries set viewing_requested_on=null where id=$1",
      [viewer.id],
    );
    for (let i = 0; i < 2; i += 1)
      assert.equal(
        (await database.exec(upgrade)).at(-1)?.rows[0].status,
        "MBP_AGENT_INQUIRIES_CRM_READY",
      );
    assert.equal(
      (await leads()).rows.find((lead) => lead.id === viewer.id)?.requested,
      viewer.requested,
    );

    const asActor = (actor: string) =>
      database.exec(
        `reset role; set role authenticated; set app.user_id='${actor}';`,
      );
    const move = (id: string, next: string) =>
      database.query<{
        result: { crm_stage: string; viewing_scheduled_time: string };
      }>("select update_agent_inquiry($1,$2) result", [id, next]);
    const schedule = (id: string, day: string | null, time: string | null) =>
      database.query<{
        result: {
          crm_stage: string;
          viewing_scheduled_on: string;
          viewing_scheduled_time: string;
        };
      }>("select update_agent_inquiry($1,null,$2,$3) result", [id, day, time]);
    await asActor(agentB);
    await assert.rejects(move(ownerLead.id, "followup"), /AGENT_REQUIRED/);
    await asActor(agentA);
    await assert.rejects(move(ownerLead.id, "lost"), /INQUIRY_NOT_FOUND/);
    await assert.rejects(move(viewer.id, "scheduled"), /APPOINTMENT_REQUIRED/);
    await assert.rejects(
      schedule(viewer.id, viewer.requested, null),
      /INVALID_INQUIRY_CHANGE/,
    );
    assert.deepEqual(
      (await schedule(viewer.id, viewer.requested, "16:15")).rows[0].result,
      {
        id: viewer.id,
        crm_stage: "scheduled",
        viewing_scheduled_on: viewer.requested,
        viewing_scheduled_time: "16:15:00",
      },
    );
    const moved = (await move(viewer.id, "followup")).rows[0].result;
    assert.equal(moved.crm_stage, "followup");
    assert.equal(moved.viewing_scheduled_time, "16:15:00");
    assert.equal(
      (await move(contact.id, "closed")).rows[0].result.crm_stage,
      "closed",
    );
    await assert.rejects(
      database.exec("update inquiries set crm_stage='lost'"),
      /permission denied/,
    );
  } finally {
    await database.close();
  }
});

test("test clients are created only once on first publication and lost CRM removal preserves the message", async () => {
  const database = await createTestDatabase();
  try {
    const sql = (path: string) =>
      readFile(new URL(`../supabase/${path}`, import.meta.url), "utf8");
    const current = await sql("sql-editor-setup.sql");
    const migration = await sql(
      "migrations/202611290002_test_client_and_crm_removal.sql",
    );
    await database.exec(current.replace(migration.trim(), ""));
    const addUser = (id: string, email: string) =>
      database.query("insert into auth.users(id,email) values($1,$2)", [
        id,
        email,
      ]);
    await addUser(agentB, "existing@example.com");
    const installer = await sql("sql-editor-test-client-and-crm-removal.sql");
    assert.equal(
      (await database.exec(installer)).at(-1)?.rows[0].status,
      "MBP_TEST_CLIENT_AND_CRM_REMOVAL_READY",
    );
    const owner = "33333333-3333-4333-8333-333333333333";
    await addUser(agentA, "new-agent@example.com");
    await addUser(owner, "new-owner@example.com");
    await database.query(
      `update profiles set name='Contact public',phone='+40 700 000 000',
      profile_role=case when id=$1 then 'owner' else 'agent' end`,
      [owner],
    );
    const insertListing = (actor: string, slug: string, status = "draft") =>
      database.query<{ id: string }>(
        `insert into properties(owner_id,slug,title,description,location,price,currency,area,area_unit,images,amenities,status)
       values($1,$2,$2,'O descriere suficient de lungă pentru publicare.','Strada Traian 15, București',120000,'EUR',60,'sqm',
       array['https://example.com/photo.jpg'],array['Balcon','Lift'],$3) returning id`,
        [actor, slug, status],
      );
    await insertListing(agentB, "existing-account-first-listing", "published");
    const first = (await insertListing(agentA, "prima-proprietate")).rows[0].id;
    assert.equal(
      (await database.query("select id from inquiries")).rows.length,
      0,
    );
    await database.query(
      "update properties set status='published' where id=$1",
      [first],
    );
    await insertListing(agentA, "a-doua-proprietate", "published");
    const ownerProperty = (
      await insertListing(owner, "prima-proprietate-proprietar", "published")
    ).rows[0].id;
    type DemoRow = {
      id: string;
      owner_id: string;
      property_id: string;
      name: string;
      email: string;
      phone: string;
      message: string;
      read_at: string | null;
      crm_stage: string;
      crm_removed_at: string | null;
      tomorrow: boolean;
    };
    const examples = () =>
      database.query<DemoRow>(`select *,viewing_requested_on=timezone('Europe/Bucharest',now())::date+1 tomorrow
      from inquiries where is_demo order by owner_id`);
    const snapshot = (await examples()).rows;
    assert.equal(snapshot.length, 2);
    const agentExample = snapshot.find((row) => row.owner_id === agentA)!;
    const ownerExample = snapshot.find((row) => row.owner_id === owner)!;
    assert.equal(agentExample.property_id, first);
    assert.equal(ownerExample.property_id, ownerProperty);
    for (const row of snapshot) {
      assert.equal(row.name, "Client Test");
      assert.equal(row.email, "client@test.ro");
      assert.equal(row.phone, "0740 100 100");
      assert.equal(row.read_at, null);
      assert.equal(row.crm_stage, "new");
      assert.equal(row.tomorrow, true);
      assert.match(row.message, /Strada Traian 15.*București/);
      assert.match(row.message, /120000 EUR/);
      assert.match(row.message, /Balcon, Lift/);
    }
    assert.equal(
      (await database.query("select inquiry_id from lead_email_jobs")).rows
        .length,
      0,
    );
    assert.equal(
      (await database.query("select inquiry_id from inquiry_email_sequences"))
        .rows.length,
      0,
    );
    assert.equal(
      (await database.exec(installer)).at(-1)?.rows[0].status,
      "MBP_TEST_CLIENT_AND_CRM_REMOVAL_READY",
    );
    const asActor = (id: string) =>
      database.exec(
        `reset role; set role authenticated; set app.user_id='${id}';`,
      );
    const archive = async (id: string) =>
      (
        await database.query<{ removed: boolean }>(
          "select remove_lost_crm_inquiry($1) removed",
          [id],
        )
      ).rows[0].removed;
    const moveTo = (id: string, stage: string) =>
      database.query("select update_agent_inquiry($1,$2)", [id, stage]);
    await asActor(owner);
    await assert.rejects(archive(ownerExample.id), /AGENT_REQUIRED/);
    await asActor(agentA);
    assert.equal(await archive(agentExample.id), false);
    assert.equal(await archive(ownerExample.id), false);
    await moveTo(agentExample.id, "lost");
    await moveTo(agentExample.id, "followup");
    assert.equal(await archive(agentExample.id), false);
    await moveTo(agentExample.id, "lost");
    assert.equal(await archive(agentExample.id), true);
    await assert.rejects(moveTo(agentExample.id, "followup"), {
      code: "23514",
    });
    const archived = (await examples()).rows[0];
    assert.ok(archived.crm_removed_at);
    assert.equal(archived.message, agentExample.message);
    await database.query("delete from inquiries where id=$1", [
      agentExample.id,
    ]);
    await database.exec("reset role");
    await database.query("update properties set status='draft' where id=$1", [
      first,
    ]);
    await database.query(
      "update properties set status='published' where id=$1",
      [first],
    );
    assert.equal((await examples()).rows.length, 1);
  } finally {
    await database.close();
  }
});

test("the automatic follow-up installer schedules both form types and reuses the site's email worker", async () => {
  const database = await createTestDatabase();
  try {
    const readSql = (path: string) =>
      readFile(new URL(`../supabase/${path}`, import.meta.url), "utf8");
    const setup = await readSql("sql-editor-setup.sql");
    const upgrade = await readSql(
      "migrations/202612010001_automatic_inquiry_followup.sql",
    );
    await database.exec(setup.replace(upgrade.trim(), ""));
    const installer = await readSql(
      "sql-editor-automatic-inquiry-followup.sql",
    );
    const ready = {
      status: "MBP_AUTOMATIC_INQUIRY_FOLLOWUP_READY",
      worker_programat: false,
    };
    assert.deepEqual((await database.exec(installer)).at(-1)?.rows[0], ready);

    await database.exec(`
      create schema cron;
      create schema vault;
      create schema net;
      create table vault.secrets(name text primary key);
      insert into vault.secrets values ('mbp_higgsfield_site'),('mbp_higgsfield_worker');
      create table cron.job(jobid bigint generated always as identity, jobname text unique, schedule text, command text, active boolean default false);
      create function cron.schedule(text,text,text) returns bigint language sql as $$
        insert into cron.job(jobname,schedule,command) values($1,$2,$3)
        on conflict(jobname) do update set schedule=excluded.schedule,command=excluded.command
        returning jobid;
      $$;
      create function cron.alter_job(bigint, active boolean) returns void language sql as $$
        update cron.job set active=$2 where jobid=$1;
      $$;
      create function net.http_post(text,jsonb,jsonb,jsonb,integer) returns bigint language sql as $$ select 1::bigint $$;
    `);
    for (let i = 0; i < 2; i += 1)
      assert.deepEqual((await database.exec(installer)).at(-1)?.rows[0], {
        ...ready,
        worker_programat: true,
      });
    const cron = (
      await database.query<{
        schedule: string;
        active: boolean;
        command: string;
      }>("select schedule,active,command from cron.job")
    ).rows;
    assert.equal(cron.length, 1);
    assert.equal(cron[0].schedule, "* * * * *");
    assert.equal(cron[0].active, true);
    assert.match(cron[0].command, /\/api\/notifications\/worker/);

    await database.query(
      "insert into auth.users(id,email) values($1,'followup-owner@example.com')",
      [agentA],
    );
    await database.query(
      "update profiles set name='Contact Public',phone='+40 700 000 000' where id=$1",
      [agentA],
    );
    await database.query(
      `insert into properties(owner_id,slug,title,description,location,price,area,images,status)
      values($1,'automatic-followup-home','Proprietatea de test','O descriere suficient de lungă pentru publicare.',
      'Strada Traian 15, București',120000,60,array['https://example.com/cover.jpg'],'published')`,
      [agentA],
    );
    await database.exec("set role anon");
    const submit = async (email: string, viewing: boolean) =>
      (
        await database.query<{ result: string }>(
          `select submit_property_inquiry_with_automatic_followup(
        'automatic-followup-home','Nume Client',$1,'0712345678','Aș dori câteva detalii',
        case when $2 then timezone('Europe/Bucharest',now())::date + 1 end) result`,
          [email, viewing],
        )
      ).rows[0].result;
    assert.equal(await submit("contact@example.com", false), "received");
    assert.equal(await submit("viewer@example.com", true), "received");
    await database.exec("reset role; set role service_role");
    type Job = {
      inquiry_id: string;
      lease_token: string;
      sequence_step: string;
      preferred_date: unknown;
      recipient: string;
      consented_at: unknown;
    };
    const claim = async () =>
      (await database.query<Job>("select * from claim_inquiry_emails(5)")).rows;
    const finish = async (job: Job) =>
      (
        await database.query<{ ok: boolean }>(
          "select finish_inquiry_email($1,$2,'test-resend-id',null,true) ok",
          [job.inquiry_id, job.lease_token],
        )
      ).rows[0].ok;
    const confirms = await claim();
    assert.equal(confirms.length, 2);
    for (const job of confirms) {
      assert.equal(job.sequence_step, "confirmation");
      assert.equal(job.consented_at, null);
      assert.equal(await finish(job), true);
    }
    assert.equal((await claim()).length, 0);
    const scheduled = (
      await database.query<{ delay: number }>(
        "select extract(epoch from available_at-confirmed_at)::int delay from inquiry_email_sequences where sequence_step='followup' and status='pending'",
      )
    ).rows;
    assert.deepEqual(scheduled, [{ delay: 57600 }, { delay: 57600 }]);
    await database.exec(
      "update inquiry_email_sequences set available_at=now()-interval '1 minute'",
    );
    const due = await claim();
    assert.equal(due.length, 2);
    assert.ok(due.every((job) => job.sequence_step === "followup"));
    assert.equal(
      due.find((job) => job.recipient === "contact@example.com")
        ?.preferred_date,
      null,
    );
    assert.ok(
      due.find((job) => job.recipient === "viewer@example.com")?.preferred_date,
    );
    for (const job of due) assert.equal(await finish(job), true);
    assert.equal((await claim()).length, 0);
  } finally {
    await database.close();
  }
});

test("managed properties keep the selected owner and require an auditable administrator", async () => {
  const actor = "33333333-3333-4333-8333-333333333333";
  const target = "44444444-4444-4444-8444-444444444444";
  await db.exec("reset role");
  await db.exec(
    await readFile(
      new URL(
        "../supabase/sql-editor-admin-property-workspace.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.query(
    "insert into auth.users(id,email) values($1,'manager@example.com'),($2,'owner@example.com')",
    [actor, target],
  );
  await db.query(
    "update profiles set name='Proprietar Test',phone='0759773692',profile_role='owner' where id=$1",
    [target],
  );
  await db.exec("select grant_platform_admin('manager@example.com')");
  const property = {
    ...createProperty(agentA),
    slug: "managed-home",
    title: "Locuința administrată",
    description: "O locuință pregătită pentru a fi publicată de administrator.",
    location: "Strada Exemplu 1, București",
    city: "București",
    price: 250000,
    area: 80,
    bedrooms: 2,
    bathrooms: 1,
    images: ["https://example.com/property.jpg"],
    status: "published",
  };
  const save = (
    user = actor,
    owner = target,
    fields = property,
    timestamp: string | null = null,
  ) =>
    db.query<{
      listing: {
        owner_id: string;
        updated_at: string;
        status: string;
        title: string;
        slug: string;
      };
    }>(
      "select to_jsonb(admin_save_managed_property($1,$2,$3::jsonb,$4)) as listing",
      [user, owner, JSON.stringify(fields), timestamp],
    );
  const photo = `${target}/${property.id}/aabbcc.webp`;
  await asAgent(agentA);
  await assert.rejects(save(), /permission denied/);
  await assert.rejects(
    db.query(
      "insert into storage.objects(bucket_id,name) values('property-images',$1)",
      [photo],
    ),
    /row-level security/,
  );
  await asAgent(actor);
  await db.query(
    "insert into storage.objects(bucket_id,name) values('property-images',$1)",
    [photo],
  );
  await db.exec("reset role; set role service_role");
  await assert.rejects(save(agentA), /Administrator access required/);
  const { listing: created } = (await save()).rows[0];
  assert.equal(created.owner_id, target);
  assert.equal(created.status, "draft");
  await assert.rejects(save(), /Property changed/);
  await assert.rejects(
    save(actor, agentB, property, created.updated_at),
    /Property changed/,
  );
  const changes = {
    ...property,
    slug: "attempted-new-slug",
    title: "Titlu actualizat",
  };
  const { listing: edited } = (
    await save(actor, target, changes, created.updated_at)
  ).rows[0];
  assert.equal(edited.title, changes.title);
  assert.equal(edited.slug, property.slug);
  assert.equal(edited.status, "draft");
  await assert.rejects(
    save(actor, target, changes, created.updated_at),
    /Property changed/,
  );

  await asAgent(actor);
  await assert.rejects(
    db.query(
      "insert into storage.objects(bucket_id,name) values('property-images',$1)",
      [`${agentB}/${property.id}/aabbcc.webp`],
    ),
    /row-level security/,
  );
  await db.exec("reset role;");
  await db.query(
    `insert into public.property_story_usage (owner_id, usage_day, attempts, last_started_at)
     values ($1, (now() at time zone 'UTC')::date, 19, now() - interval '2 minutes')
     on conflict (owner_id) do update set usage_day = excluded.usage_day,
       attempts = excluded.attempts, last_started_at = excluded.last_started_at`,
    [actor],
  );
  await asAgent(actor);
  const reserveManaged = () =>
    db.query<{ status: string }>(
      "select reserve_managed_property_story($1,$2) as status",
      [property.id, target],
    );
  assert.equal((await reserveManaged()).rows[0].status, "reserved");
  await db.exec("reset role;");
  await db.query(
    "update public.property_story_usage set last_started_at = now() - interval '2 minutes' where owner_id = $1",
    [actor],
  );
  await asAgent(actor);
  assert.equal((await reserveManaged()).rows[0].status, "daily_limit");
  await asAgent(target);
  assert.equal(
    (await db.query("select id from properties where id=$1", [property.id]))
      .rows.length,
    1,
  );
  assert.equal(
    (
      await db.query<{ status: string }>(
        "select reserve_property_story($1) as status",
        [property.id],
      )
    ).rows[0].status,
    "reserved",
  );
  await db.exec("reset role; set role service_role");
  await db.query(
    "select admin_publish_property($1,$2,'Managed photos',null,null,false)",
    [property.id, actor],
  );
  assert.equal(
    (
      await db.query<{ status: string }>(
        "select status from properties where id=$1",
        [property.id],
      )
    ).rows[0].status,
    "published",
  );
  assert.deepEqual(
    (
      await db.query(
        "select actor_id,details->>'owner_id' as owner_id,action from platform_admin_audit where property_id=$1 and action in ('create_managed_property','edit_managed_property') order by id",
        [property.id],
      )
    ).rows,
    [
      { actor_id: actor, owner_id: target, action: "create_managed_property" },
      { actor_id: actor, owner_id: target, action: "edit_managed_property" },
    ],
  );
  const { tomorrow } = (
    await db.query<{ tomorrow: string }>(
      "select (timezone('Europe/Bucharest',now())::date + 1)::text as tomorrow",
    )
  ).rows[0];
  await asAnon();
  for (const [email, date] of [
    ["form-contact@example.com", null],
    ["form-vizionare@example.com", tomorrow],
  ]) {
    const form = validateInquiry({
      slug: property.slug,
      name: "Cumpărător Test",
      email,
      phone: "0740100100",
      message: "Doresc detalii despre proprietate.",
      ...(date ? { preferredDate: date } : {}),
    });
    assert.ok(form.ok);
    const submission = await db.query<{ status: string }>(
      "select submit_property_inquiry_with_automatic_followup($1,$2,$3,$4,$5,$6::date) as status",
      [
        form.value.slug,
        form.value.name,
        form.value.email,
        form.value.phone,
        form.value.message,
        form.value.preferredDate,
      ],
    );
    assert.equal(submission.rows[0].status, "received");
  }
  await asAgent(actor);
  assert.equal(
    (
      await db.query("select id from inquiries where property_id=$1", [
        property.id,
      ])
    ).rows.length,
    0,
  );
  await asAgent(target);
  assert.deepEqual(
    (
      await db.query(
        "select email,crm_stage,viewing_requested_on::text from inquiries where property_id=$1 and not is_demo order by email",
        [property.id],
      )
    ).rows,
    [
      {
        email: "form-contact@example.com",
        crm_stage: "new",
        viewing_requested_on: null,
      },
      {
        email: "form-vizionare@example.com",
        crm_stage: "new",
        viewing_requested_on: tomorrow,
      },
    ],
  );
  await db.exec("reset role; set role service_role");
  assert.deepEqual(
    (
      await db.query(
        "select j.recipient,j.details->>'email' as buyer from lead_email_jobs j join inquiries i on i.id=j.inquiry_id where i.property_id=$1 order by buyer",
        [property.id],
      )
    ).rows,
    [
      { recipient: "owner@example.com", buyer: "form-contact@example.com" },
      { recipient: "owner@example.com", buyer: "form-vizionare@example.com" },
    ],
  );
  const { message } = (
    await db.query<{ message: string }>(
      "select j.details->>'message' as message from lead_email_jobs j join inquiries i on i.id=j.inquiry_id where i.property_id=$1 and i.email='form-vizionare@example.com'",
      [property.id],
    )
  ).rows[0];
  assert.ok(message.includes(`(${tomorrow})`));
  await db.query("select admin_delete_property($1,$2)", [property.id, actor]);
  assert.equal(
    (await db.query("select id from properties where id=$1", [property.id]))
      .rows.length,
    0,
  );
  await asAgent(actor);
  await assert.rejects(
    db.query(
      "insert into storage.objects(bucket_id,name) values('property-images',$1)",
      [photo],
    ),
    /row-level security/,
  );
  await db.exec("reset role");
});

test("an administrator can edit only the selected account's profile and inbox while preserving the original login", async () => {
  const actor = "55555555-5555-4555-8555-555555555555";
  const target = "66666666-6666-4666-8666-666666666666";
  const other = "77777777-7777-4777-8777-777777777777";
  const lead = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  await db.exec("reset role");
  await db.exec(
    await readFile(
      new URL(
        "../supabase/sql-editor-admin-account-workspace.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.query(
    "insert into auth.users(id,email) values($1,'workspace-admin@example.com'),($2,'workspace-agent@example.com'),($3,'workspace-owner@example.com')",
    [actor, target, other],
  );
  await db.exec("select grant_platform_admin('workspace-admin@example.com')");
  await db.query("update profiles set profile_role='agent' where id=$1", [
    target,
  ]);
  await db.query("update profiles set profile_role='owner' where id=$1", [
    other,
  ]);
  await db.query(
    "insert into inquiries(id,owner_id,name,email,message,is_demo) values($1,$2,'Client Test','lead@example.com','Mesaj pentru agentul selectat.',true)",
    [lead, target],
  );
  const fields = {
    name: "Profil Agent",
    email: "contact-nou@example.com",
    phone: "0759773692",
  };
  const save = (administrator = actor) =>
    db.query(
      "select (admin_save_managed_profile($1,$2,$3::jsonb,$4::jsonb)).email",
      [
        administrator,
        target,
        JSON.stringify(fields),
        JSON.stringify({ email: "workspace-agent@example.com" }),
      ],
    );
  const change = (account: string, action: string, stage?: string) =>
    db.query(
      "select to_jsonb(admin_change_managed_inquiry($1,$2,$3,$4,$5)) as result",
      [actor, account, lead, action, stage ?? null],
    );
  const portrait = `${target}/88888888-8888-4888-8888-888888888888.webp`;
  await asAgent(other);
  await assert.rejects(save(), /permission denied/);
  await assert.rejects(change(target, "read"), /permission denied/);
  await assert.rejects(
    db.query(
      "insert into storage.objects(bucket_id,name) values('agent-avatars',$1)",
      [portrait],
    ),
    /row-level security/,
  );
  await asAgent(actor);
  await db.query(
    "insert into storage.objects(bucket_id,name) values('agent-avatars',$1)",
    [portrait],
  );
  await db.exec("reset role; set role service_role");
  await assert.rejects(save(other), /Administrator access required/);
  await save();
  await assert.rejects(save(), /Profile changed/);
  await assert.rejects(change(other, "read"), /Inquiry not available/);
  await change(target, "read");
  await change(target, "move", "lost");
  await change(target, "remove_crm");
  const record = (
    await db.query<{
      read_at: string;
      crm_stage: string;
      crm_removed_at: string;
    }>("select read_at,crm_stage,crm_removed_at from inquiries where id=$1", [
      lead,
    ])
  ).rows[0];
  assert.ok(record.read_at);
  assert.equal(record.crm_stage, "lost");
  assert.ok(record.crm_removed_at);
  await change(target, "delete");
  assert.equal(
    (await db.query("select id from inquiries where id=$1", [lead])).rows
      .length,
    0,
  );
  await db.exec("reset role");
  assert.deepEqual(
    (await db.query("select email from auth.users where id=$1", [target])).rows,
    [{ email: "workspace-agent@example.com" }],
  );
  assert.deepEqual(
    (await db.query("select email from profiles where id=$1", [target])).rows,
    [{ email: fields.email }],
  );
  assert.equal(
    (
      await db.query(
        "select action from account_lifecycle_audit where actor_id=$1",
        [actor],
      )
    ).rows.length,
    5,
  );
});

test("the account owner and administrator can publish after signup while email confirmation is pending", async () => {
  const pending = "83838383-8383-4383-8383-838383838383";
  const draft = "94949494-9494-4494-8494-949494949494";
  const managedDraft = "96969696-9696-4696-8696-969696969696";
  const administrator = "85858585-8585-4585-8585-858585858585";
  const pendingEmail = "workspace-registration@example.com";
  await db.exec("reset role");
  await db.exec(
    "alter table auth.users add column is_anonymous boolean not null default false, add column email_change text not null default '';",
  );
  await db.exec(
    await readFile(
      new URL(
        "../supabase/sql-editor-immediate-signup-workspace.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.query(
    `insert into auth.users(id,is_anonymous,raw_user_meta_data)
     values($1,true,'{"name":"Client nou"}')`,
    [pending],
  );
  await db.query("update auth.users set email_change=$2 where id=$1", [
    pending,
    pendingEmail,
  ]);
  assert.deepEqual(
    (await db.query("select name,email from profiles where id=$1", [pending]))
      .rows,
    [{ name: "Client nou", email: pendingEmail }],
  );
  await db.query("update profiles set phone='0740100100' where id=$1", [
    pending,
  ]);
  await db.query(
    "insert into auth.users(id,email) values($1,'signup-publication-admin@example.com')",
    [administrator],
  );
  await db.query(
    "select grant_platform_admin('signup-publication-admin@example.com')",
  );
  await asAgent(pending);
  for (const id of [draft, managedDraft]) {
    await db.query(
      `insert into properties(id,owner_id,slug,title,description,location,area,price,images)
       values($1,$2,$3,'Locuință exemplu','O descriere completă pentru o prezentare de proprietate.',
       'Strada Exemplu 10, București',72,85000,array['https://example.com/photo.webp'])`,
      [id, pending, `immediate-signup-${id}`],
    );
  }
  const publishManaged = () =>
    db.query<{ result: { published: boolean } }>(
      "select admin_publish_property($1,$2,'Managed photos',null,null,false) as result",
      [managedDraft, administrator],
    );
  const publishOwn = () =>
    db.query<{ result: { published: boolean } }>(
      "select publish_property_photos($1,$2,null,null) as result",
      [draft, pending],
    );
  await db.exec("reset role; set role service_role");
  await assert.rejects(publishManaged(), { code: "P0403" });
  await db.exec("reset role");
  const upgrade = await readFile(
    new URL(
      "../supabase/sql-editor-publish-during-registration.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal(
      (await db.exec(upgrade)).at(-1)?.rows[0].status,
      "MBP_PUBLISH_DURING_REGISTRATION_READY",
    );
  }
  await db.query("update auth.users set email_change='' where id=$1", [
    pending,
  ]);
  await db.exec("set role service_role");
  await assert.rejects(publishOwn(), { code: "P0412" });
  await db.exec("reset role");
  await db.query("update auth.users set email_change=$2 where id=$1", [
    pending,
    pendingEmail,
  ]);
  await db.exec("set role service_role");
  assert.equal((await publishOwn()).rows[0].result.published, true);
  assert.equal((await publishManaged()).rows[0].result.published, true);
  await db.exec("reset role");
  assert.deepEqual(
    (
      await db.query(
        "select is_anonymous,email_change from auth.users where id=$1",
        [pending],
      )
    ).rows,
    [{ is_anonymous: true, email_change: pendingEmail }],
  );
  await db.query(
    "update auth.users set is_anonymous=false,email=$2,email_change='' where id=$1",
    [pending, pendingEmail],
  );
  await asAgent(pending);
  assert.deepEqual(
    (
      await db.query(
        "select id,owner_id,status from properties where id in ($1,$2) order by id",
        [draft, managedDraft],
      )
    ).rows,
    [
      { id: draft, owner_id: pending, status: "published" },
      { id: managedDraft, owner_id: pending, status: "published" },
    ],
  );
  await db.exec("reset role");
});

test("social publication outbox captures first publication once and never replays uncertain delivery", async () => {
  const database = await createTestDatabase();
  try {
    const migration = await readFile(
      new URL(
        "../supabase/migrations/202612190001_social_publication_outbox.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const setup = await readFile(
      new URL("../supabase/sql-editor-setup.sql", import.meta.url),
      "utf8",
    );
    await database.exec(setup.replace(migration.trim(), ""));
    await database.query(
      "insert into auth.users(id,email) values($1,'social-owner@example.com')",
      [agentA],
    );
    await database.query(
      "update profiles set name='Agent Social',phone='+40 700 000 000' where id=$1",
      [agentA],
    );
    const listing = async (id: string, slug: string, status = "draft") =>
      database.query(
        `insert into properties(id,owner_id,slug,title,description,location,price,area,images,status)
       values($1,$2,$3,'Proprietate socială','O descriere suficient de lungă pentru această proprietate.',
       'Strada Traian 15, București',100000,80,array['https://photos.example/cover.webp'],$4)`,
        [id, agentA, slug, status],
      );
    const legacy = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    await listing(legacy, "old-published-social-listing", "published");
    await database.exec(migration);
    await database.exec(migration);
    const jobs = async () =>
      (
        await database.query<{
          id: string;
          property_id: string;
          status: string;
          lease_token: string;
        }>(
          "select id,property_id,status,lease_token from social_publication_jobs order by created_at,id",
        )
      ).rows;
    assert.equal((await jobs()).length, 0, "No historical backfill");
    await listing(propertyA, "new-social-listing");
    assert.equal(
      (await jobs()).length,
      0,
      "A draft is not a social publication",
    );
    await database.query(
      "update properties set status='published' where id=$1",
      [propertyA],
    );
    assert.equal((await jobs()).length, 1);
    await database.query(
      "update properties set price=120000,description='O descriere modificată care rămâne suficient de lungă.' where id=$1",
      [propertyA],
    );
    await database.query("update properties set status='draft' where id=$1", [
      propertyA,
    ]);
    await database.query(
      "update properties set status='published' where id=$1",
      [propertyA],
    );
    assert.equal(
      (await jobs()).length,
      1,
      "Edits and republication do not duplicate the event",
    );
    await listing(propertyB, "inserted-published-social-listing", "published");
    await database.exec("begin");
    await listing(
      "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      "rolled-back-social-listing",
      "published",
    );
    await database.exec("rollback");
    assert.equal(
      (await jobs()).length,
      2,
      "Publication and outbox roll back together",
    );
    await database.exec("set role anon");
    await assert.rejects(
      database.query("select * from social_publication_jobs"),
      /permission denied/i,
    );
    await assert.rejects(
      database.query("select * from claim_social_publications(2)"),
      /permission denied/i,
    );
    await database.exec("reset role; set role authenticated");
    await assert.rejects(
      database.query("select * from claim_social_publications(2)"),
      /permission denied/i,
    );
    await database.exec("reset role; set role service_role");
    const claim = async () =>
      (
        await database.query<{
          id: string;
          property_id: string;
          lease_token: string;
        }>(
          "select id,property_id,lease_token from claim_social_publications(1000)",
        )
      ).rows;
    const batch = await claim();
    assert.equal(batch.length, 2);
    assert.equal(
      (await claim()).length,
      0,
      "Concurrent claims cannot receive reserved jobs",
    );
    const payload = (job: (typeof batch)[number]) => ({
      event_id: job.id,
      event_type: "property.published",
      is_test: false,
      property_id: job.property_id,
      property_url: "https://urmatoarea-proprietate.ro/new-social-listing",
      post_text: 'Casă cu "grădină".\nContact public.',
      post_text_json: JSON.stringify('Casă cu "grădină".\nContact public.'),
      image_count: 1,
      images: [
        { url: "https://photos.example/cover.webp", position: 1, caption: "" },
      ],
    });
    const start = async (
      job: (typeof batch)[number],
      lease = job.lease_token,
    ) =>
      (
        await database.query<{ result: unknown }>(
          "select begin_social_publication_delivery($1,$2,$3::jsonb) as result",
          [job.id, lease, JSON.stringify(payload(job))],
        )
      ).rows[0].result;
    const first = batch[0],
      second = batch[1];
    assert.equal(
      await start(first, "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"),
      null,
    );
    assert.deepEqual(await start(first), payload(first));
    assert.equal(
      await start(first),
      null,
      "The same reservation cannot send twice",
    );
    await database.query(
      "select finish_social_publication_delivery($1,$2,'accepted',null)",
      [first.id, first.lease_token],
    );
    assert.equal((await claim()).length, 0);
    await database.exec("reset role");
    await database.query(
      "update social_publication_jobs set lease_expires_at=now()-interval '1 minute' where id=$1",
      [second.id],
    );
    await database.exec("set role service_role");
    const reclaimed = (await claim())[0];
    assert.equal(reclaimed.id, second.id);
    assert.notEqual(reclaimed.lease_token, second.lease_token);
    assert.equal(
      await start(second),
      null,
      "An expired preparing worker cannot send later",
    );
    await start(reclaimed);
    await database.exec("reset role");
    await database.query(
      "update social_publication_jobs set lease_expires_at=now()-interval '1 minute' where id=$1",
      [second.id],
    );
    await database.exec("set role service_role");
    assert.equal(
      (await claim()).length,
      0,
      "A send with unknown outcome is never automatically retried",
    );
    assert.equal(
      (await jobs()).find((j) => j.id === second.id)?.status,
      "uncertain",
    );
    await database.query(
      "select finish_social_publication_delivery($1,$2,'accepted',null)",
      [second.id, reclaimed.lease_token],
    );
    assert.equal(
      (await jobs()).find((j) => j.id === second.id)?.status,
      "accepted",
      "A late acknowledgement can resolve uncertainty",
    );
  } finally {
    await database.close();
  }
});
