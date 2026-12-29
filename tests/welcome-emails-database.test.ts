import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("welcome emails follow the first confirmation email by five hours, including unconfirmed and anonymous signups, with private fenced delivery", async () => {
  const db = new PGlite();
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "202612280001_welcome_emails.sql";
  const create = async (
    email: string | null,
    anonymous = false,
    sent = false,
  ) => {
    const id = crypto.randomUUID();
    await db.query(
      `insert into auth.users(id,email,is_anonymous,confirmation_sent_at,raw_user_meta_data)
      values($1,$2,$3,case when $4 then now() else null end,'{"name":"Nume inițial"}')`,
      [id, email, anonymous, sent],
    );
    return id;
  };
  const job = async (account: string) =>
    (
      await db.query<any>(
        "select * from welcome_email_jobs where account_id=$1",
        [account],
      )
    ).rows[0];
  const claim = async () =>
    (await db.query<any>("select * from claim_welcome_emails(2)")).rows;
  const due = async (account: string) =>
    db.query(
      "update welcome_email_jobs set initial_email_sent_at=now()-interval '6 hours',available_at=now()-interval '1 hour' where account_id=$1",
      [account],
    );
  const payload = (recipient: string) => ({
    from: "Platform <contact@example.com>",
    to: [recipient],
    subject: "Bine ai venit!",
    html: "<p>Bună!</p>",
    text: "Bună!",
  });
  const begin = async (j: any, body = payload(j.recipient)) =>
    (
      await db.query<any>("select begin_welcome_email($1,$2,$3) result", [
        j.id,
        j.lease_token,
        JSON.stringify(body),
      ])
    ).rows[0].result;
  const finish = async (j: any, provider: string | null, retryable = true) =>
    (
      await db.query<any>(
        "select finish_welcome_email($1,$2,$3,$4,$5) result",
        [
          j.id,
          j.lease_token,
          provider,
          provider ? null : "provider_http_429",
          retryable,
        ],
      )
    ).rows[0].result;
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,email_change text,is_anonymous boolean default false,
        email_confirmed_at timestamptz,confirmation_sent_at timestamptz,email_change_sent_at timestamptz,
        banned_until timestamptz,deleted_at timestamptz,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      grant usage on schema auth,public,storage to anon,authenticated,service_role;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant select,insert,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;`);
    for (const name of (await readdir(directory))
      .filter((n) => n.endsWith(".sql") && n < migration)
      .sort())
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    const historical = await create("historical@example.com", false, true);
    const confirmedOld = await create("old-confirmed@example.com", false, true);
    await db.query(
      "update auth.users set email_confirmed_at=now() where id=$1",
      [confirmedOld],
    );
    const installer = await readFile(
      new URL("../supabase/sql-editor-welcome-emails.sql", import.meta.url),
      "utf8",
    );
    await db.exec(installer);
    for (const name of (await readdir(directory))
      .filter((n) => n.endsWith(".sql") && n > migration)
      .sort())
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    await db.exec(installer);
    assert.equal(
      (
        await db.query<any>(
          "select count(*)::int count from welcome_email_jobs",
        )
      ).rows[0].count,
      0,
    );
    await db.query(
      "update auth.users set confirmation_sent_at=now() where id=$1",
      [historical],
    );
    await db.query(
      "update auth.users set email_change='other@example.com',email_change_sent_at=now() where id=$1",
      [confirmedOld],
    );
    assert.equal(await job(historical), undefined);
    assert.equal(await job(confirmedOld), undefined);

    const pending = await create("private-pending@example.com", false, true);
    const anonymous = await create(null, true);
    assert.equal(await job(anonymous), undefined);
    await db.query(
      "update auth.users set email_change='Private-Anonymous@example.com',email_change_sent_at=now() where id=$1",
      [anonymous],
    );
    const initial = await job(pending),
      anonymousInitial = await job(anonymous);
    assert.equal(anonymousInitial.recipient, "private-anonymous@example.com");
    for (const j of [initial, anonymousInitial])
      assert.equal(
        +new Date(j.available_at) - +new Date(j.initial_email_sent_at),
        5 * 60 * 60 * 1000,
      );
    assert.deepEqual(await claim(), []);
    await db.query(
      "update auth.users set confirmation_sent_at=now()+interval '10 minutes' where id=$1",
      [pending],
    );
    await db.query(
      "update auth.users set email_change_sent_at=now()+interval '10 minutes' where id=$1",
      [anonymous],
    );
    assert.equal(
      +new Date((await job(pending)).available_at),
      +new Date(initial.available_at),
    );
    assert.equal(
      +new Date((await job(anonymous)).available_at),
      +new Date(anonymousInitial.available_at),
    );
    await db.query(
      "update auth.users set email=email_change,email_change='',is_anonymous=false,email_confirmed_at=now() where id=$1",
      [anonymous],
    );
    assert.equal(
      +new Date((await job(anonymous)).available_at),
      +new Date(anonymousInitial.available_at),
    );
    await db.query(
      "update profiles set name='Numele actualizat',email='public-untrusted@example.com' where id=$1",
      [pending],
    );
    await due(pending);
    await due(anonymous);
    const jobs = await claim();
    assert.equal(jobs.length, 2);
    assert.deepEqual(await claim(), []);
    const p = jobs.find((j) => j.account_id === pending),
      a = jobs.find((j) => j.account_id === anonymous);
    assert.equal(p.details.fullName, "Numele actualizat");
    assert.equal(p.details.emailConfirmed, false);
    assert.equal(a.details.emailConfirmed, true);
    assert.equal(p.recipient, "private-pending@example.com");
    await assert.rejects(
      begin(p, payload("public-untrusted@example.com")),
      /Invalid welcome email payload/,
    );
    assert.deepEqual(await begin(p), payload(p.recipient));
    assert.deepEqual(await begin(a), payload(a.recipient));
    assert.equal(await finish(a, "provider-confirmed"), true);
    assert.equal(await finish(a, "provider-confirmed"), false);

    // A provider acknowledgement lost after sending can only retry the same frozen body.
    await db.query(
      "update welcome_email_jobs set locked_until=now()-interval '1 second' where id=$1",
      [p.id],
    );
    assert.equal(await begin(p), null);
    assert.equal(await finish(p, "old-worker"), false);
    const reclaimed = (await claim())[0];
    assert.notEqual(reclaimed.lease_token, p.lease_token);
    assert.equal(await finish(p, "stale-worker"), false);
    assert.deepEqual(
      await begin(reclaimed, { ...payload(p.recipient), text: "changed body" }),
      payload(p.recipient),
    );
    assert.equal(await finish(reclaimed, null), true);
    assert.equal((await job(pending)).status, "pending");
    assert.deepEqual(await claim(), []); // backoff enforced
    await db.query(
      "update welcome_email_jobs set available_at=now()-interval '1 second' where id=$1",
      [p.id],
    );
    const retry = (await claim())[0];
    assert.deepEqual(retry.email_payload, payload(p.recipient));
    assert.equal(await finish(retry, "provider-unconfirmed"), true);
    await db.query(
      "update auth.users set confirmation_sent_at=now(),email_confirmed_at=now() where id=$1",
      [pending],
    );
    assert.equal((await job(pending)).status, "sent");
    assert.deepEqual(await claim(), []);

    const anonymousPending = await create(null, true);
    await db.query(
      "update auth.users set email_change='still-pending@example.com',email_change_sent_at=now() where id=$1",
      [anonymousPending],
    );
    await due(anonymousPending);
    const unconfirmedAnonymous = (await claim())[0];
    assert.equal(unconfirmedAnonymous.recipient, "still-pending@example.com");
    assert.equal(unconfirmedAnonymous.details.emailConfirmed, false);
    assert.deepEqual(
      await begin(unconfirmedAnonymous),
      payload("still-pending@example.com"),
    );
    assert.equal(await finish(unconfirmedAnonymous, "provider-pending"), true);

    const corrected = await create("typo@example.com", false, true);
    await db.query(
      "update auth.users set email='correct@example.com',confirmation_sent_at=now()+interval '1 minute' where id=$1",
      [corrected],
    );
    const correctedJob = await job(corrected);
    assert.equal(correctedJob.recipient, "correct@example.com");
    assert.equal(
      +new Date(correctedJob.available_at) -
        +new Date(correctedJob.initial_email_sent_at),
      18000000,
    );
    await due(corrected);
    const c = (await claim())[0];
    await db.query(
      "update auth.users set email='changed-after-claim@example.com',confirmation_sent_at=now() where id=$1",
      [corrected],
    );
    assert.equal(await begin(c), null);
    assert.equal((await job(corrected)).status, "skipped");

    const cleanup = await create("deleted@example.com", false, true);
    const banned = await create("banned@example.com", false, true);
    const softDeleted = await create("soft-deleted@example.com", false, true);
    await db.query(
      "insert into account_cleanup_jobs(kind,target_id,owner_id,paths) values('account',$1,$1,'[]')",
      [cleanup],
    );
    await db.query(
      "update auth.users set banned_until=now()+interval '1 year' where id=$1",
      [banned],
    );
    await db.query("update auth.users set deleted_at=now() where id=$1", [
      softDeleted,
    ]);
    for (const id of [cleanup, banned, softDeleted]) await due(id);
    assert.deepEqual(await claim(), []);
    for (const id of [cleanup, banned, softDeleted])
      assert.equal((await job(id)).status, "skipped");
    await db.query("delete from auth.users where id=$1", [softDeleted]);
    assert.equal(await job(softDeleted), undefined);

    const expired = await create("expired@example.com", false, true);
    const exhausted = await create("exhausted@example.com", false, true);
    await due(expired);
    await due(exhausted);
    await db.query(
      "update welcome_email_jobs set first_attempt_at=now()-interval '21 hours',attempts=1 where account_id=$1",
      [expired],
    );
    await db.query(
      "update welcome_email_jobs set attempts=8 where account_id=$1",
      [exhausted],
    );
    assert.deepEqual(await claim(), []);
    assert.equal((await job(expired)).status, "failed");
    assert.equal((await job(exhausted)).status, "failed");

    for (const role of ["anon", "authenticated", "service_role"]) {
      await db.exec(`set role ${role}`);
      if (role !== "service_role") {
        await assert.rejects(
          db.exec("select * from welcome_email_jobs"),
          /permission denied/,
        );
        await assert.rejects(
          db.exec("select * from claim_welcome_emails(2)"),
          /permission denied/,
        );
      } else {
        assert.ok(
          (await db.query("select * from welcome_email_jobs")).rows.length > 0,
        );
        assert.deepEqual(await claim(), []);
      }
      await assert.rejects(
        db.exec("update welcome_email_jobs set status='pending'"),
        /permission denied/,
      );
      await assert.rejects(
        db.query("select welcome_email_recipient($1)", [pending]),
        /permission denied/,
      );
      await db.exec("reset role");
    }
    await assert.rejects(
      db.query(
        "update welcome_email_jobs set available_at=initial_email_sent_at+interval '4 hours' where account_id=$1",
        [pending],
      ),
      /check constraint/,
    );
  } finally {
    await db.close();
  }
});
