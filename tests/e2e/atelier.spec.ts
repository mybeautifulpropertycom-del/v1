import { test, expect } from "@playwright/test";

test("Atelier opens with a real photo mosaic, and each tile opens the matching photograph", async ({
  page,
}) => {
  await page.goto("/modele/panorama");
  const mosaic = page.locator(".atelier-mosaic");
  await expect(mosaic.locator("img")).toHaveCount(7);
  expect(
    await mosaic.evaluate((node) => node.getBoundingClientRect().top),
  ).toBeLessThan(200);
  await mosaic
    .getByRole("button", {
      name: "Mărește fotografia proprietății 3",
      exact: true,
    })
    .click();
  await expect(page.locator(".property-photo-count")).toHaveText("3 / 40");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".property-photo-count")).toHaveText("4 / 40");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    mosaic.getByRole("button", {
      name: "Mărește fotografia proprietății 3",
      exact: true,
    }),
  ).toBeFocused();
  const fullGallery = page.locator("#gallery");
  await expect(fullGallery.getByRole("button")).toHaveCount(40);
  await fullGallery
    .getByRole("button", {
      name: "Mărește fotografia proprietății 3",
      exact: true,
    })
    .click();
  await expect(page.locator(".property-photo-count")).toHaveText("3 / 40");
  await page.keyboard.press("Escape");
});

test("Atelier navigation, feature details, tour popup and sample film work", async ({
  page,
}) => {
  await page.goto("/modele/panorama");
  const desktopNav = page.getByRole("navigation", {
    name: "Navigarea proprietății",
  });
  const header = page.locator(".atelier-nav");
  const schedule = header.getByRole("button", {
    name: "Programează o vizionare",
  });
  const call = header.getByRole("link", { name: "Apelează agentul" });
  const neighbourhood = await page.locator("#neighbourhood").count();
  await expect(header.locator(".atelier-brand")).toHaveText("The Atelier");
  await expect(desktopNav.getByRole("link")).toHaveText([
    "Detalii",
    "Galerie foto",
    ...(neighbourhood ? ["Cunoaște zona"] : []),
    "Calculator de credit",
    "Contact",
  ]);
  await expect(call).toBeHidden();
  await expect(schedule).toBeVisible();

  const desktopViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(desktopNav).toBeHidden();
  await expect(call).toBeVisible();
  await expect(call).toHaveAttribute("href", "tel:0759773692");
  await schedule.click();
  await expect(
    page.getByRole("dialog", { name: /Să ne întâlnim/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize(desktopViewport);
  await desktopNav.getByRole("link", { name: "Galerie foto" }).click();
  await expect(page).toHaveURL(/#gallery$/);
  await expect(page.locator("#gallery")).toBeVisible();
  await expect(page.locator("#details .estate-amenities")).toContainText(
    "Grădină privată",
  );
  await expect(page.locator("#details .estate-specifications")).toContainText(
    "302",
  );
  const film = page.locator("#details + #film");
  await expect(film.locator("video source")).toHaveAttribute(
    "src",
    "/videos/template-property-tour.mp4",
  );
  await expect(page.locator(".estate-invitation-image")).toHaveAttribute(
    "src",
    (await page.locator(".atelier-cover img").getAttribute("src"))!,
  );
});

test("Panorama keeps the viewing form beside the content until the end of the gallery", async ({
  page,
}) => {
  await page.goto("/modele/panorama");
  const content = page.locator(".estate-main-content");
  const contact = page.locator("#contact");
  const gallery = page.locator("#gallery");
  const contactBox = (await contact.boundingBox())!;
  const contentBox = (await content.boundingBox())!;
  expect(contactBox.x).toBeGreaterThan(contentBox.x + contentBox.width);
  expect(contactBox.y).toBeCloseTo(contentBox.y);
  await expect(contact).toHaveCSS("position", "sticky");
  await expect(
    contact.getByRole("group", { name: "Data preferată pentru vizionare" }),
  ).toBeVisible();

  await gallery.evaluate((section) =>
    section.scrollIntoView({ behavior: "instant" }),
  );
  const top = await contact.evaluate(
    (section) => section.getBoundingClientRect().top,
  );
  expect(top).toBeCloseTo(20);
  await page
    .locator(".estate-invitation")
    .evaluate((section) => section.scrollIntoView({ behavior: "instant" }));
  const end = (await page.locator(".estate-invitation").boundingBox())!;
  const lastContact = (await contact.boundingBox())!;
  expect(lastContact.y).toBeLessThan(20);
  expect(lastContact.y + lastContact.height).toBeLessThanOrEqual(end.y);
});

test("Panorama mobile keeps the form below the gallery and opens it from quick contact", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/modele/panorama");
  const gallery = page.locator("#gallery");
  const contact = page.locator("#contact");
  const galleryBox = (await gallery.boundingBox())!;
  const contactBox = (await contact.boundingBox())!;
  expect(contactBox.y).toBeGreaterThan(galleryBox.y + galleryBox.height);
  const bar = page.getByRole("complementary", { name: "Contact rapid" });
  await expect(bar).toBeHidden();
  await page
    .locator("#details")
    .evaluate((section) => section.scrollIntoView());
  const trigger = bar.getByRole("button", { name: "Programează vizionarea" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Programează vizionarea" });
  await dialog.getByLabel("Numele tău").fill("Alex Popescu");
  await dialog.getByLabel("Telefon", { exact: true }).fill("0712345678");
  await dialog.locator(".viewing-days button:enabled").first().click();
  await dialog.getByRole("button", { name: "Programează o vizionare" }).click();
  await expect(dialog.getByRole("status")).toContainText(
    "Nu a fost trimisă nicio cerere",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
