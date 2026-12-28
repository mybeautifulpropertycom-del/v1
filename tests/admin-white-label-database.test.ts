import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { AgencyAccess, AgencyTeam } from "../src/lib/white-label";

test("only protected platform administrators manage a selected agency, with scoped writes and truthful audit actors", async () => {
  const db = new PGlite();
  const administrator = "11111111-1111-4111-8111-111111111111";
  const owner = "22222222-2222-4222-8222-222222222222";
  const other = "33333333-3333-4333-8333-333333333333";
  const member = "44444444-4444-4444-8444-444444444444";
  const outsider = "55555555-5555-4555-8555-555555555555";
  const logo = `${owner}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
  const as = async (id: string) => {
    await db.exec("reset role");
    await db.query("select set_config('app.user_id',$1,false)", [id]);
    await db.exec("set role authenticated");
  };
  const request = async <T>(
    selected: string,
    method: string,
    params: Record<string, unknown> = {},
  ) =>
    (
      await db.query<{ data: T }>(
        "select admin_white_label_workspace($1,$2,$3) as data",
        [selected, method, params],
      )
    ).rows[0].data;
  const manage = (
    selected: string,
    action: string,
    fields: Record<string, unknown> = {},
  ) => request(selected, "white_label_manage", { p_action: action, ...fields });
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      grant usage on schema auth,public,storage to authenticated,anon;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant select,insert,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
    `);
    await db.exec(
      await readFile(
        new URL("../supabase/sql-editor-setup.sql", import.meta.url),
        "utf8",
      ),
    );
    // Applying the existing-project update twice is safe.
    const update = await readFile(
      new URL(
        "../supabase/sql-editor-admin-white-label-workspace.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await db.exec(update);
    await db.exec(update);
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at,is_anonymous) values ($1,'admin@example.com',now(),false),($2,'owner@example.com',now(),false),($3,'other@example.com',now(),false),($4,'member@example.com',now(),false),($5,'outsider@example.com',now(),false)",
      [administrator, owner, other, member, outsider],
    );
    await db.exec(
      "select grant_platform_admin('admin@example.com'); update profiles set name='Agent',phone='0712345678'",
    );
    await as(administrator);
    await db.query(
      "select white_label_admin_account($1,true,'Agenția Verde')",
      [owner],
    );
    await db.query(
      "select white_label_admin_account($1,true,'Agenția Albastră')",
      [other],
    );
    await db.exec("reset role");
    const agency = (
      await db.query<{ id: string }>(
        "select id from white_label_agencies where owner_id=$1",
        [owner],
      )
    ).rows[0].id;
    const otherAgency = (
      await db.query<{ id: string }>(
        "select id from white_label_agencies where owner_id=$1",
        [other],
      )
    ).rows[0].id;
    await db.query(
      "insert into white_label_members(account_id,agency_id) values($1,$2)",
      [member, agency],
    );
    await db.query(
      "insert into storage.objects(bucket_id,name) values('agent-avatars',$1)",
      [logo],
    );
    await db.query("update auth.users set raw_user_meta_data=$2 where id=$1", [
      outsider,
      { role: "admin" },
    ]);
    for (const id of [owner, other, member, outsider]) {
      await as(id);
      await assert.rejects(
        request(owner, "white_label_access"),
        /Administrator access required/,
      );
      await assert.rejects(
        manage(owner, "brand", { p_name: "Unauthorized" }),
        /Administrator access required/,
      );
    }
    await db.exec("reset role; set role anon");
    await assert.rejects(
      request(owner, "white_label_access"),
      /permission denied/,
    );
    await as(administrator);
    assert.equal(
      (await request<AgencyAccess>(owner, "white_label_access")).agency?.role,
      "manager",
    );
    assert.equal(
      (await request<AgencyAccess>(member, "white_label_access")).agency?.role,
      "agent",
    );
    assert.deepEqual(await request(outsider, "white_label_access"), {
      agency: null,
      invitations: [],
    });
    const team = await request<AgencyTeam>(owner, "white_label_team");
    assert.equal(team.members[0].id, member);
    assert.equal(
      (await request<AgencyTeam>(other, "white_label_team")).members.length,
      0,
    );
    await assert.rejects(
      request(member, "white_label_team"),
      /Active agency owner required/,
    );
    await assert.rejects(
      request(administrator, "white_label_access"),
      /Managed account unavailable/,
    );
    await assert.rejects(
      request(owner, "white_label_accept", { p_invitation: agency }),
      /Invalid agency method/,
    );
    await manage(owner, "invite", { p_email: " invited@example.com " });
    await manage(owner, "invite", { p_email: "invited@example.com" });
    const invitation = (await request<AgencyTeam>(owner, "white_label_team"))
      .invitations[0];
    assert.equal(invitation.email, "invited@example.com");
    assert.equal(
      (await request<AgencyTeam>(owner, "white_label_team")).invitations.length,
      1,
    );
    await assert.rejects(
      manage(owner, "invite", { p_email: "owner@example.com" }),
      /Invalid agent email/,
    );
    await assert.rejects(
      manage(owner, "invite", { p_email: "member@example.com" }),
      /already belongs/,
    );
    await assert.rejects(
      manage(owner, "invite", { p_email: "invalid" }),
      /Invalid agent email/,
    );
    await assert.rejects(
      manage(other, "cancel_invitation", { p_target: invitation.id }),
      /Invitation unavailable/,
    );
    await assert.rejects(
      manage(other, "remove_member", { p_target: member }),
      /Agency member unavailable/,
    );
    await assert.rejects(
      manage(owner, "brand", { p_name: "X" }),
      /Invalid agency name/,
    );
    await assert.rejects(
      manage(other, "brand", { p_name: "Other", p_logo_path: logo }),
      /Invalid agency logo/,
    );
    await manage(owner, "brand", {
      p_name: "Agenția Verde Nouă",
      p_logo_path: logo,
    });
    assert.equal(
      (await request<AgencyAccess>(owner, "white_label_access")).agency
        ?.logo_path,
      logo,
    );
    await manage(owner, "cancel_invitation", { p_target: invitation.id });
    await manage(owner, "remove_member", { p_target: member });
    assert.equal(
      (await request<AgencyTeam>(owner, "white_label_team")).members.length,
      0,
    );
    assert.equal(
      (await db.query<{ id: string }>("select auth.uid() as id")).rows[0].id,
      administrator,
    );
    await db.exec("reset role");
    const audit = (
      await db.query<{ actor_id: string; target_id: string }>(
        "select actor_id,target_id from account_lifecycle_audit where action like 'admin_white_label_%'",
      )
    ).rows;
    assert.equal(audit.length, 5);
    assert.ok(
      audit.every(
        (row) => row.actor_id === administrator && row.target_id === owner,
      ),
    );
    assert.equal(
      (
        await db.query<{ name: string }>(
          "select name from white_label_agencies where id=$1",
          [otherAgency],
        )
      ).rows[0].name,
      "Agenția Albastră",
    );
    await as(administrator);
    await db.query("select white_label_admin_account($1,false)", [owner]);
    assert.equal(
      (await request<AgencyAccess>(owner, "white_label_access")).agency,
      null,
    );
    await assert.rejects(
      manage(owner, "invite", { p_email: "new@example.com" }),
      /Active agency owner required/,
    );
    await db.query("select white_label_admin_account($1,true)", [owner]);
    await db.exec("reset role");
    await db.query(
      "insert into account_cleanup_jobs(kind,target_id,owner_id,paths) values('account',$1,$1,'[]')",
      [owner],
    );
    await as(administrator);
    await assert.rejects(
      request(owner, "white_label_access"),
      /Managed account unavailable/,
    );
    await assert.rejects(
      manage(owner, "brand", { p_name: "Unavailable" }),
      /Managed account unavailable/,
    );
    await db.exec("reset role");
    await db.query("delete from account_cleanup_jobs where owner_id=$1", [
      owner,
    ]);
    await db.query("delete from platform_admins where user_id=$1", [
      administrator,
    ]);
    await as(administrator);
    await assert.rejects(
      request(owner, "white_label_access"),
      /Administrator access required/,
    );
  } finally {
    await db.close();
  }
});
