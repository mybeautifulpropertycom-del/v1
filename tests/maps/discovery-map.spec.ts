import { expect, test } from "@playwright/test";
import { mockGoogleMaps } from "../fixtures/google-maps-browser";

test("search results show real listing details and map only the matches with saved places", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/cauta/de-vanzare/apartamente/bucuresti");
  const map = page.getByRole("complementary", { name: "Harta proprietăților" });
  const cards = page.locator(".discovery-listings");
  await expect(cards.locator("article")).toHaveCount(3);
  await expect(map.locator('[data-styled-map="true"]')).toBeVisible();
  await expect(map).toContainText("2 proprietăți pe hartă");
  await expect(map).toContainText("Din 3 rezultate afișate");
  await expect(map.locator(".discovery-map-marker")).toHaveCount(2);
  const [canvas, list] = await Promise.all([
    map.boundingBox(),
    cards.boundingBox(),
  ]);
  expect(canvas!.x).toBeGreaterThan(list!.x + list!.width);
  const requests = await page.evaluate(() => window.__mapsTest);
  expect(requests.maps).toBe(1);
  expect(requests.details.map((item) => item.id).sort()).toEqual([
    "ChIJ-search-bucharest-1",
    "ChIJ-search-bucharest-2",
  ]);
  expect(
    requests.details.every((item) => item.fields.join() === "location"),
  ).toBe(true);
  expect(requests.textSearches).toHaveLength(0);

  await map.getByRole("button", { name: /Apartament în buget/ }).click();
  const details = map.getByRole("region", {
    name: "Proprietăți la această adresă",
  });
  await expect(
    details.getByRole("heading", { name: "Apartament în buget" }),
  ).toBeVisible();
  await expect(details).toContainText("75.000 EUR");
  await expect(details).toContainText("2 dormitoare");
  await expect(details).toContainText("2 băi");
  await expect(
    details.getByRole("list", { name: "Caracteristicile proprietății" }),
  ).toContainText("m²");
  const gallery = details.getByRole("group", {
    name: /Fotografiile proprietății/,
  });
  await expect(
    gallery.getByRole("button", { name: "Fotografia următoare" }),
  ).toBeVisible();
  const firstPhoto = await gallery.getByRole("img").getAttribute("src");
  await gallery.getByRole("button", { name: "Fotografia următoare" }).click();
  await expect(gallery.getByRole("img")).not.toHaveAttribute(
    "src",
    firstPhoto!,
  );
  await expect(gallery).toContainText("2 /");
  await gallery.getByRole("button", { name: "Fotografia anterioară" }).click();
  await expect(gallery.getByRole("img")).toHaveAttribute("src", firstPhoto!);
  const link = details.getByRole("link", { name: "Descoperă proprietatea" });
  await expect(link).toHaveAttribute("href", "/print-test-address");
  const [listing] = await Promise.all([
    page.waitForEvent("popup"),
    link.click(),
  ]);
  await expect(listing).toHaveURL(/\/print-test-address$/);
  await listing.close();
  await map
    .getByRole("button", { name: "Închide detaliile de pe hartă" })
    .click();
  await expect(details).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  const [mobileMap, mobileList] = await Promise.all([
    map.boundingBox(),
    cards.boundingBox(),
  ]);
  expect(mobileMap!.y + mobileMap!.height).toBeLessThan(mobileList!.y);
  await expect(map.getByRole("link", { name: "Vezi lista" })).toHaveAttribute(
    "href",
    "#rezultate",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("desktop results scroll beside a stationary map that follows the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 540 });
  await mockGoogleMaps(page);
  const search = "/cauta/de-vanzare/apartamente/bucuresti";
  await page.goto(search);
  const list = page.locator(".discovery-results-column");
  await expect(list).toHaveCSS("scrollbar-width", "none");
  const map = page.getByRole("complementary", { name: "Harta proprietăților" });
  const first = map.getByRole("button", { name: /Apartament în buget/ });
  const last = map.getByRole("button", { name: /Apartament cu trei camere/ });
  await expect(first).toHaveAttribute("data-visible-listing", "");
  await expect(last).not.toHaveAttribute("data-visible-listing");
  const originalMapBox = await map.boundingBox();
  const heading = page.getByRole("heading", { level: 1 });
  const originalHeadingBox = (await heading.boundingBox())!;
  const listBox = (await list.boundingBox())!;
  await page.mouse.move(listBox.x + 50, listBox.y + 50);
  await page.mouse.wheel(0, 700);
  await expect
    .poll(() => list.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await expect(last).toHaveAttribute("data-visible-listing", "");
  expect((await heading.boundingBox())!.y).toBeLessThan(
    originalHeadingBox.y - 30,
  );
  expect(await map.boundingBox()).toEqual(originalMapBox);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => window.__mapsTest.maps)).toBe(1);

  await page.goto(`${search}?min=76000&max=100000&moneda=eur`);
  await expect(list.locator("article")).toHaveCount(1);
  await expect(last).toBeVisible();
  await expect(first).toHaveCount(0);
  await page.getByRole("link", { name: /Elimină bugetul/ }).click();
  await expect(list.locator("article")).toHaveCount(3);
  await expect(first).toBeVisible();
  await expect(last).toBeVisible();
  expect(await list.evaluate((element) => element.scrollTop)).toBe(0);
});

