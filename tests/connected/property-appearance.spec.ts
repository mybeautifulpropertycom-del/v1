import { expect, test } from "@playwright/test";
import { demoWorkspace } from "../../src/lib/demo";
import { applyFallbackPropertyStory } from "../../src/lib/property-story";
import { id, workspace } from "./workspace-fixture";

test("the editor previews and saves the color scheme independently of the property copy", async ({
  page,
}) => {
  const image = "/images/villa.jpg";
  const seed = applyFallbackPropertyStory({
    ...demoWorkspace().properties[1],
    images: [image],
  });
  const state = await workspace(page, {
    template: "panorama",
    status: "published",
    images: [image],
    website_copy: seed.website_copy,
  });
  const toolbar = page.locator(".inline-edit-toolbar");
  const scheme = toolbar.getByRole("group", { name: "Aspectul prezentării" });
  const site = page.locator(".estate-website");
  await page.goto(`/previzualizare/${id}`);
  await expect(scheme).toBeVisible();
  await expect(scheme.getByRole("button", { name: "Alb" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await scheme.getByRole("button", { name: "Negru" }).click();
  await expect(site).toHaveAttribute("data-property-color", "dark");
  expect(state.property.website_copy?.colorScheme).toBeUndefined();
  await toolbar.getByRole("button", { name: "Salvează site-ul" }).click();
  await expect
    .poll(() => state.property.website_copy?.colorScheme)
    .toBe("dark");
  expect(state.property.website_copy?.content).toEqual(
    seed.website_copy?.content,
  );

  await page.reload();
  await expect(site).toHaveAttribute("data-property-color", "dark");
  await expect(scheme.getByRole("button", { name: "Negru" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await scheme.getByRole("button", { name: "Alb" }).click();
  await expect(site).not.toHaveAttribute("data-property-color", "dark");
  await toolbar.getByRole("button", { name: "Salvează site-ul" }).click();
  await expect
    .poll(() => state.property.website_copy?.colorScheme)
    .toBe("light");
  await page.reload();
  await expect(site).not.toHaveAttribute("data-property-color", "dark");
});

test("an older presentation can save its appearance while automated copy is unavailable", async ({
  page,
}) => {
  const state = await workspace(page, {
    status: "published",
    images: ["/images/villa.jpg"],
  });
  let requests = 0;
  await page.route("**/api/property-story", (route) => {
    requests++;
    return route.fulfill({
      status: 503,
      json: { error: "Textele automate sunt indisponibile." },
    });
  });
  await page.goto(`/previzualizare/${id}`);
  await expect(page.locator(".inline-edit-error")).toContainText(
    "Textele automate sunt indisponibile.",
  );
  const toolbar = page.locator(".inline-edit-toolbar");
  await toolbar.getByRole("button", { name: "Negru" }).click();
  await toolbar.getByRole("button", { name: "Salvează site-ul" }).click();
  await expect
    .poll(() => state.property.website_copy?.colorScheme)
    .toBe("dark");
  expect(requests).toBe(1);
});

for (const template of ["editorial", "minimal", "panorama"] as const) {
  test(`${template} displays the saved dark palette on its published page`, async ({
    page,
  }) => {
    const hero = page.locator(
      template === "editorial"
        ? ".estate-hero"
        : template === "minimal"
          ? ".heritage-hero-stage"
          : ".atelier-website",
    );
    const footer = page.locator(".estate-footer");
    const footerBrand = footer.locator(".footer-brand-name strong");
    const footerLogo = footer.locator('img[src="/icon.svg"]');
    const paint = (node: Element) => getComputedStyle(node).backgroundColor;
    await page.goto(`/photos-test-${template}`);
    const lightHero = await hero.evaluate(paint);
    const lightFooter = await footer.evaluate(paint);

    await page.goto(`/dark-test-${template}`);
    await expect(page.locator(".estate-content")).toHaveCSS(
      "background-color",
      "rgb(21, 26, 23)",
    );
    await expect(page.locator(".mortgage-controls")).toHaveCSS(
      "background-color",
      "rgb(32, 40, 35)",
    );
    await expect(footer).toHaveCSS("background-color", "rgb(32, 40, 35)");
    await expect(footerBrand).toHaveCSS("color", "rgb(255, 255, 255)");
    if (template === "panorama") {
      expect(await hero.evaluate(paint)).not.toBe(lightHero);
    } else {
      expect(lightHero).not.toBe("rgb(17, 17, 17)");
      const cover = hero.locator(
        template === "editorial"
          ? ".estate-hero-background"
          : ".heritage-cover",
      );
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(hero).toHaveCSS("background-color", "rgb(17, 17, 17)");
        const overlay = await cover.evaluate(
          (node) => getComputedStyle(node, "::after").backgroundImage,
        );
        expect(overlay).toContain("rgba(17, 17, 17,");
      }
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await expect(footerBrand).toBeHidden();
    await expect(footer.locator(".footer-brand-credit")).toBeHidden();
    await expect(footerLogo).toHaveCount(1);
    await expect(footerLogo).toBeVisible();
    await expect(footerLogo).toHaveCSS("height", "28px");
    if (template !== "panorama") {
      await expect(footer).toHaveCSS("background-color", lightFooter);
    }
  });
}
