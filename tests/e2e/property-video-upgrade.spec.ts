import { test, expect } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`demo video offer opens the example without package selection at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/previzualizare/demo-villa");
    await page.locator(".estate-film-upgrade").click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Generează video" }),
    ).toBeVisible();
    await expect(dialog.locator("video")).toHaveAttribute(
      "src",
      "/videos/publication-video-example.mp4",
    );
    await expect(dialog.getByRole("radio")).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page.goto("/modele/editorial");
    await expect(page.locator(".estate-film-upgrade")).toHaveCount(0);
  });
}
