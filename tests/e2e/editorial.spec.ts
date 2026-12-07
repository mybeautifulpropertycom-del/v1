import { test, expect, type Locator } from "@playwright/test";
import { templatePhotos } from "../../src/lib/template-photos";

test.use({ timezoneId: "America/New_York" });

async function scrollGalleryTo(stage: Locator, progress: number) {
  await stage.evaluate((root, progress) => {
    const sticky = root.querySelector(".estate-scroll-sticky")!;
    const travel =
      root.getBoundingClientRect().height -
      sticky.getBoundingClientRect().height;
    window.scrollTo({
      top: root.getBoundingClientRect().top + scrollY + travel * progress,
      behavior: "instant",
    });
  }, progress);
}

test("viewing calendar selects a day, blocks past days, keeps focus in the modal and never sends from a sample", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-24T16:00:00Z") });
  let submissions = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/inquiries") && request.method() === "POST")
      submissions++;
  });
  await page.goto("/modele/editorial");
  const trigger = page.locator(".estate-nav").getByRole("button", {
    name: "Programează o vizionare",
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: /Să ne întâlnim/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Nume complet")).toBeFocused();
  await expect(
    dialog.getByRole("button", { name: "Luna anterioară" }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", {
      name: "vineri, 23 octombrie 2026",
      exact: true,
    }),
  ).toBeDisabled();
  await dialog.getByLabel("Nume complet").fill("Alex Popescu");
  await dialog.getByLabel("Număr de telefon").fill("+1 (202) 555-0100");
  await dialog.getByLabel("Adresă de e-mail").fill("alex@example.com");
  await dialog
    .getByRole("button", { name: "Solicită o vizionare privată" })
    .click();
  await expect(dialog.getByRole("status")).toHaveText(
    "Alege data preferată în calendar.",
  );
  await dialog.getByRole("button", { name: "Luna următoare" }).click();
  const day = dialog.getByRole("button", {
    name: "duminică, 1 noiembrie 2026",
    exact: true,
  });
  await day.click();
  await expect(day).toHaveAttribute("aria-pressed", "true");
  await day.press("ArrowRight");
  await expect(
    dialog.getByRole("button", {
      name: "luni, 2 noiembrie 2026",
      exact: true,
    }),
  ).toBeFocused();
  const submit = dialog.getByRole("button", {
    name: "Solicită o vizionare privată",
  });
  await submit.click();
  await expect(dialog.getByRole("status")).toHaveText(
    "Aceasta este o previzualizare. Nu a fost trimisă nicio cerere de vizionare.",
  );
  expect(submissions).toBe(0);
  await submit.focus();
  await page.keyboard.press("Tab");
  await expect(
    dialog.getByRole("button", { name: "Închide cererea de vizionare" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("calendar handles December to January and the maximum year of requests", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-31T16:00:00Z") });
  await page.goto("/modele/editorial");
  await page
    .locator(".estate-nav")
    .getByRole("button", { name: "Programează o vizionare", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Luna următoare" }).click();
  await expect(
    dialog.getByRole("button", {
      name: "vineri, 1 ianuarie 2027",
      exact: true,
    }),
  ).toBeEnabled();
  for (let i = 0; i < 11; i++)
    await dialog.getByRole("button", { name: "Luna următoare" }).click();
  await expect(
    dialog.getByRole("button", { name: "Luna următoare" }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", {
      name: "vineri, 31 decembrie 2027",
      exact: true,
    }),
  ).toBeEnabled();
});

test("the introduction leads to six scroll scenes and the complete gallery still opens", async ({
  page,
}) => {
  await page.goto("/modele/editorial");
  await expect(
    page.locator("#story + .estate-scroll-gallery + #details"),
  ).toBeVisible();
  const stage = page.locator(".estate-scroll-stage");
  await expect(stage.locator(".estate-scene img")).toHaveCount(6);
  await expect(stage.locator(".estate-scroll-sticky")).toHaveCSS(
    "position",
    "sticky",
  );
  for (const index of [0, 5, 1, 4]) {
    await scrollGalleryTo(stage, index / 5);
    await expect(stage.locator(".estate-scene.is-active img")).toHaveAttribute(
      "alt",
      new RegExp(`fotografia ${index + 1}$`),
    );
  }
  await page.locator("#details").scrollIntoViewIfNeeded();
  await expect(
    page.locator("#details .estate-details-gallery"),
  ).toBeInViewport();
  await expect(page.locator(".estate-footer")).not.toContainText(
    "Property information supplied by the listing agent.",
  );
  await expect(page.locator(".estate-footer")).not.toContainText(
    "Details are subject to verification.",
  );
  await expect(page.locator(".estate-gallery-grid > button")).toHaveCount(40);
  const photo = page.getByRole("button", {
    name: "Mărește fotografia proprietății 3",
    exact: true,
  });
  await photo.click();
  await expect(
    page.getByRole("dialog", { name: "Galeria foto a proprietății" }),
  ).toBeVisible();
  await expect(page.locator(".property-photo-count")).toHaveText("3 / 40");
  await page.keyboard.press("Escape");
  await expect(photo).toBeFocused();
  await expect(
    page.locator("#film ~ #mortgage + #gallery + #contact"),
  ).toBeVisible();
});

test("a delayed scroll photo leaves the current photo visible until the replacement loads", async ({
  page,
}) => {
  const requestStarted = Promise.withResolvers<void>();
  const sendPhoto = Promise.withResolvers<void>();
  await page.route("**/_next/image?**", async (route) => {
    if (
      new URL(route.request().url()).searchParams.get("url") ===
      templatePhotos[5]
    ) {
      requestStarted.resolve();
      await sendPhoto.promise;
    }
    await route.fulfill({
      path: "public/images/villa.jpg",
      contentType: "image/jpeg",
    });
  });
  await page.goto("/modele/editorial");
  const stage = page.locator(".estate-scroll-stage");
  const active = stage.locator(".estate-scene.is-active img");
  try {
    await scrollGalleryTo(stage, 0);
    await expect
      .poll(() => active.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await scrollGalleryTo(stage, 1);
    await requestStarted.promise;
    await expect(active).toHaveAttribute("alt", /fotografia 1$/);
  } finally {
    sendPhoto.resolve();
  }
  await expect(active).toHaveAttribute("alt", /fotografia 6$/);
});

test("Editorial details place the interactive gallery to the left on desktop and first on phones", async ({
  page,
}) => {
  await page.goto("/modele/editorial");
  const section = page.locator("#details");
  const layout = section.locator(".estate-details-layout");
  const gallery = section.locator(".estate-details-gallery");
  const details = section.locator(".estate-details-copy");
  const specifications = details.locator(".estate-specifications > div");
  await expect(details.locator(".estate-details-price dd")).toHaveText(
    "850.000 EUR",
  );
  await expect(details.locator(".estate-details-address")).toContainText(
    "București",
  );
  await expect(details.locator(".estate-details-address")).toHaveCSS(
    "font-size",
    "13px",
  );
  await expect(details.locator(".estate-amenities li").first()).toHaveCSS(
    "font-size",
    "12px",
  );
  await expect(specifications).toHaveCount(6);
  const amenitiesHeading = details.getByRole("heading", {
    name: "Facilități și dotări",
  });
  await expect(amenitiesHeading).toBeVisible();
  const accent = details.locator("h2 em");
  await expect(accent).toHaveCSS("font-style", "normal");
  await expect(accent).toHaveCSS("color", "rgb(106, 128, 104)");
  for (const heading of [details.locator("h2"), amenitiesHeading]) {
    expect(
      await heading.evaluate((el) => getComputedStyle(el, "::after").content),
    ).toBe("none");
  }
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await specifications.evaluateAll((features) => {
      const byTop = new Map<number, number>();
      for (const feature of features) {
        const { top } = feature.getBoundingClientRect();
        byTop.set(top, (byTop.get(top) ?? 0) + 1);
      }
      return [...byTop.values()];
    });
    expect(rows).toEqual(width >= 768 ? [3, 3] : [2, 2, 2]);
    await expect(layout).toHaveCSS("border-left-width", "0px");
    await expect(layout).toHaveCSS("box-shadow", "none");
    const storyBounds = await page.locator("#story").evaluate((el) => {
      const bounds = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        left: bounds.left + parseFloat(style.paddingLeft),
        right: bounds.right - parseFloat(style.paddingRight),
      };
    });
    const photoBounds = (await gallery.boundingBox())!;
    const textBounds = (await details.boundingBox())!;
    expect(photoBounds.x).toBeCloseTo(storyBounds.left, 1);
    expect(textBounds.x + textBounds.width).toBeCloseTo(storyBounds.right, 1);
    if (width >= 768) {
      expect(textBounds.x).toBeGreaterThanOrEqual(
        photoBounds.x + photoBounds.width,
      );
    } else {
      expect(textBounds.y).toBeGreaterThanOrEqual(
        photoBounds.y + photoBounds.height,
      );
    }
    expect(photoBounds.x + photoBounds.width).toBeLessThanOrEqual(width);
  }
  const count = gallery.locator(".property-details-photo-count");
  await expect(count).toHaveText("1 / 40");
  await gallery.getByRole("button", { name: "Fotografia următoare" }).click();
  await expect(count).toHaveText("2 / 40");
  await gallery
    .getByRole("button", { name: "Afișează fotografia 5", exact: true })
    .click();
  await expect(count).toHaveText("5 / 40");
  await gallery
    .getByRole("button", { name: "Deschide galeria foto a proprietății" })
    .click();
  await expect(
    page
      .getByRole("dialog", { name: "Galeria foto a proprietății" })
      .locator(".property-photo-count"),
  ).toHaveText("5 / 40");
});

test("the mobile viewing calendar stays accessible after browsing the photos", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/modele/editorial");
  const stage = page.locator(".estate-scroll-stage");
  await expect(stage.locator(".estate-scene.is-active")).toHaveCSS(
    "transition-duration",
    "0s",
  );
  for (const [height, index] of [
    [844, 1],
    [700, 5],
    [844, 3],
  ]) {
    await page.setViewportSize({ width: 390, height });
    await scrollGalleryTo(stage, index / 5);
    await expect(stage.locator(".estate-scene.is-active img")).toHaveAttribute(
      "alt",
      new RegExp(`fotografia ${index + 1}$`),
    );
    await expect(stage.locator(".estate-scroll-sticky")).toHaveCSS(
      "height",
      `${height}px`,
    );
  }
  await page
    .locator("#details .estate-details-gallery")
    .scrollIntoViewIfNeeded();
  await page
    .locator(".estate-nav")
    .getByRole("button", { name: "Programează o vizionare", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(
    await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await dialog.getByRole("button", { name: "Luna următoare" }).click();
  await dialog
    .getByRole("button", { name: "Solicită o vizionare privată" })
    .scrollIntoViewIfNeeded();
  await expect(
    dialog.getByRole("button", { name: "Solicită o vizionare privată" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
