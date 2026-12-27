import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("publication emails follow real publication transitions, private recipients, White Label access and fenced retries", async () => {
  const db = new PGlite();
  const owner = "11111111-1111-4111-8111-111111111111";
  const manager = "22222222-2222-4222-8222-222222222222";
  const agent = "33333333-3333-4333-8333-333333333333";
  const pending = "44444444-4444-4444-8444-444444444444";
  const guest = "55555555-5555-4555-8555-555555555555";
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "202612270001_publication_confirmation_emails.sql";
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,email_change text,is_anonymous boolean default false,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      grant usage on schema auth,public,storage to anon,authenticated,service_role;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant select,insert,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;`);
    for (const name of (await readdir(directory))
      .filter((name) => name.endsWith(".sql") && name !== migration)
      .sort())
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    for (const [id, email, name] of [
      [owner, "private-owner@example.com", "Proprietar Test"],
      [manager, "private-manager@example.com", "Manager Test"],
      [agent, "private-agent@example.com", "Agent Test"],
      [pending, null, "Înregistrare Nouă"],
      [guest, null, "Vizitator"],
    ]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        id,
        email,
      ]);
      await db.query(
        "update profiles set name=$2,phone='+40700123456',email='public-contact@example.com',profile_role='agent' where id=$1",
        [id, name],
      );
    }
    const listing = async (account: string, slug: string, status = "draft") => {
      const id = crypto.randomUUID();
      await db.query(
        "insert into properties(id,owner_id,slug,title,description,location,price,area,bedrooms,bathrooms,amenities,images,status) values($1,$2,$3,'Apartament cu balcon','Un apartament luminos, potrivit pentru întreaga familie.','Strada Test 10, București',250000,65,2,1,array['Balcon','Lift'],array['https://example.com/photo.webp'],$4)",
        [id, account, slug, status],
      );
      return id;
    };
    const old = await listing(owner, "old-published", "published");
    const installer = await readFile(
      new URL("../supabase/sql-editor-publication-emails.sql", import.meta.url),
      "utf8",
    );
    await db.exec(installer);
    await db.exec(installer);
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from publication_email_jobs",
        )
      ).rows[0].count,
      0,
    );
    await db.query("update properties set title=title||' nou' where id=$1", [
      old,
    ]);
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from publication_email_jobs",
        )
      ).rows[0].count,
      0,
    );
    await db.query(
      "insert into white_label_agencies(owner_id,name) values($1,'Agenția Test')",
      [manager],
    );
    const agency = (
      await db.query<any>(
        "select id from white_label_agencies where owner_id=$1",
        [manager],
      )
    ).rows[0].id;
    await db.query(
      "insert into white_label_members(account_id,agency_id) values($1,$2)",
      [agent, agency],
    );
    await db.exec("select activate_property_billing()");
    const ownListing = await listing(owner, "owner-confirmation");
    const managerListing = await listing(manager, "manager-confirmation");
    const agentListing = await listing(agent, "agent-confirmation");
    for (const [id, account] of [
      [ownListing, owner],
      [managerListing, manager],
      [agentListing, agent],
    ])
      await db.query("select publish_property_photos($1,$2,null,null)", [
        id,
        account,
      ]);
    const jobs = (
      await db.query<any>(
        "select * from publication_email_jobs order by created_at,id",
      )
    ).rows;
    assert.equal(jobs.length, 4);
    assert.equal(
      jobs.filter((j) => j.property_id === managerListing).length,
      1,
    );
    const own = jobs.find((j) => j.property_id === ownListing)!;
    assert.equal(own.recipient, "private-owner@example.com");
    assert.equal(own.details.contact.email, "public-contact@example.com");
    assert.deepEqual(own.details.property.amenities, ["Balcon", "Lift"]);
    const agencyJobs = jobs.filter((j) => j.property_id === agentListing);
    assert.deepEqual(agencyJobs.map((j) => j.recipient).sort(), [
      "private-agent@example.com",
      "private-manager@example.com",
    ]);
    assert.equal(
      agencyJobs.find((j) => j.kind === "agency_notice")!.details.agencyName,
      "Agenția Test",
    );
    await db.query("update properties set title=title||' salvat' where id=$1", [
      agentListing,
    ]);
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from publication_email_jobs",
        )
      ).rows[0].count,
      4,
    );
    assert.equal(agencyJobs[0].details.property.title, "Apartament cu balcon");

    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(
        db.exec("select * from publication_email_jobs"),
        /permission denied/,
      );
      await assert.rejects(
        db.exec("select * from claim_publication_emails(2)"),
        /permission denied/,
      );
      await db.exec("reset role");
    }
    const claimed = [
      ...(await db.query<any>("select * from claim_publication_emails(2)"))
        .rows,
      ...(await db.query<any>("select * from claim_publication_emails(2)"))
        .rows,
    ];
    assert.equal(claimed.length, 4);
    assert.equal(
      (await db.query("select * from claim_publication_emails(2)")).rows.length,
      0,
    );
    const initial = claimed.find((j) => j.id === own.id)!;
    const payload = {
      from: "Sender <sender@example.com>",
      to: [initial.recipient],
      subject: "Publicat",
      html: "<p>Publicat</p>",
      text: "Publicat",
    };
    await assert.rejects(
      db.query("select begin_publication_email($1,$2,$3::jsonb)", [
        initial.id,
        initial.lease_token,
        JSON.stringify({ ...payload, to: ["wrong@example.com"] }),
      ]),
      /Invalid publication email payload/,
    );
    assert.deepEqual(
      (
        await db.query<any>(
          "select begin_publication_email($1,$2,$3::jsonb) payload",
          [initial.id, initial.lease_token, JSON.stringify(payload)],
        )
      ).rows[0].payload,
      payload,
    );
    await db.query(
      "update publication_email_jobs set locked_until=now()-interval '1 second' where id=$1",
      [initial.id],
    );
    const retry = (
      await db.query<any>("select * from claim_publication_emails(2)")
    ).rows[0];
    assert.equal(retry.id, initial.id);
    assert.notEqual(retry.lease_token, initial.lease_token);
    assert.equal(
      (
        await db.query<any>(
          "select begin_publication_email($1,$2,$3::jsonb) payload",
          [initial.id, initial.lease_token, JSON.stringify(payload)],
        )
      ).rows[0].payload,
      null,
    );
    assert.deepEqual(
      (
        await db.query<any>(
          "select begin_publication_email($1,$2,$3::jsonb) payload",
          [
            retry.id,
            retry.lease_token,
            JSON.stringify({ ...payload, subject: "Changed" }),
          ],
        )
      ).rows[0].payload,
      payload,
    );
    assert.equal(
      (
        await db.query<any>(
          "select finish_publication_email($1,$2,'provider-id',null,true) saved",
          [initial.id, initial.lease_token],
        )
      ).rows[0].saved,
      false,
    );
    assert.equal(
      (
        await db.query<any>(
          "select finish_publication_email($1,$2,'provider-id',null,true) saved",
          [retry.id, retry.lease_token],
        )
      ).rows[0].saved,
      true,
    );

    const notice = claimed.find(
      (j) => j.property_id === agentListing && j.kind === "agency_notice",
    )!;
    await db.query("delete from white_label_members where account_id=$1", [
      agent,
    ]);
    assert.equal(
      (
        await db.query<any>(
          "select begin_publication_email($1,$2,$3::jsonb) payload",
          [
            notice.id,
            notice.lease_token,
            JSON.stringify({ ...payload, to: [notice.recipient] }),
          ],
        )
      ).rows[0].payload,
      null,
    );
    assert.equal(
      (
        await db.query<any>(
          "select status from publication_email_jobs where id=$1",
          [notice.id],
        )
      ).rows[0].status,
      "skipped",
    );

    await db.query("update properties set status='draft' where id=$1", [
      agentListing,
    ]);
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from publication_email_jobs where property_id=$1 and status in ('pending','processing')",
          [agentListing],
        )
      ).rows[0].count,
      0,
    );
    await db.query("select publish_property_photos($1,$2,null,null)", [
      agentListing,
      agent,
    ]);
    const republished = (
      await db.query<any>(
        "select * from publication_email_jobs where property_id=$1 and status='pending'",
        [agentListing],
      )
    ).rows;
    assert.equal(republished.length, 1);
    assert.ok(!agencyJobs.some((j) => j.event_id === republished[0].event_id));

    await db.query(
      "update auth.users set is_anonymous=true,email_change='pending-login@example.com' where id=$1",
      [pending],
    );
    const pendingListing = await listing(pending, "pending-registration");
    await db.query("select publish_property_photos($1,$2,null,null)", [
      pendingListing,
      pending,
    ]);
    assert.equal(
      (
        await db.query<any>(
          "select recipient from publication_email_jobs where property_id=$1",
          [pendingListing],
        )
      ).rows[0].recipient,
      "pending-login@example.com",
    );
    await db.query("update auth.users set is_anonymous=true where id=$1", [
      guest,
    ]);
    const guestListing = await listing(guest, "anonymous-draft");
    await assert.rejects(
      db.query("select publish_property_photos($1,$2,null,null)", [
        guestListing,
        guest,
      ]),
      /Submit the registration/,
    );
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from publication_email_jobs where property_id=$1",
          [guestListing],
        )
      ).rows[0].count,
      0,
    );
    await db.query(
      "update auth.users set email_change='changed-login@example.com' where id=$1",
      [pending],
    );
    await db.query("select * from claim_publication_emails(2)");
    assert.equal(
      (
        await db.query<any>(
          "select status from publication_email_jobs where property_id=$1",
          [pendingListing],
        )
      ).rows[0].status,
      "skipped",
    );

    const managerJob = claimed.find((j) => j.property_id === managerListing)!;
    await db.query(
      "update publication_email_jobs set first_attempt_at=now()-interval '21 hours',locked_until=now()-interval '1 second' where id=$1",
      [managerJob.id],
    );
    await db.query("select * from claim_publication_emails(2)");
    assert.equal(
      (
        await db.query<any>(
          "select status,last_error from publication_email_jobs where id=$1",
          [managerJob.id],
        )
      ).rows[0].status,
      "failed",
    );

    await db.query("delete from properties where id=$1", [agentListing]);
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from publication_email_jobs where property_id=$1",
          [agentListing],
        )
      ).rows[0].count,
      0,
    );
  } finally {
    await db.close();
  }
});
