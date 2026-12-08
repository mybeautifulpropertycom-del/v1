import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type {
  AgencyAccess,
  AgencyGrant,
  AgencyTeam,
} from "../src/lib/white-label";

test("White Label grants, verified invitations, private team scope, and public branding", async () => {
  const db = new PGlite();
  const administrator = "11111111-1111-4111-8111-111111111111";
  const manager = "22222222-2222-4222-8222-222222222222";
  const otherManager = "33333333-3333-4333-8333-333333333333";
  const agent = "44444444-4444-4444-8444-444444444444";
  const outsider = "55555555-5555-4555-8555-555555555555";
  const logo = manager + "/55555555-5555-4555-8555-555555555555.webp";
  try {
    await db.exec(
      [
        "create role anon; create role authenticated; create role service_role bypassrls;",
        "create schema auth; create schema storage;",
        "create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz);",
        "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;",
        "grant usage on schema auth,public,storage to authenticated,anon;",
        "create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);",
        "create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);",
        "alter table storage.objects enable row level security;",
        "grant select,insert,delete on storage.objects to authenticated;",
        "create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;",
      ].join("\n"),
    );
    const readSql = (name: string) =>
      readFile(new URL("../supabase/" + name, import.meta.url), "utf8");
    await db.exec(await readSql("sql-editor-setup.sql"));
    await db.exec(await readSql("sql-editor-white-label-agencies.sql"));
    await db.exec(await readSql("sql-editor-white-label-invite-link.sql"));
    await db.exec(
      await readSql("sql-editor-white-label-property-management.sql"),
    );
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at,is_anonymous) values ($1,'admin@example.com',now(),false),($2,'manager@example.com',now(),false),($3,'other@example.com',now(),false),($4,'agent@example.com',null,true),($5,'outsider@example.com',now(),false)",
      [administrator, manager, otherManager, agent, outsider],
    );
    await db.exec("select grant_platform_admin('admin@example.com')");
    await db.exec("update profiles set name='Agent',phone='0712345678'");
    const as = (account: string) =>
      db.exec(
        "reset role; set role authenticated; set app.user_id='" + account + "'",
      );
    const access = async () =>
      (
        await db.query<{ data: AgencyAccess }>(
          "select white_label_access() as data",
        )
      ).rows[0].data;
    const team = async () =>
      (
        await db.query<{ data: AgencyTeam }>(
          "select white_label_team() as data",
        )
      ).rows[0].data;
    const grant = (
      owner: string,
      active: boolean,
      name: string | null = null,
    ) =>
      db.query<{ data: AgencyGrant }>(
        "select white_label_admin_account($1,$2,$3) as data",
        [owner, active, name],
      );
    const manage = (
      action: string,
      target: string | null,
      email: string | null,
      name: string | null,
      path: string | null,
    ) =>
      db.query("select white_label_manage($1,$2,$3,$4,$5)", [
        action,
        target,
        email,
        name,
        path,
      ]);

    await as(outsider);
    await assert.rejects(
      grant(outsider, true, "Unapproved Agency"),
      /Administrator access required/,
    );
    await assert.rejects(
      db.query("select * from public.white_label_agencies"),
      /permission denied/,
    );
    assert.deepEqual(await access(), { agency: null, invitations: [] });

    await as(administrator);
    await grant(manager, true, "Agenția Verde");
    await grant(otherManager, true, "Agenția A Doua");
    await as(manager);
    assert.equal((await access()).agency?.role, "manager");
    await manage("invite", null, "Agent@Example.com", null, null);
    const invitation = (await team()).invitations[0];
    assert.equal(invitation.email, "agent@example.com");
    const preview = async (id: string) =>
      (
        await db.query<{ data: unknown }>(
          "select white_label_invitation_preview($1) as data",
          [id],
        )
      ).rows[0].data;
    await db.exec("reset role; set role anon; set app.user_id=''");
    assert.deepEqual(await preview(invitation.id), {
      email: "agent@example.com",
      agency_name: "Agenția Verde",
      existing_account: false,
    });
    assert.equal(await preview(outsider), null);
    await assert.rejects(
      db.query("select white_label_accept($1)", [invitation.id]),
      /permission denied/,
    );
    await as(manager);
    await assert.rejects(
      manage("brand", null, null, "Agenția Verde", outsider + "/a.webp"),
      /Invalid agency logo/,
    );
    await db.query(
      "insert into storage.objects(bucket_id,name) values('agent-avatars',$1)",
      [logo],
    );
    await manage("brand", null, null, "Agenția Verde", logo);
    await assert.rejects(
      db.query("update profiles set profile_role='owner' where id=$1", [
        manager,
      ]),
      /agent profile/,
    );

    await as(otherManager);
    assert.equal((await team()).invitations.length, 0);
    await manage("cancel_invitation", invitation.id, null, null, null);
    await as(outsider);
    await assert.rejects(
      db.query("select white_label_accept($1)", [invitation.id]),
      /Invitation unavailable/,
    );
    await as(agent);
    assert.equal((await access()).invitations.length, 0);
    await assert.rejects(
      db.query("select white_label_accept($1)", [invitation.id]),
      /Verified agent account required/,
    );

    await db.exec(
      "reset role; update auth.users set email_confirmed_at=now(),is_anonymous=false where id='" +
        agent +
        "'",
    );
    await db.query(
      "update profiles set email='agent@example.com' where id=$1",
      [agent],
    );
    await as(agent);
    assert.equal((await access()).invitations[0].id, invitation.id);
    assert.deepEqual(await preview(invitation.id), {
      email: "agent@example.com",
      agency_name: "Agenția Verde",
      existing_account: true,
    });
    await db.query("select white_label_accept($1)", [invitation.id]);
    assert.equal(await preview(invitation.id), null);
    assert.equal((await access()).agency?.role, "agent");
    await assert.rejects(team(), /Agency management access required/);
    await assert.rejects(
      manage("invite", null, "new@example.com", null, null),
      /Agency management access required/,
    );
    await db.query(
      "insert into properties(owner_id,slug,title,description,location,price,area,images,status) values($1,'agency-property','Casă de vânzare','O descriere suficient de lungă pentru această casă.','Strada Florilor 12, București',50000,80,array['https://example.com/property.jpg'],'published')",
      [agent],
    );
    const draft = (
      await db.query<{ id: string; updated_at: string }>(
        "insert into properties(owner_id,slug,title) values($1,'agency-draft','Ciornă') returning id, updated_at::text",
        [agent],
      )
    ).rows[0];
    const manageProperty = (
      action: string,
      id = draft.id,
      fields: unknown = null,
      revision: string | null = null,
    ) =>
      db.query<{
        data: { title: string; status: string; owner_id: string; slug: string };
      }>("select white_label_manage_property($1,$2,$3,$4,$5) as data", [
        agent,
        id,
        action,
        fields,
        revision,
      ]);
    const uploadPath = `${agent}/${draft.id}/04444444-4444-4444-8444-444444444444.webp`;
    await assert.rejects(
      manageProperty("delete"),
      /Agency manager access required/,
    );
    await as(otherManager);
    await assert.rejects(
      manageProperty("read"),
      /Agency manager access required/,
    );
    await as(manager);
    assert.ok((await manageProperty("read")).rows[0].data);
    assert.equal(
      (
        await db.query<{ allowed: boolean }>(
          "select white_label_can_upload_managed_photo($1) as allowed",
          [uploadPath],
        )
      ).rows[0].allowed,
      true,
    );
    await assert.rejects(
      manageProperty("save", draft.id, { title: "Actualizată" }, null),
      /Property revision changed/,
    );
    const saved = (
      await manageProperty(
        "save",
        draft.id,
        {
          title: "Actualizată",
          owner_id: manager,
          status: "published",
          slug: "changed",
        },
        draft.updated_at,
      )
    ).rows[0].data;
    assert.deepEqual(
      [saved.title, saved.status, saved.owner_id, saved.slug],
      ["Actualizată", "draft", agent, "agency-draft"],
    );
    assert.equal((await manageProperty("delete")).rows[0].data, true);
    assert.equal(
      (
        await db.query<{ allowed: boolean }>(
          "select white_label_can_upload_managed_photo($1) as allowed",
          [uploadPath],
        )
      ).rows[0].allowed,
      false,
    );
    assert.deepEqual(
      (await team()).properties.map((p) => p.title),
      ["Casă de vânzare"],
    );
    assert.equal((await team()).invitations.length, 0);
    assert.equal(
      (await db.query("select id from properties where owner_id=$1", [agent]))
        .rows.length,
      0,
    );

    const publicPage = async () => {
      await db.exec("reset role; set role anon; set app.user_id=''");
      return (
        await db.query<{
          data: { brand: unknown; profile: { email: string } };
        }>("select get_public_property('agency-property') as data")
      ).rows[0].data;
    };
    const branded = await publicPage();
    assert.deepEqual(branded.brand, { name: "Agenția Verde", logo_path: logo });
    assert.equal(branded.profile.email, "agent@example.com");
    await assert.rejects(
      db.query("select white_label_access()"),
      /permission denied/,
    );

    await as(administrator);
    await grant(manager, false);
    assert.equal((await publicPage()).brand, null);
    await as(administrator);
    await grant(manager, true);
    assert.deepEqual((await publicPage()).brand, branded.brand);
    await as(otherManager);
    await manage("remove_member", agent, null, null, null);
    assert.deepEqual((await publicPage()).brand, branded.brand);
    await as(manager);
    await manage("remove_member", agent, null, null, null);
    await assert.rejects(
      manageProperty("check"),
      /Agency manager access required/,
    );
    assert.equal((await publicPage()).brand, null);
    assert.equal((await publicPage()).profile.email, "agent@example.com");
  } finally {
    await db.close();
  }
});
