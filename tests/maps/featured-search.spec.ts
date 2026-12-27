import { expect, test } from "@playwright/test";
import { mockGoogleMaps } from "../fixtures/google-maps-browser";

for (const width of [1440, 390, 320]) {
  test(`featured skin and verification badges fit platform results at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockGoogleMaps(page);
    await page.goto("/cauta/de-vanzare/apartamente/test-promovare");
    await expect(page.locator(".discovery-verified-badge")).toHaveCount(7);
    await expect(page.locator(".discovery-recommended-badge")).toHaveCount(0);
    await expect(page.locator(".discovery-listing.is-featured")).toHaveCount(5);
    for (let index = 0; index < 5; index++)
      await expect(page.locator(".discovery-listing").nth(index)).toHaveClass(
        /is-featured/,
      );
    await expect(page.locator(".discovery-listing").nth(5)).not.toHaveClass(
      /is-featured/,
    );
    const photo = await page
      .locator(".discovery-listing-image")
      .first()
      .boundingBox();
    const verified = await page
      .locator(".discovery-verified-badge")
      .first()
      .boundingBox();
    expect(photo).not.toBeNull();
    expect(verified).not.toBeNull();
    for (const badge of [verified!]) {
      expect(badge.x).toBeGreaterThan(photo!.x);
      expect(badge.x + badge.width).toBeLessThan(photo!.x + photo!.width);
      expect(badge.y).toBeGreaterThan(photo!.y + photo!.height / 2);
      expect(badge.y + badge.height).toBeLessThan(photo!.y + photo!.height);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `/workspace/previews/featured-results-${width}.png`,
    });
    await page.goto("/agentie-imobiliara/agentia-verde");
    await expect(page.locator(".discovery-recommended-badge")).toHaveCount(0);
    await expect(page.locator(".discovery-listings h2")).toHaveText([
      "Casa managerului",
      "Apartamentul agentului",
    ]);
  });
}
