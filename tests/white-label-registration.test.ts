import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("agency registration is atomic, private, retryable and respects suspended accounts", async () => {
  const db = new PGlite();
  const owner = "11111111-1111-4111-8111-111111111111";
  const member = "22222222-2222-4222-8222-222222222222";
  const other = "33333333-3333-4333-8333-333333333333";
  const logo = `${owner}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;
  const otherLogo = `${other}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;
  async function as(id: string) {
    await db.exec("reset role");
    await db.query("select set_config('test.account_id', $1, false)", [id]);
    await db.exec("set role authenticated");
  }

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create schema storage;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('test.account_id', true),'')::uuid
      $$;
      create table auth.users(
        id uuid primary key, email text, email_change text, email_confirmed_at timestamptz,
        is_anonymous boolean, raw_user_meta_data jsonb default '{}',
        created_at timestamptz default now(), last_sign_in_at timestamptz
      );
      grant usage on schema auth,public,storage to authenticated,anon;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
    `);
    await db.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    await db.query(
      "insert into auth.users(id,email,email_change,email_confirmed_at,is_anonymous,raw_user_meta_data) values ($1,'',null,null,true,$4),($2,'member@example.com',null,now(),false,$4),($3,'other@example.com',null,now(),false,$4)",
      [
        owner,
        member,
        other,
        {
          name: "Ana Popescu",
          white_label_signup: { name: "Agenția Test", logo_path: logo },
        },
      ],
    );

    await db.exec("set role anon");
    assert.equal(
      (
        await db.query<{ ready: boolean }>(
          "select white_label_signup_ready() as ready",
        )
      ).rows[0].ready,
      true,
    );
    await assert.rejects(
      db.exec("select white_label_register()"),
      /permission denied/,
    );
    await as(owner);
    await assert.rejects(
      db.exec("select white_label_register()"),
      /email registration/,
    );

    await db.exec("reset role");
    await db.query(
      "update auth.users set email_change='agency@example.com' where id=$1",
      [owner],
    );
    await as(owner);
    await assert.rejects(
      db.exec("select white_label_register()"),
      /Invalid agency logo/,
    );
    await db.exec("reset role");
    await db.query(
      "insert into storage.objects(bucket_id,name) values ('agent-avatars',$1),('agent-avatars',$2)",
      [logo, otherLogo],
    );
    await as(owner);
    await db.exec("select white_label_register()");
    await db.exec("select white_label_register()");

    await db.exec("reset role");
    const result = await db.query<{
      id: string;
      owner_id: string;
      name: string;
      logo_path: string;
      active: boolean;
    }>("select * from public.white_label_agencies");
    assert.equal(result.rows.length, 1);
    const agency = result.rows[0];
    assert.deepEqual(
      { ...agency, id: undefined },
      {
        id: undefined,
        owner_id: owner,
        name: "Agenția Test",
        logo_path: logo,
        active: true,
        public_slug: "agentia-test",
      },
    );
    assert.deepEqual(
      (
        await db.query(
          "select name,profile_role from public.profiles where id=$1",
          [owner],
        )
      ).rows[0],
      { name: "Ana Popescu", profile_role: "agent" },
    );
    assert.equal(
      (
        await db.query(
          "select action from public.account_lifecycle_audit where actor_id=$1",
          [owner],
        )
      ).rows.length,
      1,
    );

    await db.query(
      "insert into public.white_label_members(account_id,agency_id) values ($1,$2)",
      [member, agency.id],
    );
    await as(member);
    await assert.rejects(
      db.exec("select white_label_register()"),
      /already belongs/,
    );
    await as(other);
    await assert.rejects(
      db.exec("select white_label_register()"),
      /Invalid agency logo/,
    );

    await db.exec("reset role");
    await db.query(
      "update public.white_label_agencies set active=false where id=$1",
      [agency.id],
    );
    await as(owner);
    await assert.rejects(db.exec("select white_label_register()"), /suspended/);
  } finally {
    await db.close();
  }
});
