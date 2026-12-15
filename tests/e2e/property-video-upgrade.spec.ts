import { test, expect } from "@playwright/test";

test("photo publication offers video in private preview and preselects it in the existing editor", async ({
  page,
}) => {
  await page.goto("/previzualizare/demo-villa");
  const offer = page.getByRole("link", {
    name: "Publică cu video",
    exact: true,
  });
  await expect(offer).toHaveAttribute(
    "href",
    "/panou/proprietati/demo-villa?package=video#pachet-publicare",
  );
  await offer.click();
  await expect(
    page.getByLabel("Titlul proprietății", { exact: true }),
  ).toHaveValue("Vila cu grădină");
  await expect(
    page.locator('input[name="publication-package"][value="video"]'),
  ).toBeChecked();
  await page
    .locator('input[name="publication-package"][value="photos"]')
    .check();
  await page
    .locator(".editor-film-offer")
    .getByRole("button", { name: "Publică cu video", exact: true })
    .click();
  await expect(
    page.locator('input[name="publication-package"][value="video"]'),
  ).toBeChecked();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the film offer fits a phone and does not appear on demonstration pages or draft offers", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/panou/proprietati/demo-villa");
  const section = page.locator(".editor-film-offer");
  await expect(section).toBeVisible();
  await section.scrollIntoViewIfNeeded();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(
    section.getByRole("button", { name: "Publică cu video", exact: true }),
  ).toBeVisible();
  await page.goto("/modele/editorial");
  await expect(
    page.getByRole("link", { name: "Publică cu video", exact: true }),
  ).toHaveCount(0);
  await page.goto("/panou/proprietati/demo-penthouse");
  await expect(page.locator(".editor-film-offer")).toHaveCount(0);
});

test("the video offer saves inline edits before opening the package selection", async ({
  page,
}) => {
  await page.goto("/previzualizare/demo-villa");
  await page.getByRole("button", { name: "Editează pe pagină" }).click();
  const title = page.getByRole("textbox", {
    name: "Editează titlul proprietății",
  });
  await title.fill("Casa mea cu grădină");
  await title.press("Tab");
  await page
    .getByRole("button", { name: "Publică cu video", exact: true })
    .click();
  await expect(
    page.getByLabel("Titlul proprietății", { exact: true }),
  ).toHaveValue("Casa mea cu grădină");
  await expect(
    page.locator('input[name="publication-package"][value="video"]'),
  ).toBeChecked();
});
