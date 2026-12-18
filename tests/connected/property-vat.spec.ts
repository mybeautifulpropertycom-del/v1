import { test, expect } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";
import {
  applyPropertyStory,
  propertyStorySource,
} from "../../src/lib/property-story";
import { storyFixture } from "../story-fixture";

test("VAT is saved with the price, stays exclusive and does not regenerate the description", async ({
  page,
}) => {
  const state = await workspace(page);
  Object.assign(
    state.property,
    applyPropertyStory(
      state.property,
      storyFixture(state.property),
      propertyStorySource(state.property),
    ),
  );
  const description = state.property.website_copy!.description;
  let requests = 0;
  await page.route("**/api/property-story", (route) => {
    requests++;
    return route.fulfill({ status: 500 });
  });
  await page.goto(`/panou/proprietati/${id}`);
  const vat = page.getByRole("group", { name: "Prețul include TVA?" });
  const yes = vat.getByRole("checkbox", { name: "Da", exact: true });
  const no = vat.getByRole("checkbox", { name: "Nu", exact: true });
  await expect(yes).not.toBeChecked();
  await expect(no).not.toBeChecked();
  await page.getByLabel("Preț", { exact: true }).fill("75000");
  await no.check();
  const save = page.getByRole("button", {
    name: "Salvează modificările",
    exact: true,
  });
  await save.click();
  await expect.poll(() => state.property.website_copy?.vatIncluded).toBe(false);
  await expect(save).toBeEnabled();
  expect(state.property.price).toBe(75000);
  expect(state.property.website_copy?.description).toBe(description);
  await page.reload();
  await expect(no).toBeChecked();
  await page
    .locator(".property-price-field")
    .screenshot({ path: "/workspace/previews/pret-tva-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".sidebar")).not.toBeInViewport();
  await page
    .locator(".property-price-field")
    .evaluate((element) =>
      element.scrollIntoView({ block: "center", behavior: "instant" }),
    );
  await page
    .locator(".property-price-field")
    .screenshot({ path: "/workspace/previews/pret-tva-mobil.png" });
  await page.screenshot({
    path: "/workspace/previews/pret-tva-editor-mobil.png",
  });
  const inputBox = (await page
    .getByLabel("Preț", { exact: true })
    .boundingBox())!;
  const vatBox = (await vat.boundingBox())!;
  expect(inputBox.width / (inputBox.width + vatBox.width)).toBeGreaterThan(
    0.65,
  );
  expect(vatBox.x).toBeGreaterThanOrEqual(inputBox.x + inputBox.width - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await yes.check();
  await expect(no).not.toBeChecked();
  await save.click();
  await expect.poll(() => state.property.website_copy?.vatIncluded).toBe(true);
  await expect(save).toBeEnabled();
  await page.goto(`/previzualizare/${id}`);
  await expect(page.locator(".property-price-vat").first()).toHaveText(
    "TVA inclus",
  );
  expect(state.property.website_copy?.description).toBe(description);
  expect(requests).toBe(0);
});

for (const template of ["editorial", "minimal", "panorama"] as const) {
  test(`${template} displays the VAT note smaller than the published price and omits it when unspecified`, async ({
    page,
  }) => {
    for (const [choice, expected] of [
      ["included", "TVA inclus"],
      ["excluded", "+ TVA"],
      ["unspecified", null],
    ] as const) {
      await page.goto(`/vat-${choice}-test-${template}`);
      const notes = page.locator(".property-price-vat");
      if (expected === null) {
        await expect(notes).toHaveCount(0);
        continue;
      }
      await expect(notes.first()).toHaveText(expected);
      const sizes = await notes
        .first()
        .evaluate((element) => [
          parseFloat(getComputedStyle(element).fontSize),
          parseFloat(
            getComputedStyle(
              element
                .closest(".property-presentation-price")!
                .querySelector(".property-price-value")!,
            ).fontSize,
          ),
        ]);
      expect(sizes[0]).toBeLessThan(sizes[1] * 0.6);
      if (choice === "included") {
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(notes.first()).toBeVisible();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(390);
        await page.screenshot({
          path: `/workspace/previews/pret-tva-${template}-mobil.png`,
        });
        await page.setViewportSize({ width: 1440, height: 1000 });
      }
    }
    await page.goto(`/vat-included-test-${template}-rent`);
    await expect(page.locator(".property-price-vat").first()).toHaveText(
      "TVA inclus",
    );
    await expect(
      page.locator(
        template === "panorama"
          ? ".atelier-price"
          : template === "minimal"
            ? ".heritage-hero-price dd"
            : ".estate-hero-price dd",
      ),
    ).toContainText("/ lună");
  });
}
