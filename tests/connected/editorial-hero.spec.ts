import { expect, test } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";
import { formatPrice } from "../../src/lib/model";
import { propertyStorySource } from "../../src/lib/property-story";
import { storyFixture } from "../story-fixture";

test("Editorial fades between four photos with a shorter first interval and no extra hero requests during page load", async ({
  page,
}) => {
  await page.clock.install();
  const cover = "/images/template-property/01-exterior.webp";
  const garden = "/images/template-property/08-exterior.webp";
  const living = "/images/template-property/34-living.webp";
  const bedroom = "/images/template-property/14-bedroom.webp";
  const heroRequests: string[] = [];
  let releaseCover!: () => void;
  let releaseGarden!: () => void;
  const coverResponse = new Promise<void>((resolve) => {
    releaseCover = resolve;
  });
  const gardenResponse = new Promise<void>((resolve) => {
    releaseGarden = resolve;
  });
  await page.route("**/_next/image?**", async (route) => {
    const url = new URL(route.request().url());
    const photo = url.searchParams.get("url");
    if (photo && Number(url.searchParams.get("w")) >= 1440) {
      heroRequests.push(photo);
      if (photo === cover) await coverResponse;
      if (photo === garden) await gardenResponse;
    }
    await route.fulfill({
      path: "public/images/villa.jpg",
      contentType: "image/jpeg",
    });
  });
  const photos = page.locator(".estate-hero-background > img");
  const current = page.locator(
    ".estate-hero-background > [data-current-hero-photo]",
  );
  try {
    await page.goto("/modele/editorial", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("button", {
        name: /(?:Pune pe pauză|Reia) prezentarea fotografiilor/,
      }),
    ).toHaveCount(0);
    await page.clock.runFor(250);
    await page.clock.fastForward(15_000);
    await expect(photos).toHaveCount(1);
    await expect(current).toHaveAttribute("src", cover);
    await expect(current).toHaveAttribute("fetchpriority", "high");
    expect(heroRequests).toEqual([cover]);

    releaseCover();
    await page.waitForLoadState("load");
    await page.clock.runFor(250);
    await page.clock.fastForward(2_900);
    await expect(photos).toHaveCount(1);
    await page.clock.fastForward(1_100);
    await expect(photos).toHaveCount(2);
    await expect(photos.nth(1)).toHaveAttribute("fetchpriority", "low");
    await expect(current).toHaveAttribute("src", cover);
    releaseGarden();
    await expect(current).toHaveAttribute("src", garden);
    await expect(current).toHaveCSS("transition-property", "opacity");
    await expect(current).toHaveCSS("transition-duration", "1.8s");
    await expect(current).toHaveCSS("opacity", "1");

    await page.clock.fastForward(3_000);
    await expect(photos).toHaveCount(2);
    await expect(current).toHaveAttribute("src", garden);
    await page.clock.fastForward(5_000);
    await expect(current).toHaveAttribute("src", living);
    await expect(photos).toHaveCount(3);

    await page.clock.fastForward(8_000);
    await expect(current).toHaveAttribute("src", bedroom);
    await expect(photos).toHaveCount(4);
    expect(heroRequests).toEqual([cover, garden, living, bedroom]);

    await page.clock.fastForward(8_000);
    await expect(current).toHaveAttribute("src", cover);
    await page.clock.fastForward(5_000);
    await expect(current).toHaveAttribute("src", cover);
    await expect(photos).toHaveCount(4);
  } finally {
    releaseCover();
    releaseGarden();
  }
});

