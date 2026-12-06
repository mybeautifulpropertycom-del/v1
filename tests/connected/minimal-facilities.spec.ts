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
        "/images/template-property/14-bedroom.webp",
        "/images/template-property/24-bathroom.webp",
        "/images/template-property/06-exterior.webp",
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
    const mainPhoto = section.locator(".property-details-image img");
    await expect(mainPhoto).toHaveAttribute("src", "/images/villa.jpg");

    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await section.scrollIntoViewIfNeeded();
      await expect(mainPhoto).toBeVisible();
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
                price.bottom <= details.top &&
                details.right <= facilities.left &&
                media.bottom <= facilities.top &&
                facilities.top - media.bottom <= 20
              : heading.bottom <= media.top &&
                media.bottom <= price.top &&
                price.bottom <= details.top &&
                details.bottom <= facilities.top,
          columns: items.filter((item) => item.top === items[0].top).length,
          pageFits: document.documentElement.scrollWidth <= innerWidth,
        };
      });
      expect(layout).toEqual({
        fits: true,
        layoutMatches: true,
        columns: width > 767 ? 3 : 2,
        pageFits: true,
      });
      const summary = section.locator(".heritage-details-summary");
      await expect(summary).toHaveCSS(
        "position",
        width >= 768 ? "sticky" : "static",
      );
      if (count === amenities.length && width === 1440) {
        const { inset, travel } = await summary.evaluate((el) => {
          const section = el.parentElement!;
          const inset = parseFloat(getComputedStyle(el).top);
          const padding = parseFloat(getComputedStyle(section).paddingTop);
          const sectionBox = section.getBoundingClientRect();
          const travel =
            sectionBox.height - el.getBoundingClientRect().height - padding;
          window.scrollTo({
            top: scrollY + sectionBox.top + padding + travel / 2 - inset,
            behavior: "instant",
          });
          return { inset, travel };
        });
        expect(travel).toBeGreaterThan(80);
        await expect
          .poll(async () => (await summary.boundingBox())!.y)
          .toBeCloseTo(inset, 0);
      }
      if ((count === 4 || count === 9) && width !== 320)
        await section.screenshot({
          path: `/tmp/minimal-facilities-${count}-${width}.png`,
        });
      if (count === 4) {
        const desktop = width >= 768;
        await expect(section.locator(".heritage-details-price dd")).toHaveCSS(
          "font-size",
          desktop ? "36px" : "25px",
        );
        await expect(panel.getByRole("heading")).toHaveText(
          "Facilități și dotări",
        );
        const thumbnails = section.getByRole("group", { name: "Miniaturi" });
        await expect(thumbnails).toHaveCSS("scrollbar-width", "none");
        await expect(thumbnails).toHaveCSS("overflow-x", "auto");
        await expect(thumbnails.getByRole("button")).toHaveCount(6);
        const photoCount = section.locator(".property-details-photo-count");
        await expect(photoCount).toHaveText("1 / 6");
        const next = section.getByRole("button", {
          name: "Fotografia următoare",
        });
        const previous = section.getByRole("button", {
          name: "Fotografia anterioară",
        });
        await expect(next).toHaveCSS("width", desktop ? "42px" : "36px");
        await expect(previous).toHaveCSS("width", desktop ? "42px" : "36px");
        await expect(section.locator(".property-details-expand")).toHaveCSS(
          "width",
          desktop ? "36px" : "32px",
        );
        await next.click();
        await expect(mainPhoto).toHaveAttribute("alt", /fotografia 2$/);
        await expect(photoCount).toHaveText("2 / 6");
        await previous.click();
        await previous.click();
        await expect(photoCount).toHaveText("6 / 6");
        await expect(
          thumbnails.getByRole("button", { name: "Afișează fotografia 6" }),
        ).toHaveAttribute("aria-current", "true");
        expect(
          await thumbnails.evaluate((rail) => rail.scrollLeft),
        ).toBeGreaterThan(0);
        await thumbnails
          .getByRole("button", { name: "Afișează fotografia 3" })
          .click();
        await expect(photoCount).toHaveText("3 / 6");
        await expect(mainPhoto).toHaveAttribute("src", "/images/kitchen.jpg");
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
        await thumbnails
          .getByRole("button", { name: "Afișează fotografia 1" })
          .click();
        const action = section.getByRole("button", {
          name: "Programează o vizionare",
          exact: true,
        });
        await expect(action).toHaveCount(1);
        await expect(action.locator("xpath=..")).toHaveClass(
          desktop ? /heritage-details-specs/ : /heritage-details-amenities/,
        );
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
  await expect(
    section.locator(".heritage-details-specs").getByRole("button", {
      name: "Programează o vizionare",
      exact: true,
    }),
  ).toBeVisible();
  expect(await section.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
});
