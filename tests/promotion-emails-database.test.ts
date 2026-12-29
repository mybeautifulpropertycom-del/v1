import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("promotion follow-ups wait a full day after successful welcome delivery, enroll once and fence private retries", async () => {
  const db = new PGlite();
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "202612290001_promotion_followup_emails.sql";
  const account = async (email: string, anonymous = false) => {
    const id = crypto.randomUUID();
    await db.query(
      `insert into auth.users(id,email,is_anonymous,confirmation_sent_at,email_change,email_change_sent_at)
      values($1,case when $3 then null else $2 end,$3,case when $3 then null else now() end,
      case when $3 then $2 else null end,case when $3 then now() else null end)`,
      [id, email, anonymous],
    );
    return id;
  };
  const readyWelcome = async (id: string) => {
    await db.query(
      "update welcome_email_jobs set initial_email_sent_at=now()-interval '2 days',available_at=now()-interval '1 day' where account_id=$1",
      [id],
    );
    return (
      await db.query<any>("select * from claim_welcome_emails(2)")
    ).rows.find((j) => j.account_id === id);
  };
  const finishWelcome = async (j: any, provider: string | null) =>
    (
      await db.query<any>(
        "select finish_welcome_email($1,$2,$3,'temporary',true) result",
        [j.id, j.lease_token, provider],
      )
    ).rows[0].result;
  const job = async (id: string) =>
    (
      await db.query<any>(
        "select * from promotion_email_jobs where account_id=$1",
        [id],
      )
    ).rows[0];
  const claim = async () =>
    (await db.query<any>("select * from claim_promotion_emails(2)")).rows;
  const count = async () =>
    (
      await db.query<any>(
        "select count(*)::int count from promotion_email_jobs",
      )
    ).rows[0].count;
  const due = async (id: string) => {
    await db.query(
      "update welcome_email_jobs set sent_at=now()-interval '25 hours' where account_id=$1",
      [id],
    );
    await db.query(
      "update promotion_email_jobs p set welcome_sent_at=w.sent_at,available_at=w.sent_at+interval '24 hours' from welcome_email_jobs w where p.welcome_job_id=w.id and p.account_id=$1",
      [id],
    );
  };
  const payload = (recipient: string) => ({
    from: "Platform <contact@example.com>",
    to: [recipient],
    subject: "O proprietate frumoasă",
    html: "<p>Bună!</p>",
    text: "Bună!",
  });
  const begin = async (j: any, body = payload(j.recipient)) =>
    (
      await db.query<any>("select begin_promotion_email($1,$2,$3) result", [
        j.id,
        j.lease_token,
        JSON.stringify(body),
      ])
    ).rows[0].result;
  const finish = async (j: any, provider: string | null) =>
    (
      await db.query<any>(
        "select finish_promotion_email($1,$2,$3,'temporary',true) result",
        [j.id, j.lease_token, provider],
      )
    ).rows[0].result;
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,email_change text,is_anonymous boolean default false,
        email_confirmed_at timestamptz,confirmation_sent_at timestamptz,email_change_sent_at timestamptz,
        banned_until timestamptz,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);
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
    const recent = await account("recent@example.com"),
      old = await account("old@example.com");
    for (const id of [recent, old]) {
      const w = await readyWelcome(id);
      assert.equal(await finishWelcome(w, "provider-welcome"), true);
    }
    await db.query(
      "update welcome_email_jobs set sent_at=now()-interval '2 days' where account_id=$1",
      [old],
    );
    const installer = await readFile(
      new URL("../supabase/sql-editor-promotion-emails.sql", import.meta.url),
      "utf8",
    );
    await db.exec(installer);
    await db.exec(installer);
    assert.equal(await count(), 1);
    assert.equal(await job(old), undefined);
    assert.equal((await job(recent)).status, "pending");
    assert.deepEqual(await claim(), []);

    const pending = await account("private-pending@example.com", true);
    assert.equal(await job(pending), undefined);
    let welcome = await readyWelcome(pending);
    assert.equal(await finishWelcome(welcome, null), true);
    assert.equal(await job(pending), undefined); // a failed attempt is not a sent welcome
    await db.query(
      "update welcome_email_jobs set available_at=now()-interval '1 second' where account_id=$1",
      [pending],
    );
    welcome = (await db.query<any>("select * from claim_welcome_emails(2)"))
      .rows[0];
    assert.equal(
      await finishWelcome(welcome, "provider-welcome-pending"),
      true,
    );
    assert.equal(await finishWelcome(welcome, "duplicate-ack"), false);
    const scheduled = await job(pending);
    const source = (
      await db.query<any>(
        "select * from welcome_email_jobs where account_id=$1",
        [pending],
      )
    ).rows[0];
    assert.equal(
      +new Date(scheduled.available_at) - +new Date(source.sent_at),
      86400000,
    );
    assert.equal(
      +new Date(scheduled.welcome_sent_at),
      +new Date(source.sent_at),
    );
    assert.equal(scheduled.recipient, "private-pending@example.com");
    await db.query(
      "update auth.users set email_change_sent_at=now() where id=$1",
      [pending],
    );
    assert.equal(
      +new Date((await job(pending)).available_at),
      +new Date(scheduled.available_at),
    );
    assert.equal(await count(), 2);
    assert.deepEqual(await claim(), []);
    await db.query(
      "update profiles set name='Numele actualizat',email='public-untrusted@example.com' where id=$1",
      [pending],
    );
    await due(pending);
    const p = (await claim())[0];
    assert.equal(p.details.fullName, "Numele actualizat");
    assert.equal(p.details.emailConfirmed, false); // confirmation remains optional
    assert.deepEqual(await claim(), []);
    await assert.rejects(
      begin(p, payload("public-untrusted@example.com")),
      /Invalid promotion email payload/,
    );
    assert.deepEqual(await begin(p), payload(p.recipient));
    await db.query(
      "update promotion_email_jobs set locked_until=now()-interval '1 second' where id=$1",
      [p.id],
    );
    assert.equal(await begin(p), null);
    assert.equal(await finish(p, "stale"), false);
    const reclaimed = (await claim())[0];
    assert.notEqual(reclaimed.lease_token, p.lease_token);
    assert.equal(await finish(p, "old-worker"), false);
    assert.deepEqual(
      await begin(reclaimed, { ...payload(p.recipient), text: "changed body" }),
      payload(p.recipient),
    );
    assert.equal(await finish(reclaimed, null), true);
    assert.deepEqual(await claim(), []);
    await db.query(
      "update promotion_email_jobs set available_at=now()-interval '1 second' where id=$1",
      [p.id],
    );
    const retry = (await claim())[0];
    assert.deepEqual(retry.email_payload, payload(p.recipient));
    assert.equal(await finish(retry, "provider-followup"), true);
    assert.equal(await finish(retry, "provider-followup"), false);
    assert.equal((await job(pending)).status, "sent");
    await db.exec(installer);
    assert.equal(await count(), 2); // no re-enrollment after delivery

    await due(recent);
    const changed = (await claim())[0];
    await db.query(
      "update auth.users set email='different@example.com' where id=$1",
      [recent],
    );
    assert.equal(await begin(changed), null);
    assert.equal((await job(recent)).status, "skipped");
    const cleanup = await account("cleanup@example.com"),
      banned = await account("banned@example.com"),
      deleted = await account("deleted@example.com");
    for (const id of [cleanup, banned, deleted]) {
      const w = await readyWelcome(id);
      await finishWelcome(w, "provider-welcome");
      await due(id);
    }
    await db.query(
      "insert into account_cleanup_jobs(kind,target_id,owner_id,paths) values('account',$1,$1,'[]')",
      [cleanup],
    );
    await db.query(
      "update auth.users set banned_until=now()+interval '1 year' where id=$1",
      [banned],
    );
    await db.query("delete from auth.users where id=$1", [deleted]);
    assert.equal(await job(deleted), undefined);
    assert.deepEqual(await claim(), []);
    assert.equal((await job(cleanup)).status, "skipped");
    assert.equal((await job(banned)).status, "skipped");

    for (const role of ["anon", "authenticated", "service_role"]) {
      await db.exec(`set role ${role}`);
      if (role !== "service_role") {
        await assert.rejects(
          db.exec("select * from promotion_email_jobs"),
          /permission denied/,
        );
        await assert.rejects(
          db.exec("select * from claim_promotion_emails(2)"),
          /permission denied/,
        );
      } else assert.deepEqual(await claim(), []);
      await assert.rejects(
        db.exec("update promotion_email_jobs set status='pending'"),
        /permission denied/,
      );
      await assert.rejects(
        db.query("select promotion_email_job_allowed($1)", [p.id]),
        /permission denied/,
      );
      await db.exec("reset role");
    }
    await assert.rejects(
      db.query(
        "update promotion_email_jobs set available_at=welcome_sent_at+interval '23 hours' where id=$1",
        [p.id],
      ),
      /check constraint/,
    );
  } finally {
    await db.close();
  }
});