test("Editorial listings keep the cover and vary the other three shots independently of gallery order", async ({
  page,
}) => {
  const cover = "/images/template-property/01-exterior.webp";
  const hall = "/images/template-property/38-living.webp";
  const kitchen = "/images/template-property/27-kitchen.webp";
  const bedroom = "/images/template-property/13-bedroom.webp";
  const garden = "/images/template-property/08-exterior.webp";
  await workspace(page, {
    template: "editorial",
    images: [cover, hall, kitchen, bedroom, garden, bedroom],
  });
  await page.addInitScript(() => {
    const seed = Number(new URL(location.href).searchParams.get("hero-seed"));
    Math.random = () => seed;
  });
  await page.clock.install();
  await page.route("**/_next/image?**", (route) =>
    route.fulfill({
      path: "public/images/villa.jpg",
      contentType: "image/jpeg",
    }),
  );
  const photos = page.locator(".estate-hero-background > img");
  const current = page.locator(
    ".estate-hero-background > [data-current-hero-photo]",
  );
  for (const [seed, second, third, fourth] of [
    [0, kitchen, hall, garden],
    [0.99, garden, bedroom, kitchen],
  ] as const) {
    await page.goto(`/previzualizare/${id}?hero-seed=${seed}`);
    await expect(photos).toHaveCount(1);
    await expect(current).toHaveAttribute("src", cover);
    await page.clock.runFor(250);
    await page.clock.fastForward(4_500);
    await expect(current).toHaveAttribute("src", second);
    await page.clock.fastForward(8_000);
    await expect(current).toHaveAttribute("src", third);
    await page.clock.fastForward(8_000);
    await expect(current).toHaveAttribute("src", fourth);
    await expect(photos).toHaveCount(4);
    const originalGallery = page.locator(".estate-gallery-grid img");
    await expect(originalGallery.nth(1)).toHaveAttribute("src", hall);
    await expect(originalGallery.nth(2)).toHaveAttribute("src", kitchen);
  }
});

test("Editorial keeps just the cover in the hero for reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await page.route("**/_next/image?**", (route) =>
    route.fulfill({
      path: "public/images/villa.jpg",
      contentType: "image/jpeg",
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/modele/editorial");
  await page.clock.fastForward(25_000);
  await expect(page.locator(".estate-hero-background > img")).toHaveCount(1);
});

for (const url of ["/modele/editorial", "/p/rent-price-test-editorial-house"]) {
  test(`Editorial viewing action remains accessible on phones at ${url}`, async ({
    page,
  }) => {
    await page.route("**/_next/image?**", (route) =>
      route.fulfill({
        path: "public/images/villa.jpg",
        contentType: "image/jpeg",
      }),
    );
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 375, height: 667 },
      { width: 320, height: 568 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready);
      await expect(
        page.getByRole("button", {
          name: /(?:Pune pe pauză|Reia) prezentarea fotografiilor/,
        }),
      ).toHaveCount(0);
      const action = page
        .locator(".estate-hero-actions")
        .getByRole("button", { name: "Programează o vizionare", exact: true });
      // The taller hero fits a regular phone screen. Shorter screens,
      // especially with the model's preview bar, use normal scrolling.
      if (
        viewport.height >= 844 ||
        (url.startsWith("/p/") && viewport.height >= 667)
      ) {
        await expect(action).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => scrollY)).toBe(0);
      } else {
        await action.evaluate((element) =>
          element.scrollIntoView({ block: "center", behavior: "instant" }),
        );
        await expect(action).toBeInViewport({ ratio: 1 });
      }
      await action.click();
      await expect(
        page.getByRole("dialog", { name: /Să ne întâlnim/ }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    }
  });
}

