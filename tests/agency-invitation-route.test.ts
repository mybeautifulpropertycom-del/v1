import assert from "node:assert/strict";
import { test } from "node:test";

const manager = "11111111-1111-4111-8111-111111111111";
const agencyId = "22222222-2222-4222-8222-222222222222";
const invitationId = "33333333-3333-4333-8333-333333333333";
const requestId = "44444444-4444-4444-8444-444444444444";
const email = "agent@example.com";
const origin = "https://urmatoarea-proprietate.ro";

test("agency email delivery only uses active invitations from the verified manager's team", async (t) => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://agency-test.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.NEXT_PUBLIC_SITE_URL = origin;
  process.env.RESEND_API_KEY = "test-resend-key";
  const { POST } = await import("../src/app/api/agency/invitations/route");
  const { POST: register } =
    await import("../src/app/api/agency/invitations/register/route");

  let role = "agent";
  let verified = true;
  let saved = false;
  let expire = false;
  let providerStatus = 200;
  let messages = 0;
  let credential = "";
  let accountsCreated = 0;
  let platformAdministrator = false;
  const managedOwner = "55555555-5555-4555-8555-555555555555";
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | Request | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const auth = new Headers(init?.headers).get("authorization");
      if (url.hostname === "api.resend.com") {
        assert.equal(auth, "Bearer test-resend-key");
        assert.equal(
          new Headers(init?.headers).get("idempotency-key"),
          `agency-invite-${invitationId}-${requestId}`,
        );
        const body = JSON.parse(String(init?.body));
        assert.deepEqual(body.to, [email]);
        assert.match(body.html, /Agenția &lt;Verde&gt;/);
        assert.ok(
          body.text.includes(
            `${origin}/autentificare?actiune=agentie#invitatie=${invitationId}`,
          ),
        );
        const link = body.text.match(/https:\/\/[^\s]+#invitatie=[^\s]+/)?.[0];
        assert.ok(link);
        credential =
          new URLSearchParams(new URL(link).hash.slice(1)).get("acces") ?? "";
        assert.match(credential, /^[A-Za-z0-9_-]{43}$/);
        messages++;
        return Response.json(
          { id: "test-message" },
          { status: providerStatus },
        );
      }

      assert.equal(url.hostname, "agency-test.supabase.co");
      if (url.pathname.endsWith("/white_label_invitation_preview")) {
        assert.equal(auth, "Bearer test-anon-key");
        assert.deepEqual(JSON.parse(String(init?.body)), {
          p_invitation: invitationId,
        });
        return Response.json(expire ? null : { email });
      }
      if (url.pathname === "/auth/v1/admin/users") {
        assert.equal(auth, "Bearer test-service-key");
        const body = JSON.parse(String(init?.body));
        assert.equal(body.email, email);
        assert.equal(body.email_confirm, true);
        assert.equal(body.password, "Parola-de-test-12");
        assert.equal(
          body.user_metadata.white_label_invitation_id,
          invitationId,
        );
        if (accountsCreated)
          return Response.json(
            { code: "email_exists" },
            {
              status: 422,
              headers: { "X-Supabase-Api-Version": "2024-01-01" },
            },
          );
        accountsCreated++;
        return Response.json({ id: "agent", email });
      }
      assert.equal(auth, "Bearer manager-token");
      if (url.pathname === "/auth/v1/user")
        return Response.json({
          id: manager,
          is_anonymous: !verified,
          email_confirmed_at: verified ? "2026-12-01T10:00:00Z" : null,
        });
      if (url.pathname.endsWith("/admin_white_label_workspace")) {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.p_owner, managedOwner);
        if (!platformAdministrator)
          return Response.json(
            { code: "42501", message: "Administrator access required" },
            { status: 403 },
          );
        if (body.p_method === "white_label_access")
          return Response.json({
            agency: { id: agencyId, name: "Agenția <Verde>", role: "manager" },
          });
        if (body.p_method === "white_label_manage") {
          assert.deepEqual(body.p_params, {
            p_action: "invite",
            p_email: email,
          });
          saved = true;
          return Response.json(null);
        }
        assert.equal(body.p_method, "white_label_team");
        return Response.json({
          invitations: [{ id: invitationId, email, expires_at: "2030-01-01" }],
        });
      }
      if (url.pathname.endsWith("/white_label_access"))
        return Response.json({
          agency: { id: agencyId, name: "Agenția <Verde>", role },
        });
      if (url.pathname.endsWith("/white_label_manage")) {
        assert.deepEqual(JSON.parse(String(init?.body)), {
          p_action: "invite",
          p_email: email,
        });
        saved = true;
        return new Response(null, { status: 204 });
      }
      assert.ok(url.pathname.endsWith("/white_label_team"));
      return Response.json({
        invitations: saved
          ? [
              {
                id: invitationId,
                email,
                expires_at: expire ? "2025-01-01" : "2030-01-01",
              },
            ]
          : [],
      });
    },
  );

  function send(body: object, token = "manager-token") {
    return POST(
      new Request(`${origin}/api/agency/invitations`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: JSON.stringify({ requestId, ...body }),
      }),
    );
  }
  assert.equal((await send({ email }, "")).status, 401);
  assert.equal((await send({ email })).status, 403);
  assert.equal(saved, false);
  assert.equal(messages, 0);

  role = "manager";
  verified = false;
  const pending = await send({ email });
  assert.equal(pending.status, 403);
  assert.match((await pending.json()).error, /Confirmă adresa/);
  assert.equal(saved, false);
  assert.equal(messages, 0);
  verified = true;
  const created = await send({ email: "Agent@Example.com " });
  assert.equal(created.status, 200);
  assert.deepEqual(await created.json(), { saved: true, emailed: true });

  const redeem = (proof: string) =>
    register(
      new Request(`${origin}/api/agency/invitations/register`, {
        method: "POST",
        body: JSON.stringify({
          invitationId,
          proof,
          email: "tampered@example.com",
          name: "Agent Test",
          password: "Parola-de-test-12",
        }),
      }),
    );
  assert.equal((await redeem("x".repeat(43))).status, 403);
  assert.equal(accountsCreated, 0);
  expire = true;
  assert.equal((await redeem(credential)).status, 404);
  assert.equal(accountsCreated, 0);
  expire = false;
  const registered = await redeem(credential);
  assert.equal(registered.status, 201);
  assert.equal(registered.headers.get("cache-control"), "no-store");
  assert.deepEqual(await registered.json(), { created: true });
  assert.equal(accountsCreated, 1);
  assert.equal((await redeem(credential)).status, 409);
  assert.equal(accountsCreated, 1);
  assert.equal(messages, 1);

  assert.equal((await send({ invitationId: agencyId })).status, 404);
  expire = true;
  assert.equal((await send({ invitationId })).status, 404);
  assert.equal(messages, 1);
  expire = false;
  providerStatus = 503;
  const failure = await send({ invitationId });
  assert.match((await failure.json()).error, /Invitația este salvată/);
  assert.equal(messages, 2);

  delete process.env.RESEND_API_KEY;
  const unavailable = await send({ invitationId });
  assert.deepEqual(await unavailable.json(), {
    saved: true,
    emailed: false,
    error:
      "Invitația este salvată. Trimiterea prin e-mail este momentan indisponibilă. Poți reîncerca trimiterea din listă.",
  });
  assert.equal(messages, 2);
  // Merely supplying another owner must never turn a manager into a platform admin.
  assert.equal((await send({ owner: managedOwner, email })).status, 403);
  assert.equal(messages, 2);
  platformAdministrator = true;
  process.env.RESEND_API_KEY = "test-resend-key";
  assert.equal((await send({ owner: managedOwner, email })).status, 200);
  assert.equal(messages, 3);
  assert.equal(
    (await send({ owner: managedOwner, invitationId: agencyId })).status,
    404,
  );
  platformAdministrator = false;
  assert.equal((await send({ owner: managedOwner, invitationId })).status, 403);
  assert.equal(messages, 3);
});
