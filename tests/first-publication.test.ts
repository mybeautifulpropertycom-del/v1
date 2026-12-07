import assert from "node:assert/strict";
import { test } from "node:test";

const ownerId = "11111111-1111-4111-8111-111111111111";
const propertyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("first publication uses the owner's published history, including deleted listings", async (t) => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://publication-test.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  const { GET } =
    await import("../src/app/api/properties/first-publication/route");

  let properties = [{ id: propertyId, status: "published" }];
  let deleted: { id: string }[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | Request | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname === "/auth/v1/user")
        return Response.json({ id: ownerId });

      assert.equal(url.searchParams.get("owner_id"), `eq.${ownerId}`);
      assert.equal(url.searchParams.get("limit"), "1");
      const authorization = new Headers(init?.headers).get("authorization");
      if (url.pathname === "/rest/v1/properties") {
        assert.equal(authorization, "Bearer user-token");
        assert.equal(url.searchParams.get("first_published_at"), "not.is.null");
        assert.equal(
          url.searchParams.get("order"),
          "first_published_at.asc,id.asc",
        );
        return Response.json(properties);
      }
      assert.equal(url.pathname, "/rest/v1/property_orders");
      assert.equal(authorization, "Bearer test-service-key");
      assert.equal(url.searchParams.get("property_id"), "is.null");
      assert.equal(
        url.searchParams.get("publication_completed_at"),
        "not.is.null",
      );
      return Response.json(deleted);
    },
  );

  const url = `https://app.example/api/properties/first-publication?propertyId=${propertyId}`;
  assert.equal((await GET(new Request(url))).status, 401);
  const check = async (expected: boolean) => {
    const response = await GET(
      new Request(url, { headers: { authorization: "Bearer user-token" } }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { firstPublication: expected });
  };

  await check(true);
  deleted = [{ id: "previous-publication-order" }];
  await check(false);
  deleted = [];
  properties[0].status = "draft";
  await check(false);
  properties = [
    { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "draft" },
  ];
  await check(false);
});
