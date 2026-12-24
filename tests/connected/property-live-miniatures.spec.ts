import { expect, test } from "@playwright/test";
import { id, workspace } from "./workspace-fixture";

const title = "Apartament cu 2 camere de vânzare Unirii";
const address = "Bulevardul Unirii 12, București";

for (const entry of [
  { name: "public intake", path: "/adauga-anunt", width: 1440 },
  { name: "dashboard creation", path: "/panou/proprietati/noua", width: 1440 },
  {
    name: "dashboard editing on mobile",
    path: `/panou/proprietati/${id}`,
    width: 390,
  },
]) {
  test(`${entry.name} updates every miniature before saving`, async ({
    page,
  }, testInfo) => {
    await workspace(page, { images: [] });
    await page.setViewportSize({ width: entry.width, height: 1000 });
    await page.goto(entry.path);
    const titleField = page.getByLabel("Titlul proprietății", { exact: true });
    await expect(titleField).toHaveAttribute("placeholder", title);
    await titleField.fill(title);
    await page.getByLabel("Adresă", { exact: true }).fill(address);
    await page.locator('[data-property-guide-field="price"]').fill("125000");
    await page
      .getByRole("combobox", { name: "Monedă", exact: true })
      .selectOption("EUR");
    await page
      .getByRole("combobox", { name: "Tipul ofertei", exact: true })
      .selectOption("sale");
    await page
      .getByRole("combobox", { name: "Dormitoare", exact: true })
      .selectOption("2");
    await page
      .getByRole("combobox", { name: "Băi", exact: true })
      .selectOption("1");
    await page.getByLabel("Suprafață utilă", { exact: false }).fill("58.5");

    const miniatures = page.locator(".template-miniature");
    await expect(miniatures).toHaveCount(4);
    for (const miniature of await miniatures.all()) {
      await expect(miniature).toContainText(title);
      await expect(miniature).toContainText(address);
      await expect(miniature).toContainText(/125\.000\s*EUR/);
      await expect(miniature).toContainText("2 dormitoare");
      await expect(miniature).toContainText("1 baie");
      await expect(miniature).toContainText("58,5 m²");
      await expect(miniature).not.toContainText("Preț exemplificativ");
    }

    // Price, offer, currency, VAT and type must also follow unsaved changes.
    await page
      .getByRole("combobox", { name: "Tipul ofertei", exact: true })
      .selectOption("rent");
    await page
      .getByRole("combobox", { name: "Monedă", exact: true })
      .selectOption("RON");
    await page.locator('[data-property-guide-field="price"]').fill("5700");
    await page
      .getByRole("combobox", { name: "Tipul proprietății", exact: true })
      .selectOption("Penthouse");
    await page
      .getByRole("group", { name: "Prețul include TVA?" })
      .getByLabel("Da", { exact: true })
      .check();
    for (const miniature of await miniatures.all()) {
      await expect(miniature).toContainText(/5\.700\s*RON\s*\/ lună/);
      await expect(miniature).toContainText("Chirie lunară · TVA inclus");
    }
    await expect(
      page.locator('.template-choice [data-template-preview="panorama"]'),
    ).toContainText(/Penthouse\s*│\s*DE ÎNCHIRIAT/);
    await page.getByRole("button", { name: /^The Atelier/ }).click();
    await expect(
      page.locator(".editor-preview-card .template-miniature"),
    ).toHaveAttribute("data-template-preview", "panorama");
    await expect(
      page.locator(".editor-preview-card .template-miniature"),
    ).toContainText(/Penthouse\s*│\s*DE ÎNCHIRIAT/);

    // Long titles fit inside their SVG slots and return to normal size afterwards.
    const longTitle = "W".repeat(160);
    await titleField.fill(longTitle);
    for (const miniature of await miniatures.all()) {
      const heading = miniature.locator("text").filter({ hasText: longTitle });
      await expect(heading).toHaveCount(1);
      const limit =
        (await miniature.getAttribute("data-template-preview")) === "panorama"
          ? 510
          : 1320;
      await expect
        .poll(() =>
          heading.evaluate((node: SVGTextElement) =>
            node.getComputedTextLength(),
          ),
        )
        .toBeLessThanOrEqual(limit + 1);
    }
    await titleField.fill("Unirii");
    for (const miniature of await miniatures.all()) {
      const size =
        (await miniature.getAttribute("data-template-preview")) === "panorama"
          ? "44"
          : "54";
      await expect(
        miniature.getByText("Unirii", { exact: true }),
      ).toHaveAttribute("font-size", size);
    }

    await titleField.fill("");
    await page.getByLabel("Adresă", { exact: true }).fill("");
    await page.locator('[data-property-guide-field="price"]').fill("");
    await page.getByLabel("Suprafață utilă", { exact: false }).fill("");
    for (const miniature of await miniatures.all()) {
      await expect(miniature).toContainText("Titlul proprietății");
      await expect(miniature).toContainText("Adresa proprietății");
      await expect(miniature).toContainText("Adaugă prețul");
      await expect(miniature).toContainText("Suprafață utilă");
      await expect(miniature).not.toContainText("850.000");
    }

    await titleField.fill(title);
    await page.getByLabel("Adresă", { exact: true }).fill(address);
    await page.locator('[data-property-guide-field="price"]').fill("5700");
    await page.getByLabel("Suprafață utilă", { exact: false }).fill("58.5");
    await page.locator(".editor-preview-card").screenshot({
      path: testInfo.outputPath("preview.png"),
    });
    if (entry.width === 1440)
      await page.locator(".template-choices").screenshot({
        path: testInfo.outputPath("choices.png"),
      });

    // Generic model galleries must retain examples rather than the unsaved listing.
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/panou/modele");
    for (const miniature of await page.locator(".template-miniature").all()) {
      await expect(miniature).toContainText("Vila cu grădină");
      await expect(miniature).toContainText("Preț exemplificativ");
    }
  });
}
