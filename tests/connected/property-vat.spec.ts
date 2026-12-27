import { test, expect } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";
import {
  applyPropertyStory,
  propertyStorySource,
} from "../../src/lib/property-story";
import { storyFixture } from "../story-fixture";

test("the simplified price saves the numeric amount without changing legacy data or regenerating the description", async ({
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
  state.property.website_copy!.vatIncluded = false;
  const description = state.property.website_copy!.description;
  let requests = 0;
  await page.route("**/api/property-story", (route) => {
    requests++;
    return route.fulfill({ status: 500 });
  });
  await page.goto(`/panou/proprietati/${id}`);
  await expect(
    page.getByRole("group", { name: "Prețul include TVA?" }),
  ).toHaveCount(0);
  const price = page.getByLabel("Preț cu TVA inclus", { exact: true });
  await price.fill("75000");
  const save = page.getByRole("button", {
    name: "Salvează modificările",
    exact: true,
  });
  await save.click();
  await expect.poll(() => state.property.price).toBe(75000);
  await expect(save).toBeEnabled();
  expect(state.property.website_copy?.vatIncluded).toBe(false);
  expect(state.property.website_copy?.description).toBe(description);
  await page.reload();
  await expect(price).toHaveValue("75.000 EUR");
  for (const width of [390, 320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await price.scrollIntoViewIfNeeded();
    if (width < 601) {
      const inputBox = (await price.boundingBox())!;
      const currencyBox = (await page
        .getByRole("combobox", { name: "Monedă", exact: true })
        .boundingBox())!;
      expect(Math.abs(inputBox.y - currencyBox.y)).toBeLessThanOrEqual(1);
      expect(currencyBox.x).toBeGreaterThan(inputBox.x + inputBox.width);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `/workspace/previews/simplified-price-editor-${width}.png`,
    });
  }
  await page.goto(`/previzualizare/${id}`);
  await expect(page.locator(".property-price-vat")).toHaveCount(0);
  await expect(
    page.locator(".property-presentation-price").first(),
  ).not.toContainText("TVA");
  expect(state.property.website_copy?.description).toBe(description);
  expect(requests).toBe(0);
});

for (const template of ["editorial", "minimal", "panorama"] as const) {
  test(`${template} shows sale and monthly rent labels without VAT for all legacy values`, async ({
    page,
  }) => {
    for (const choice of ["included", "excluded", "unspecified"]) {
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/vat-${choice}-test-${template}`);
        const price = page.locator(".property-presentation-price").first();
        await expect(price.locator(".property-price-caption")).toHaveText(
          "Preț de vânzare",
        );
        await expect(price).not.toContainText("TVA");
        await expect(page.locator(".property-price-vat")).toHaveCount(0);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
      }
    }
    await page.goto(`/vat-included-test-${template}-rent`);
    const price = page.locator(".property-presentation-price").first();
    await expect(price.locator(".property-price-caption")).toHaveText(
      "Chirie lunară",
    );
    await expect(price).toContainText("/ lună");
    await expect(price).not.toContainText("TVA");
    await page.screenshot({
      path: `/workspace/previews/simplified-price-${template}-mobile.png`,
    });
  });
}
