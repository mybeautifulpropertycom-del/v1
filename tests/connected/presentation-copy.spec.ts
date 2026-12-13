import { expect, test, type Page } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";
import { propertyStorySource } from "../../src/lib/property-story";
import { storyFixture } from "../story-fixture";
import {
  presentationCopy,
  propertyInvitation,
} from "../../src/lib/presentation-copy";
import { TEMPLATE_LOCATION } from "../../src/lib/template-location";

async function checkPresentation(page: Page, address: string) {
  await expect(page.locator("#details h2")).toHaveText(
    "Descrierea proprietății",
  );
  const gallery = page.locator("#gallery h2");
  await expect(gallery).toHaveText("Fotografii care reflectă realitatea");
  await expect(gallery).toHaveCSS("font-style", "normal");
  await expect(page.locator(".mortgage-intro h2")).toHaveText(
    "Estimează bugetul cu ușurință",
  );
  await expect(page.locator(".mortgage-intro p")).toHaveText(
    presentationCopy.mortgage.subtitle,
  );
  const contact = page.locator("#contact");
  await expect(contact.locator("#estate-agent-name")).not.toBeEmpty();
  await expect(contact.locator("form h3")).toHaveText("Programează vizionarea");
  await expect(contact.getByLabel("Telefon", { exact: true })).toHaveAttribute(
    "placeholder",
    "Număr de telefon",
  );
  await expect(
    contact.getByRole("group", {
      name: "Data preferată pentru vizionare",
    }),
  ).toBeVisible();
  await expect(
    contact.getByRole("button", {
      name: "Programează o vizionare",
    }),
  ).toBeVisible();
  await expect(
    contact.getByRole("link", {
      name: "Trimite mesaj pe WhatsApp",
    }),
  ).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+\?text=/);

  const invitation = page.locator(".estate-invitation");
  await expect(invitation.locator("h2")).toContainText(
    presentationCopy.invitation.title,
  );
  await expect(invitation.locator("h2 br")).toHaveCount(1);
  await expect(invitation.locator("h2 em")).toHaveText(
    presentationCopy.invitation.accent,
  );
  await expect(invitation).toContainText(presentationCopy.invitation.eyebrow);
  await expect(invitation).toContainText(propertyInvitation(address));
  await expect(invitation).toContainText(presentationCopy.invitation.note);
}

for (const template of ["editorial", "minimal", "panorama"] as const) {
  test(`${template}: common copy applies to samples, published pages and earlier saved stories`, async ({
    page,
  }, testInfo) => {
    await page.goto(`/modele/${template}`);
    await checkPresentation(page, TEMPLATE_LOCATION);
    const invitation = page.locator(".estate-invitation");
    const linePositions = await invitation.locator("h2").evaluate((el) => {
      const first = document.createRange();
      first.selectNodeContents(el.firstChild!);
      return {
        first: first.getBoundingClientRect().top,
        accent: el.querySelector("em")!.getBoundingClientRect().top,
      };
    });
    expect(linePositions.accent).toBeGreaterThan(linePositions.first);
    await page.locator("#contact").screenshot({
      path: testInfo.outputPath(`${template}-contact-desktop.png`),
    });
    await invitation.screenshot({
      path: testInfo.outputPath(`${template}-invitation-desktop.png`),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await checkPresentation(page, TEMPLATE_LOCATION);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page.locator("#contact").screenshot({
      path: testInfo.outputPath(`${template}-contact-mobile.png`),
    });
    await invitation.screenshot({
      path: testInfo.outputPath(`${template}-invitation-mobile.png`),
    });
    await invitation.getByRole("button").first().click();
    await expect(page.locator("#viewing-description")).toHaveText(
      presentationCopy.viewingSubtitle,
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Închide/ })
      .click();

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/p/map-test-${template}`);
    await checkPresentation(page, "Strada Test 123, București, România");

    const state = await workspace(page, { template });
    const draft = storyFixture(state.property);
    for (const field of [
      "introTitle",
      "introAccent",
      "storyTitle",
      "storyAccent",
      "galleryTitle",
      "galleryAccent",
      "detailsTitle",
      "detailsAccent",
      "closingTitle",
      "closingAccent",
      "closingBody",
    ] as const)
      draft.content[field] = "Text salvat de versiunea anterioară";
    state.property.website_copy = {
      version: 1,
      source: propertyStorySource(state.property, 1),
      description: draft.description,
      content: draft.content,
    };
    await page.goto(`/previzualizare/${id}`);
    await checkPresentation(page, state.property.location);
    await expect(page.locator("#details .estate-details-copy > p")).toHaveText(
      draft.description,
    );
  });
}