for (const source of ["saved", "sample", "published"] as const) {
  test(`Editorial hero works with ${source} listings on desktop and phones`, async ({
    page,
  }) => {
    const state = await workspace(
      page,
      {
        template: "editorial",
        title: "Vila cu grădină",
        location: "București",
        price: 485000,
        bedrooms: 4,
        bathrooms: 3,
        area: 240,
        images: [
          "/images/villa.jpg",
          "/images/interior.jpg",
          "/images/kitchen.jpg",
        ],
      },
      [],
      false,
      source === "saved" ? "owner" : "agent",
    );
    await page.route("**/api/property-story", (route) => route.abort());
    await page.route("**/_next/image?**", (route) =>
      route.fulfill({
        path: "public/images/villa.jpg",
        contentType: "image/jpeg",
      }),
    );
    await page.goto(
      source === "saved"
        ? `/previzualizare/${id}`
        : source === "sample"
          ? "/modele/editorial"
          : "/p/rent-price-test-editorial-house",
    );
    const hero = page.locator(".estate-hero");
    const header = hero.locator(".estate-nav");
    const menu = header.getByRole("navigation", {
      name: "Navigarea proprietății",
    });
    const call = header.locator(".estate-nav-call");
    const contactPhone = await page
      .locator("#contact .estate-agent-links a[href^='tel:']")
      .getAttribute("href");
    expect(contactPhone).toMatch(/^tel:\+?\d+$/);
    const photos = hero.getByRole("button", {
      name: "Vezi fotografiile",
      exact: true,
    });
    const expectedPrice =
      source === "saved"
        ? formatPrice(state.property)
        : source === "sample"
          ? "850.000 EUR"
          : "1.500 EUR / lună";
    await expect(hero.locator(".estate-hero-price dd")).toHaveText(
      expectedPrice,
    );
    await expect(hero.locator(".estate-facts svg")).toHaveCount(0);
    const cover = hero.locator(
      ".estate-hero-background > img[fetchpriority='high']",
    );
    if (source === "sample")
      await expect(cover).toHaveAttribute(
        "src",
        "/images/template-property/01-exterior.webp",
      );
    const priceCaption = hero.locator(".estate-hero-price dt");
    for (const width of [1440, 1080, 900, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(priceCaption).toBeVisible();
      await expect(priceCaption).toHaveText(
        source === "published"
          ? "Chirie lunară"
          : source === "sample" && width < 900
            ? "Date exemplificative"
            : "Preț de vânzare",
        { useInnerText: true },
      );
      if (width >= 900) {
        for (const selector of [
          "h1",
          ".estate-wordmark",
          ".estate-location",
          ".estate-hero-price dd",
        ]) {
          await expect(hero.locator(selector)).toHaveCSS(
            "font-family",
            /Nunito Sans Variable/,
          );
        }
        if (source === "sample") {
          expect((await header.boundingBox())!.height).toBeLessThanOrEqual(64);
          const viewingButton = header.getByRole("button", {
            name: "Programează o vizionare",
            exact: true,
          });
          const buttonBounds = (await viewingButton.boundingBox())!;
          expect(buttonBounds.width).toBeGreaterThanOrEqual(170);
          expect(buttonBounds.height).toBeGreaterThanOrEqual(36);
          const buttonTextSize = await viewingButton.evaluate((element) =>
            parseFloat(getComputedStyle(element).fontSize),
          );
          const menuTextSize = await menu
            .getByRole("link")
            .first()
            .evaluate((element) =>
              parseFloat(getComputedStyle(element).fontSize),
            );
          expect(buttonTextSize).toBeLessThan(menuTextSize);
          const priceSize = await hero
            .locator(".estate-hero-price dd")
            .evaluate((element) =>
              parseFloat(getComputedStyle(element).fontSize),
            );
          expect(priceSize).toBeLessThanOrEqual(27);
        }
        await expect(hero).toHaveCSS("border-top-left-radius", "0px");
        await expect(hero).toHaveCSS("border-top-right-radius", "0px");
        await expect(hero).toHaveCSS("border-bottom-left-radius", "0px");
        await expect(hero).toHaveCSS("border-bottom-right-radius", "0px");
        await expect(hero).toHaveCSS("border-top-width", "0px");
        expect(
          await cover.evaluate((element) => {
            const { left, right, top } = element.getBoundingClientRect();
            const heroTop = element
              .closest(".estate-hero")
              ?.getBoundingClientRect().top;
            return (
              left === 0 &&
              right === document.documentElement.clientWidth &&
              top === heroTop
            );
          }),
        ).toBe(true);
        if (source === "published")
          expect(
            await hero.evaluate(
              (element) => element.getBoundingClientRect().top + window.scrollY,
            ),
          ).toBe(0);
        await expect(cover).toHaveCSS("object-position", "50% 0%");
        await expect(header).toHaveCSS("background-image", /linear-gradient/);
        await expect(hero.locator(".estate-hero-bottom")).toHaveCSS(
          "backdrop-filter",
          "blur(5px)",
        );
      } else {
        await expect(hero).toHaveCSS("border-top-width", "0px");
        await expect(cover).toHaveCSS("object-position", "50% 50%");
      }
      expect(
        await hero.evaluate((el) => {
          const hero = el.getBoundingClientRect();
          return (
            el.scrollWidth <= el.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth &&
            [
              ...el.querySelectorAll(
                ".estate-nav, h1, .estate-location, .estate-facts, .estate-hero-actions, .estate-photo-count",
              ),
            ].every((node) => {
              const rect = node.getBoundingClientRect();
              return (
                rect.top >= hero.top &&
                rect.bottom <= hero.bottom + 1 &&
                rect.left >= hero.left &&
                rect.right <= hero.right
              );
            })
          );
        }),
      ).toBe(true);
      if (width < 900) {
        await expect(menu).toBeHidden();
        await expect(call).toBeVisible();
        await expect(call).toHaveAttribute("href", contactPhone!);
        await expect(call).toHaveAccessibleName(
          source === "saved" ? "Apelează proprietarul" : "Apelează agentul",
        );
        await expect(
          header.getByRole("button", { name: "Deschide meniul" }),
        ).toHaveCount(0);
        if (width <= 680) {
          const heroTitleSize = await hero
            .locator("h1")
            .evaluate((heading) =>
              parseFloat(getComputedStyle(heading).fontSize),
            );
          const descriptionTitleSize = await page
            .locator("#estate-details-title")
            .evaluate((heading) =>
              parseFloat(getComputedStyle(heading).fontSize),
            );
          expect(descriptionTitleSize).toBeCloseTo(heroTitleSize - 2, 1);
        }
      } else {
        await expect(menu).toBeVisible();
        await expect(call).toBeHidden();
      }
      await photos.click();
      const gallery = page.getByRole("dialog", {
        name: "Galeria foto a proprietății",
      });
      await expect(gallery).toBeVisible();
      await expect(gallery.locator("[data-current-photo]")).toHaveAttribute(
        "alt",
        /fotografia 1$/,
      );
      await page.keyboard.press("ArrowRight");
      await expect(gallery.locator("[data-current-photo]")).toHaveAttribute(
        "alt",
        /fotografia 2$/,
      );
      await page.keyboard.press("Escape");
      for (const action of [header, hero.locator(".estate-hero-actions")]) {
        await action
          .getByRole("button", { name: "Programează o vizionare", exact: true })
          .click();
        const dialog = page.getByRole("dialog", { name: /Să ne întâlnim/ });
        await expect(dialog).toBeVisible();
        await expect(dialog.getByLabel("Nume complet")).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
      }
      if (source === "sample" && [1440, 390].includes(width)) {
        await hero.locator("h1").click();
        await hero.screenshot({
          path: `/tmp/editorial-hero-${width}.png`,
          style: ".preview-bar { display: none !important; }",
        });
      }
    }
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
      const title = hero.getByRole("textbox", {
        name: "Editează titlul proprietății",
      });
      await title.fill("Vila cu terasă însorită");
      await title.press("Tab");
      const location = hero.getByRole("textbox", {
        name: "Editează adresa proprietății",
      });
      await location.fill("Cluj-Napoca, Mărăști");
      await location.press("Tab");
      await page
        .getByRole("button", { name: "Salvează site-ul", exact: true })
        .click();
      await expect(page.getByRole("status")).toContainText(
        "Modificările site-ului au fost salvate.",
      );
      await page.reload();
      await expect(hero.getByRole("heading", { level: 1 })).toHaveText(
        "Vila cu terasă însorită",
      );
      await expect(hero.locator(".estate-location")).toHaveText(
        "Cluj-Napoca, Mărăști",
      );
    }
  });
}

test("Editorial hero handles long text and an empty gallery without overflow", async ({
  page,
}) => {
  await workspace(page, {
    template: "editorial",
    images: [],
    transaction: "rent",
    price: 12500,
    title:
      "Apartament luminos cu terasă generoasă și priveliște panoramică în apropierea centrului orașului",
    location:
      "Strada Regele Ferdinand 123, Centrul Vechi, Cluj-Napoca, județul Cluj, România",
  });
  await page.route("**/api/property-story", (route) => route.abort());
  await page.goto(`/previzualizare/${id}`);
  const hero = page.locator(".estate-hero");
  await expect(hero.locator(".estate-photo-count")).toHaveCount(0);
  await expect(page.locator(".estate-scroll-gallery")).toHaveCount(0);
  await expect(hero.locator(".estate-hero-price dd")).toContainText("/ lună");
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await hero.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const bounds = await hero.locator(".estate-hero-content").boundingBox();
    const facts = await hero.locator(".estate-facts").boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(facts!.y);
  }
});