test("map gallery loads only on selection, is cached, and fits desktop and phone", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  const galleryRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/public-listings/"))
      galleryRequests.push(request.url());
  });
  await page.goto("/cauta/de-vanzare/apartamente/bucuresti");
  const map = page.getByRole("complementary", { name: "Harta proprietăților" });
  const marker = map.getByRole("button", { name: /Apartament în buget/ });
  await expect(marker).toBeVisible();
  expect(galleryRequests).toHaveLength(0);
  await marker.click();
  const details = map.getByRole("region", {
    name: "Proprietăți la această adresă",
  });
  await expect(
    details.getByRole("button", { name: "Fotografia următoare" }),
  ).toBeVisible();
  await expect(marker).toHaveAttribute("aria-pressed", "true");
  const cardBox = (await details.boundingBox())!;
  const mapBox = (await map.boundingBox())!;
  expect(cardBox.y).toBeGreaterThan(mapBox.y);
  expect(cardBox.y + cardBox.height).toBeLessThan(mapBox.y + mapBox.height);
  await page.screenshot({
    path: "/workspace/previews/cauta-galerie-desktop.png",
  });
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(marker).toBeFocused();
  await marker.click();
  await expect(
    details.getByRole("button", { name: "Fotografia următoare" }),
  ).toBeVisible();
  expect(galleryRequests).toHaveLength(1);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(
      details.getByRole("link", { name: "Descoperă proprietatea" }),
    ).toBeVisible();
    const compactBox = (await details.boundingBox())!;
    expect(compactBox.width).toBeLessThanOrEqual(300);
    expect(compactBox.height).toBeLessThan(350);
    const mobileMapBox = (await map.boundingBox())!;
    expect(compactBox.y + compactBox.height).toBeLessThan(
      mobileMapBox.y + mobileMapBox.height,
    );
    expect(
      await details.evaluate((node) => node.scrollHeight - node.clientHeight),
    ).toBeLessThanOrEqual(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `/workspace/previews/cauta-galerie-mobil-${width}.png`,
    });
  }
});

test("a failed gallery keeps the cover and details available and can be retried", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockGoogleMaps(page);
  let attempts = 0;
  await page.route(
    "**/api/public-listings/print-test-home/gallery",
    (route) => {
      attempts++;
      return route.fulfill(
        attempts === 1
          ? { status: 503, json: { images: [] } }
          : { json: { images: ["/images/villa.jpg", "/images/interior.jpg"] } },
      );
    },
  );
  await page.goto("/cauta/de-vanzare/apartamente/bucuresti");
  const map = page.getByRole("complementary", { name: "Harta proprietăților" });
  await map.getByRole("button", { name: /Apartament în buget/ }).click();
  const details = map.getByRole("region", {
    name: "Proprietăți la această adresă",
  });
  await expect(details.getByRole("img")).toHaveAttribute(
    "src",
    "/images/discovery/apartament.webp",
  );
  await expect(
    details.getByRole("link", { name: "Descoperă proprietatea" }),
  ).toBeVisible();
  await expect(details.getByRole("status")).toBeVisible();
  expect(
    await details.evaluate((node) => node.scrollHeight - node.clientHeight),
  ).toBeLessThanOrEqual(1);
  const [cardBox, mapBox, linkBox] = await Promise.all([
    details.boundingBox(),
    map.boundingBox(),
    details.getByRole("link", { name: "Descoperă proprietatea" }).boundingBox(),
  ]);
  expect(linkBox!.y + linkBox!.height).toBeLessThan(
    cardBox!.y + cardBox!.height,
  );
  expect(cardBox!.y + cardBox!.height).toBeLessThan(mapBox!.y + mapBox!.height);
  await page.screenshot({
    path: "/workspace/previews/cauta-popup-fara-scroll-320.png",
  });
  await details.getByRole("button", { name: "Reîncearcă" }).click();
  await expect(
    details.getByRole("button", { name: "Fotografia următoare" }),
  ).toBeVisible();
  await expect(details.getByRole("status")).toHaveCount(0);
  expect(attempts).toBe(2);
});

