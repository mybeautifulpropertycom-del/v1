import { expect, test } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";

const amenities = [
  "Grădină privată",
  "Piscină",
  "Spa",
  "Terasă exterioară",
  "Bucătărie exterioară",
  "Loc de parcare",
  "WiFi",
  "Supraveghere video",
  "Alarmă",
  "Balcon",
  "Video Interfon",
  "Aer Condiționat",
  "Smart TV",
  "Centrală termică",
  "Panouri solare",
  "Bucătărie cu insulă",
  "Dressing",
  "Vedere spre oraș",
  "Vedere spre mare",
  "Lift",
  "Șemineu",
];

for (const count of [3, 4, 9, amenities.length]) {
  test(`Minimal facilities fit short and long lists (${count}) on desktop and phones`, async ({
    page,
  }) => {
    await workspace(page, {
      template: "minimal",
      amenities: amenities.slice(0, count),
      images: [
        "/images/villa.jpg",
        "/images/interior.jpg",
        "/images/kitchen.jpg",
      ],
    });
    await page.route("**/api/property-story", (route) => route.abort());
    await page.route("**/_next/image?**", (route) =>
      route.fulfill({
        path: "public/images/villa.jpg",
        contentType: "image/jpeg",
      }),
    );
    await page.goto(`/previzualizare/${id}`);
    const section = page.locator(".heritage-details");
    const panel = section.locator(".heritage-details-amenities");
    await expect(section.locator("li")).toHaveText(amenities.slice(0, count));
    await expect(section.locator("li svg, p")).toHaveCount(0);
    const galleryPhoto = page.locator(".heritage-photo-grid img").nth(2);
    await expect(galleryPhoto).toHaveAttribute("src", "/images/kitchen.jpg");
    await expect(section.locator("img")).toHaveAttribute(
      "src",
      "/images/kitchen.jpg",
    );

    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await section.scrollIntoViewIfNeeded();
      await expect(section.locator("img")).toBeVisible();
      const layout = await section.evaluate((el) => {
        const bounds = (selector: string) =>
          el.querySelector(selector)!.getBoundingClientRect();
        const heading = bounds(".heritage-details-copy");
        const media = bounds(".heritage-details-media");
        const price = bounds(".heritage-details-price");
        const details = bounds(".heritage-details-specs");
        const facilities = bounds(".heritage-details-amenities");
        const items = [
          ...el.querySelectorAll(".heritage-details-amenities li"),
        ].map((item) => item.getBoundingClientRect());
        return {
          fits:
            el.scrollWidth <= el.clientWidth &&
            items.every(
              (item) =>
                item.left >= facilities.left &&
                item.right <= facilities.right &&
                item.bottom <= facilities.bottom,
            ),
          layoutMatches:
            innerWidth > 767
              ? media.left >= price.right &&
                heading.bottom <= price.top &&
                media.bottom <= details.top &&
                details.right <= facilities.left &&
                details.top === facilities.top
              : heading.bottom <= media.top &&
                media.bottom <= price.top &&
                price.bottom <= details.top &&
                details.bottom <= facilities.top,
          twoColumns:
            items[0].top === items[1].top &&
            items[0].right < items[1].left &&
            items[2].left === items[0].left &&
            items[2].top > items[0].bottom,
          pageFits: document.documentElement.scrollWidth <= innerWidth,
        };
      });
      expect(layout).toEqual({
        fits: true,
        layoutMatches: true,
        twoColumns: true,
        pageFits: true,
      });
      if ((count === 4 || count === 9) && width !== 320)
        await section.screenshot({
          path: `/tmp/minimal-facilities-${count}-${width}.png`,
        });
      if (count === 4) {
        await expect(panel.getByRole("heading")).toHaveText(
          "Facilități și dotări",
        );
        await section
          .getByRole("button", { name: "Deschide galeria foto a proprietății" })
          .click();
        const gallery = page.getByRole("dialog", {
          name: "Galeria foto a proprietății",
        });
        await expect(gallery.locator("[data-current-photo]")).toHaveAttribute(
          "alt",
          /fotografia 3$/,
        );
        await page.keyboard.press("Escape");
        const action = section.getByRole("button", {
          name: "Programează o vizionare",
          exact: true,
        });
        expect(
          await action.evaluate(
            (el) =>
              el.getBoundingClientRect().top >=
              el.previousElementSibling!.getBoundingClientRect().bottom,
          ),
        ).toBe(true);
        await action.click();
        const dialog = page.getByRole("dialog", { name: /Să ne întâlnim/ });
        await expect(dialog).toBeVisible();
        await dialog
          .getByRole("button", { name: "Închide cererea de vizionare" })
          .click();
        await expect(dialog).toHaveCount(0);
      }
    }
  });
}

test("Minimal keeps a readable facilities panel when photographs and amenities are missing", async ({
  page,
}) => {
  await workspace(page, { template: "minimal", amenities: [], images: [] });
  await page.route("**/api/property-story", (route) => route.abort());
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`/previzualizare/${id}`);
  const section = page.locator(".heritage-details");
  await section.scrollIntoViewIfNeeded();
  await expect(
    section.getByRole("heading", { name: /O locuință potrivită/ }),
  ).toBeVisible();
  await expect(section.locator("li")).toHaveCount(0);
  await expect(section.locator(".heritage-property-details > div")).toHaveCount(
    5,
  );
  await expect(section.locator(".heritage-details-price dt")).toHaveText(
    "Preț solicitat",
  );
  await expect(section.locator("img, li svg, p")).toHaveCount(0);
  expect(await section.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
});
