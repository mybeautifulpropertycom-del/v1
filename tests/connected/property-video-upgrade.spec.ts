import { test, expect } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";
import { demoWorkspace } from "../../src/lib/demo";
import { applyFallbackPropertyStory } from "../../src/lib/property-story";

const photos = {
  enabled: true,
  mode: "live",
  allowed: true,
  published: true,
  package: "photos",
  videoIncluded: false,
  upgradeAvailable: true,
  film: null,
  videoStatus: null,
};

test("the owner reaches their saved listing with video selected without starting a payment", async ({
  page,
}) => {
  const listing = applyFallbackPropertyStory({
    ...demoWorkspace().properties[1],
    id,
    status: "published",
  });
  await workspace(page, listing);
  let posts = 0;
  await page.route("**/api/billing/checkout**", (route) => {
    if (route.request().method() === "POST") posts++;
    return route.fulfill({ json: photos });
  });
  await page.goto(`/previzualizare/${id}`);
  await page
    .getByRole("link", { name: "Publică cu video", exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/panou/proprietati/${id}\\?package=video#pachet-publicare`),
  );
  await expect(
    page.locator('input[name="publication-package"][value="video"]'),
  ).toBeChecked();
  await expect(
    page.getByLabel("Titlul proprietății", { exact: true }),
  ).toHaveValue(listing.title);
  await expect(page.locator(".editor-film-offer")).toHaveCount(0);
  expect(posts).toBe(0);
});

test("an agency manager stays in the agent's editor and published photos do not prematurely confirm the video payment", async ({
  page,
}) => {
  await workspace(page);
  const agent = "33333333-3333-4333-8333-333333333333";
  const data = demoWorkspace();
  let listing = applyFallbackPropertyStory({
    ...data.properties[1],
    id,
    owner_id: agent,
    status: "published",
  });
  await page.route("**/rpc/white_label_manage_property", (route) => {
    const body = route.request().postDataJSON();
    expect(body.p_agent).toBe(agent);
    expect(body.p_id).toBe(id);
    if (body.p_action === "save") {
      listing = { ...listing, ...body.p_fields };
      return route.fulfill({ json: listing });
    }
    return route.fulfill({
      json: {
        property: listing,
        profile: { ...data.profile, id: agent },
        brand: { name: "Agenția Verde", logo_path: null },
      },
    });
  });
  let posts = 0;
  await page.route("**/api/billing/checkout**", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      expect(body.ownerId).toBe(agent);
      expect(body.propertyId).toBe(id);
      expect(body.package).toBe("video");
      posts++;
      return route.fulfill({ json: { processing: true } });
    }
    expect(new URL(route.request().url()).searchParams.get("ownerId")).toBe(
      agent,
    );
    return route.fulfill({
      json: posts
        ? {
            ...photos,
            allowed: false,
            videoIncluded: true,
            pendingVideoUpgrade: true,
          }
        : photos,
    });
  });
  await page.goto(`/previzualizare/agentie/${agent}/${id}`);
  await page
    .getByRole("link", { name: "Publică cu video", exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(
      `/panou/agentie/agenti/${agent}/proprietati/${id}\\?package=video#pachet-publicare`,
    ),
  );
  await expect(
    page.locator('input[name="publication-package"][value="video"]'),
  ).toBeChecked();
  expect(posts).toBe(0);
  await page
    .locator(".editor-step-actions")
    .getByRole("button", { name: "Publică cu video", exact: true })
    .click();
  await expect.poll(() => posts).toBe(1);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator(".publish-success")).toHaveCount(0);
});

test("public visitors never see the upgrade button", async ({ page }) => {
  await page.goto("/white-label-test-editorial");
  await expect(page.locator(".property-website").first()).toBeVisible();
  await expect(page.locator(".estate-film-upgrade")).toHaveCount(0);
});