test("the gallery endpoint returns photos only from published properties", async ({
  request,
}) => {
  const response = await request.get(
    "/api/public-listings/print-test-home/gallery",
  );
  expect(response.status()).toBe(200);
  const data = await response.json();
  expect(Object.keys(data)).toEqual(["images"]);
  expect(data.images.length).toBeGreaterThan(1);
  const missing = await request.get(
    "/api/public-listings/unpublished-listing/gallery",
  );
  expect(missing.status()).toBe(404);
  expect(await missing.json()).toEqual({ images: [] });
});

test("properties at the same address have individual price markers and galleries", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/cauta/de-vanzare/apartamente/test-adresa-comuna");
  const map = page.getByRole("complementary", { name: "Harta proprietăților" });
  const first = map.getByRole("button", { name: /Prima proprietate,/ });
  const second = map.getByRole("button", { name: /A doua proprietate,/ });
  await expect(map.locator(".discovery-map-marker")).toHaveCount(2);
  await expect(
    map.getByRole("button", { name: "2 proprietăți", exact: true }),
  ).toHaveCount(0);
  // Resolving a shared address still needs only one Places request.
  expect((await page.evaluate(() => window.__mapsTest.details)).length).toBe(1);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const a = (await first.boundingBox())!;
    const b = (await second.boundingBox())!;
    expect(
      a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y,
    ).toBe(true);
    await first.click();
    const details = map.getByRole("region", {
      name: "Proprietăți la această adresă",
    });
    await expect(details.getByRole("heading")).toHaveText("Prima proprietate");
    await expect(
      details.getByRole("button", { name: "Fotografia următoare" }),
    ).toBeVisible();
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expect(second).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Escape");
    await expect(first).toBeFocused();
    await second.click();
    await expect(details.getByRole("heading")).toHaveText("A doua proprietate");
    await expect(
      details.getByRole("link", { name: "Descoperă proprietatea" }),
    ).toHaveAttribute("href", "/p/share-test-home");
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(second).toBeFocused();
  }
});

test.describe("phone map previews", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  for (const [path, title] of [
    ["/cauta/de-vanzare/apartamente/bucuresti", "Apartament în buget"],
    ["/agentie-imobiliara/agentia-verde", "Casa managerului"],
  ]) {
    test(`gallery controls stay separate and outside taps dismiss ${path}`, async ({
      page,
    }) => {
      await mockGoogleMaps(page);
      await page.goto(path);
      const map = page.getByRole("complementary", {
        name: "Harta proprietăților",
      });
      const marker = map.getByRole("button", { name: new RegExp(title + ",") });
      const details = map.getByRole("region", {
        name: "Proprietăți la această adresă",
      });
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await marker.tap();
        const close = details.getByRole("button", {
          name: "Închide detaliile de pe hartă",
        });
        const next = details.getByRole("button", {
          name: "Fotografia următoare",
        });
        await expect(next).toBeVisible();
        const [closeBox, nextBox, countBox] = await Promise.all([
          close.boundingBox(),
          next.boundingBox(),
          details.locator(".discovery-gallery-count").boundingBox(),
        ]);
        expect(closeBox!.width).toBe(nextBox!.width);
        expect(closeBox!.height).toBe(nextBox!.height);
        await expect(close.locator("svg")).toHaveCSS("width", "14px");
        await expect(next.locator("svg")).toHaveCSS("width", "14px");
        expect(closeBox!.y + closeBox!.height + 4).toBeLessThan(nextBox!.y);
        expect(nextBox!.y + nextBox!.height).toBeLessThan(countBox!.y);
        expect(
          await details.evaluate((el) => el.scrollHeight - el.clientHeight),
        ).toBeLessThanOrEqual(1);
        const firstPhoto = await details.getByRole("img").getAttribute("src");
        await next.tap();
        await expect(details.getByRole("img")).not.toHaveAttribute(
          "src",
          firstPhoto!,
        );
        await expect(details).toBeVisible();
        // A non-control tap inside the card must keep it open.
        await details.getByRole("heading").tap();
        await expect(details).toBeVisible();
        await page.screenshot({
          path: `/workspace/previews/map-preview-controls-${title.startsWith("Casa") ? "agency" : "search"}-${width}.png`,
        });
        const mapBox = (await map.boundingBox())!;
        await page.touchscreen.tap(mapBox.x + 4, mapBox.y + 55);
        await expect(details).toHaveCount(0);
        await expect(marker).toHaveAttribute("aria-pressed", "false");
        await marker.tap();
        await expect(details).toBeVisible();
        await page.getByRole("heading", { level: 1 }).tap();
        await expect(details).toHaveCount(0);
        await marker.tap();
        await close.tap();
        await expect(details).toHaveCount(0);
        await expect(marker).toBeFocused();
      }
    });
  }
});
