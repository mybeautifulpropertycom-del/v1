import { expect, test } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";
import { demoWorkspace } from "../../src/lib/demo";
import { formatPrice } from "../../src/lib/model";
import { propertyStorySource } from "../../src/lib/property-story";
import { storyFixture } from "../story-fixture";

for (const source of ["saved", "sample", "published"] as const) {
  test(`Minimal hero uses ${source} property data, selects photos and opens viewing on desktop and phones`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const state = await workspace(page, {
      template: "minimal",
      title: "O locuință superbă",
      location: "Bulevardul Unirii 15, 040102 București",
      price: 250000,
      bedrooms: 14,
      bathrooms: 3,
      area: 144,
      area_unit: "sqm",
      images: [
        "/images/bedroom.jpg",
        "/images/interior.jpg",
        "/images/kitchen.jpg",
      ],
    });
    await page.route("**/api/property-story", (route) => route.abort());
    await page.route("**/_next/image?**", (route) =>
      route.fulfill({
        path: "public/images/bedroom.jpg",
        contentType: "image/jpeg",
      }),
    );
    const expected =
      source === "saved"
        ? state.property
        : {
            ...demoWorkspace().properties[0],
            price: source === "published" ? 1500 : 850000,
          };
    await page.goto(
      source === "saved"
        ? `/previzualizare/${id}`
        : source === "sample"
          ? "/modele/minimal"
          : "/p/sale-price-test-minimal-house",
    );
    const stage = page.locator(".heritage-hero-stage");
    const summary = stage.locator(".heritage-hero-summary");
    await expect(stage.getByRole("heading", { level: 1 })).toHaveText(
      expected.title,
    );
    await expect(
      stage.locator(".heritage-facts > div:first-child dd"),
    ).toHaveText(formatPrice(expected));
    await expect(stage.getByRole("heading", { level: 1 })).toHaveCSS(
      "font-family",
      /Nunito Sans Variable/,
    );
    await expect(stage.locator(".heritage-nav")).toBeVisible();
    await expect(stage.locator(".heritage-hero-address > svg")).toBeVisible();
    await expect(
      stage.getByText(/^Casă de vânzare$|Tur virtual|Vezi (toate )?cele/),
    ).toHaveCount(0);
    const thumbnails = stage.getByRole("group", {
      name: "Fotografii din prezentare",
    });
    await expect(thumbnails.getByRole("button")).toHaveCount(
      source === "sample" ? 5 : expected.images.length,
    );
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [
      [1440, 900],
      [1024, 600],
      [768, 800],
      [390, 844],
      [375, 667],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height });
      const layout = await stage.evaluate((el) => {
        const bounds = (selector: string) =>
          el.querySelector(selector)!.getBoundingClientRect();
        const hero = bounds(".heritage-hero");
        const summary = bounds(".heritage-hero-summary");
        const heading = bounds("h1");
        const address = bounds(".heritage-hero-address");
        const rail = bounds(".heritage-hero-thumbnails");
        const price = bounds(".heritage-hero-price");
        const facts = bounds(".heritage-facts > div:nth-child(2)");
        const photos = Array.from(
          el.querySelectorAll(".heritage-hero-thumbnails button"),
          (button) => button.getBoundingClientRect(),
        );
        const rowCount = new Set(photos.map((photo) => photo.top)).size;
        return {
          pageFits: document.documentElement.scrollWidth <= innerWidth,
          heroFillsScreen:
            el.getBoundingClientRect().height >= innerHeight - 44,
          summaryFits:
            summary.bottom <= hero.bottom && summary.top >= address.bottom,
          railBelow: rail.top >= summary.bottom,
          railFillsWidth: rail.width >= 0.88 * innerWidth,
          photoRowsFit:
            rowCount === (innerWidth < 768 && photos.length > 3 ? 2 : 1),
          factsAbovePrice: facts.bottom <= price.top,
          textInside: heading.top >= hero.top && address.top >= heading.bottom,
        };
      });
      expect(layout, `${width} × ${height}`).toEqual({
        pageFits: true,
        heroFillsScreen: true,
        summaryFits: true,
        railBelow: true,
        railFillsWidth: true,
        photoRowsFit: true,
        factsAbovePrice: true,
        textInside: true,
      });
      if (source !== "saved") {
        for (const thumbnail of await thumbnails.getByRole("button").all())
          await expect(thumbnail, `${width} × ${height}`).toBeInViewport({
            ratio: 0.99,
          });
      }
      if (source === "saved" && [1440, 390].includes(width))
        await stage.screenshot({ path: `/tmp/minimal-hero-${width}.png` });
    }
    const photos = stage.locator(".heritage-cover img");
    const current = stage.locator(".heritage-cover [data-current-hero-photo]");
    await expect(photos).toHaveCount(1);
    await expect(thumbnails.getByRole("button").first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const second = thumbnails.getByRole("button").nth(1);
    await second.click();
    await expect(current).toHaveAttribute("data-hero-photo-index", "1");
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await summary
      .getByRole("button", { name: "Programează o vizionare", exact: true })
      .click();
    const viewing = page.getByRole("dialog", { name: /Să ne întâlnim/ });
    await expect(viewing).toBeVisible();
    await expect(viewing.getByLabel("Nume complet")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(viewing).toHaveCount(0);
    if (source === "saved") {
      await page.route("**/api/property-story", (route) =>
        route.fulfill({
          json: {
            draft: storyFixture(state.property),
            source: propertyStorySource(state.property),
          },
        }),
      );
      await page.getByRole("button", { name: "Editează pe pagină" }).click();
      const title = stage.getByRole("textbox", {
        name: "Editează titlul proprietății",
      });
      await title.fill("Casa cu ferestre spre grădină");
      await title.press("Tab");
      const address = stage.getByRole("textbox", {
        name: "Editează adresa proprietății",
      });
      await address.fill("Strada Grădinii 12, București");
      await address.press("Tab");
      await page
        .getByRole("button", { name: "Salvează site-ul", exact: true })
        .click();
      await expect(page.getByRole("status")).toContainText(
        "Modificările site-ului au fost salvate.",
      );
      await page.reload();
      await expect(stage.getByRole("heading", { level: 1 })).toHaveText(
        "Casa cu ferestre spre grădină",
      );
      await expect(stage.locator(".heritage-hero-address")).toHaveText(
        "Strada Grădinii 12, București",
      );
    }
  });
}

