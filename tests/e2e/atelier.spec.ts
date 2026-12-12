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
  await expect(page.locator("main > section#gallery")).toHaveCount(0);
  await page.locator("#details #gallery .atelier-detail-cover").click();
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
  await expect(page.locator("#details #gallery")).toBeVisible();
  const amenitiesHeading = page
    .locator("#details")
    .getByRole("heading", { name: "Dotările locuinței" });
  await expect(amenitiesHeading).toBeVisible();
  await expect(amenitiesHeading).toHaveCSS("font-size", "19.16px");
  await expect(page.locator(".atelier-extras ul")).toContainText(
    "Grădină privată",
  );
  await expect(page.locator(".atelier-extras li").first()).toBeVisible();
  await expect(page.locator("#details details")).toHaveCount(0);
  await expect(page.locator(".atelier-spec-grid")).toContainText("302");
  await expect(page.locator("#details")).toHaveCSS("padding-top", "54px");
  await expect(page.locator("#details")).toHaveCSS("padding-bottom", "54px");
  await expect(page.locator(".atelier-story")).toHaveCSS(
    "padding-bottom",
    "96px",
  );
  await expect(page.locator("#details + #film")).toBeVisible();
  const specs = page.locator(".atelier-spec-grid");
  await expect(specs.locator("div").first()).toHaveCSS("padding-top", "12px");
  await expect(specs.locator("dd").first()).toHaveCSS("font-size", "20px");
  await expect(specs.locator("dt").first()).toHaveCSS("font-size", "10px");
  const desktopPhoto = page.locator(".atelier-detail-cover");
  await expect(desktopPhoto).toBeVisible();
  const specsBox = (await specs.boundingBox())!;
  const desktopPhotoBox = (await desktopPhoto.boundingBox())!;
  expect(desktopPhotoBox.x).toBeGreaterThan(specsBox.x + specsBox.width);
  await expect(page.locator(".atelier-invitation-background")).toHaveCSS(
    "opacity",
    "0.15",
  );
  await expect(page.locator(".atelier-invitation-background")).toHaveAttribute(
    "src",
    (await page.locator(".atelier-cover img").getAttribute("src")) as string,
  );
  await page
    .locator(".atelier-intro")
    .getByRole("button", { name: "Programează o vizionare" })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCSS(
    "background-color",
    "rgb(250, 250, 246)",
  );
  await expect(page.locator(".viewing-fields > label").first()).toHaveCSS(
    "display",
    "flex",
  );
  await expect(page.locator(".atelier-details-copy > p")).toHaveCount(0);
  await expect(
    page.locator(".atelier-contact input[name=phone]"),
  ).toHaveAccessibleName("Telefon");
  await expect(page.locator(".atelier-contact input[name=name]")).toHaveCSS(
    "padding-left",
    "20px",
  );
  await expect(
    page.getByRole("dialog").locator("input[type=email]"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".atelier-film video")).toBeVisible();
  await expect(page.locator(".atelier-film video source")).toHaveAttribute(
    "src",
    "/videos/template-property-tour.mp4",
  );
  expect(
    await page
      .locator(".atelier-film")
      .evaluate(
        (n) =>
          n.compareDocumentPosition(document.querySelector("#contact")!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
  ).toBeTruthy();
});

test("Panorama starts the story text centered and sticks within the section on desktop", async ({
  page,
}) => {
  await page.goto("/modele/panorama");
  await page.evaluate(() => document.fonts.ready);
  const story = page.locator(".atelier-story");
  const figure = story.locator("figure");
  const copy = story.locator(".atelier-story-copy");
  const initialFigure = (await figure.boundingBox())!;
  const initialCopy = (await copy.boundingBox())!;
  expect(initialCopy.y + initialCopy.height / 2).toBeCloseTo(
    initialFigure.y + initialFigure.height / 2,
    0,
  );
  const inset = await copy.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).top),
  );
  const travel = initialFigure.height / 2 - initialCopy.height / 2;
  expect(travel).toBeGreaterThan(8);
  const stickyStart = initialCopy.y - inset;
  for (const scrollY of [stickyStart + travel / 4, stickyStart + travel / 2]) {
    await page.evaluate(
      (top) => window.scrollTo({ top, behavior: "instant" }),
      scrollY,
    );
    await expect
      .poll(async () => Math.round((await copy.boundingBox())!.y))
      .toBe(Math.round(inset));
  }
  await story.evaluate((section) => {
    window.scrollBy({
      top: section.getBoundingClientRect().bottom + 20,
      behavior: "instant",
    });
  });
  const finalCopy = (await copy.boundingBox())!;
  const finalStory = (await story.boundingBox())!;
  expect(finalCopy.y + finalCopy.height).toBeLessThanOrEqual(
    finalStory.y + finalStory.height,
  );
  expect(finalCopy.y + finalCopy.height).toBeLessThan(0);
});

test("Atelier fits phones and keeps the tour action available without blocking its dialog", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/modele/panorama");
  await expect(page.locator(".atelier-story-copy")).toHaveCSS(
    "position",
    "static",
  );
  await expect(page.locator("#details")).toHaveCSS("padding-top", "30px");
  await expect(page.locator("#details")).toHaveCSS("padding-bottom", "30px");
  await expect(page.locator(".atelier-story")).toHaveCSS(
    "padding-bottom",
    "45px",
  );
  await expect(page.locator("#details + #film")).toBeVisible();
  const details = page.locator("#details");
  const kicker = details.locator(".atelier-details-heading .atelier-kicker");
  await expect(kicker).toHaveText("Caracteristici principale");
  expect(
    await kicker.evaluate(
      (element) => getComputedStyle(element, "::after").content,
    ),
  ).toBe("none");
  await expect(
    details.getByRole("heading", { name: "Dotările locuinței" }),
  ).toHaveCSS("font-size", "14px");
  const heading = details.getByRole("heading", {
    name: "Detalii de care te vei bucura zilnic",
    exact: true,
    level: 2,
  });
  await expect(heading).toBeVisible();
  const specs = page.locator("#details .atelier-spec-grid");
  await expect(specs.locator("div").first()).toHaveCSS("padding-top", "6px");
  await expect(specs.locator("div").first()).toHaveCSS("padding-bottom", "6px");
  await expect(specs.locator("dd").first()).toHaveCSS("font-size", "14px");
  const detailGallery = page.locator("#details .atelier-mobile-gallery");
  await expect(detailGallery).toBeVisible();
  const headingBox = (await heading.boundingBox())!;
  const photoBox = (await detailGallery.boundingBox())!;
  expect(photoBox.y).toBeGreaterThan(headingBox.y + headingBox.height);
  expect(photoBox.y + photoBox.height).toBeLessThan(
    (await specs.boundingBox())!.y,
  );
  const mobileContact = page.locator(".property-mobile-contact");
  await expect(mobileContact).toBeHidden();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .locator(".atelier-intro-action")
    .getByRole("button", { name: "Programează o vizionare" })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator(".atelier-footer").scrollIntoViewIfNeeded();
  await expect(page.locator(".atelier-footer")).toBeVisible();
  await expect(mobileContact).toBeVisible();
  await expect(mobileContact).toBeInViewport();
});
