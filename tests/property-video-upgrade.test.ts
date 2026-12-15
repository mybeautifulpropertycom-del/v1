import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canOfferPropertyVideo,
  propertyVideoUpgradePath,
} from "../src/lib/property-video-upgrade";
import { publicationContext } from "../src/lib/publication-context";

test("video offers only apply to published photo packages without an existing film or video job", () => {
  const photos = { status: "published", videoIncluded: false };
  assert.equal(canOfferPropertyVideo(photos), true);
  for (const change of [
    { status: "draft" },
    { videoIncluded: true },
    { film: { src: "film.mp4" } },
    { videoStatus: "queued" },
    { videoStatus: "processing" },
    { videoStatus: "failed" },
    { upgradeAvailable: false },
  ])
    assert.equal(canOfferPropertyVideo({ ...photos, ...change }), false);
  assert.equal(
    canOfferPropertyVideo({
      status: "published",
      videoIncluded: true,
      pendingVideoUpgrade: true,
    }),
    true,
  );
  assert.equal(canOfferPropertyVideo({ status: "published" }), false);
});

test("video links retain the owner or agency editor and only preselect the package", () => {
  for (const path of [
    "/panou/proprietati/property",
    "/panou/cont/owner/proprietati/property",
    "/panou/agentie/agenti/agent/proprietati/property",
  ])
    assert.equal(
      propertyVideoUpgradePath(path),
      `${path}?package=video#pachet-publicare`,
    );
});

test("delegated billing requires current agency access and exact owner and property identity", async () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  const manager = "22222222-2222-4222-8222-222222222222";
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let calls = 0;
  const valid = { property: { id, owner_id: owner }, profile: { id: owner } };
  let response: any = { data: valid, error: null };
  const context: any = {
    user: { id: manager },
    db: {
      rpc: async (name: string, args: any) => {
        calls++;
        assert.equal(name, "white_label_manage_property");
        assert.deepEqual(args, { p_agent: owner, p_id: id, p_action: "read" });
        return response;
      },
    },
  };
  assert.equal((await publicationContext(context, id, owner)).ownerId, owner);
  for (const invalid of [
    { data: null, error: { code: "42501" } },
    { data: { ...valid, property: { id, owner_id: manager } }, error: null },
    { data: { ...valid, profile: { id: manager } }, error: null },
    { data: {}, error: null },
  ]) {
    response = invalid;
    await assert.rejects(publicationContext(context, id, owner), {
      status: 403,
    });
  }
  await assert.rejects(publicationContext(context, id, "invalid"), {
    status: 400,
  });
  assert.equal(calls, 5);
});