test("Minimal hero handles long property data and an empty gallery without hiding the viewing action", async ({
  page,
}) => {
  await workspace(page, {
    template: "minimal",
    transaction: "rent",
    price: 12500,
    currency: "EUR",
    title:
      "Apartament luminos cu terasă generoasă și priveliște panoramică în apropierea centrului orașului",
    location:
      "Strada Regele Ferdinand 123, Centrul Vechi, Cluj-Napoca, județul Cluj, România",
    images: [],
    bedrooms: 1,
    bathrooms: 1,
  });
  await page.route("**/api/property-story", (route) => route.abort());
  await page.goto(`/previzualizare/${id}`);
  const stage = page.locator(".heritage-hero-stage");
  await expect(stage.locator(".heritage-hero-thumbnails")).toHaveCount(0);
  await expect(stage.locator(".heritage-facts")).toContainText("/ lună");
  await expect(stage.locator(".heritage-facts")).toContainText("1 dormitor");
  await expect(stage.locator(".heritage-facts")).toContainText("1 baie");
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await stage.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await stage
      .locator(".heritage-hero-summary")
      .getByRole("button", { name: "Programează o vizionare", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: /Să ne întâlnim/ }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
});

test("Minimal moves the thumbnail with the hero after the next photo decodes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  let releaseNext!: () => void;
  const nextPhoto = new Promise<void>((resolve) => {
    releaseNext = resolve;
  });
  const fullSizeRequests: string[] = [];
  await page.route("**/_next/image?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const source = params.get("url");
    if (source && Number(params.get("w")) >= 480) {
      fullSizeRequests.push(source);
      if (source.endsWith("03-exterior.webp")) await nextPhoto;
    }
    await route.fulfill({
      path: "public/images/villa.jpg",
      contentType: "image/jpeg",
    });
  });
  try {
    await page.goto("/modele/minimal");
    const cover = page.locator(".heritage-cover");
    const current = cover.locator("[data-current-hero-photo]");
    const thumbnails = page.getByRole("group", {
      name: "Fotografii din prezentare",
    });
    const active = thumbnails.locator("button[data-current]");
    await expect(cover.locator("img")).toHaveCount(1);
    await expect(active).toHaveAccessibleName("Deschide galeria la fotografia 1");
    expect(fullSizeRequests).not.toContain(
      "/images/template-property/03-exterior.webp",
    );
    await page.clock.runFor(250);
    await page.clock.fastForward(4300);
    await expect(cover.locator("img")).toHaveCount(2);
    await expect
      .poll(() =>
        fullSizeRequests.includes("/images/template-property/03-exterior.webp"),
      )
      .toBe(true);
    await expect(current).toHaveAttribute("data-hero-photo-index", "0");
    await expect(active).toHaveAccessibleName("Deschide galeria la fotografia 1");
    releaseNext();
    await expect(current).toHaveAttribute("data-hero-photo-index", "1");
    await expect(active).toHaveAccessibleName("Deschide galeria la fotografia 2");
    await expect(current).toHaveCSS("transition-duration", "1.8s");
    for (const index of [2, 3, 4]) {
      await page.clock.fastForward(8000);
      await expect(current).toHaveAttribute(
        "data-hero-photo-index",
        String(index),
      );
      await expect(active).toHaveAccessibleName(
        `Deschide galeria la fotografia ${index + 1}`,
      );
    }
    await expect(active).toBeInViewport({ ratio: 0.99 });
    expect(await page.evaluate(() => scrollY)).toBe(0);
  } finally {
    releaseNext();
  }
});
