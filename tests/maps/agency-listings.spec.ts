import { expect, test } from "@playwright/test";
import { mockGoogleMaps } from "../fixtures/google-maps-browser";

for (const width of [1440, 390, 320]) {
  test(`agency results use their own branding, listings and map at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockGoogleMaps(page);
    const response = await page.goto("/cauta/agentia-verde");
    expect(response?.status()).toBe(200);
    await expect(page.locator(".agency-public-header")).toContainText(
      "Agenția Verde",
    );
    await expect(page.locator(".agency-public-header")).not.toContainText(
      "Publică anunțul",
    );
    const list = page.locator(".discovery-listings");
    await expect(list.locator("h2")).toHaveText([
      "Casa managerului",
      "Apartamentul agentului",
    ]);
    await expect(list).not.toContainText("altei agenții");
    const map = page.getByRole("complementary", {
      name: "Harta proprietăților",
    });
    await expect(map.locator(".discovery-map-marker")).toHaveCount(2);
    const [mapBox, listBox] = await Promise.all([
      map.boundingBox(),
      list.boundingBox(),
    ]);
    if (width > 830)
      expect(mapBox!.x).toBeGreaterThan(listBox!.x + listBox!.width);
    else expect(mapBox!.y + mapBox!.height).toBeLessThan(listBox!.y);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `/workspace/previews/agency-page-${width}.png`,
    });
    await map.getByRole("button", { name: /Casa managerului,/ }).click();
    const details = map.getByRole("region", {
      name: "Proprietăți la această adresă",
    });
    await expect(details.getByRole("heading")).toHaveText("Casa managerului");
    await expect(
      details.getByRole("link", { name: "Descoperă proprietatea" }),
    ).toHaveAttribute("href", "/print-test-address");
    if (width <= 830)
      expect(
        await details.evaluate((el) => el.scrollHeight - el.clientHeight),
      ).toBeLessThanOrEqual(1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://urmatoarea-proprietate.ro/cauta/agentia-verde",
    );
    await expect(page).toHaveTitle("Caută proprietățile agenției Agenția Verde");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      "Descoperă proprietățile de vânzare și de închiriat oferite de Agenția Verde. Compară ofertele pe hartă și contactează agentul pentru detalii sau o vizionare.",
    );
  });
}

test("agency filters keep every link within the agency and reset to its own portfolio", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/cauta/agentia-verde");
  await page
    .getByRole("navigation", { name: "Tipul ofertei" })
    .getByRole("link", { name: "De vânzare", exact: true })
    .click();
  await expect(page.locator(".discovery-listings h2")).toHaveText([
    "Casa managerului",
  ]);
  await page.getByLabel("Tipul proprietății").selectOption("case");
  await page.getByRole("button", { name: "Aplică", exact: true }).click();
  await expect(page).toHaveURL(
    /\/cauta\/agentia-verde\?oferta=vanzare&tip=case$/,
  );
  await expect(page.locator(".discovery-listings h2")).toHaveText([
    "Casa managerului",
  ]);
  await page
    .getByRole("navigation", { name: "Tipul ofertei" })
    .getByRole("link", { name: "De închiriat", exact: true })
    .click();
  await expect(page.locator(".discovery-empty")).toContainText(
    "Nicio proprietate nu corespunde",
  );
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    "content",
    /noindex/,
  );
  await page
    .getByRole("link", {
      name: "Vezi toate proprietățile agenției",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/cauta\/agentia-verde$/);
  await expect(page.locator(".discovery-listing")).toHaveCount(2);
  await page.goto("/cauta/alta-agentie");
  await expect(page.locator(".discovery-listings h2")).toHaveText([
    "Proprietatea altei agenții",
  ]);
});

test("agency pagination, empty pages and unavailable agencies remain scoped", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/cauta/agentie-multe");
  await expect(page.locator(".discovery-listing")).toHaveCount(24);
  await page.getByRole("link", { name: "Pagina următoare" }).click();
  await expect(page).toHaveURL(/\/cauta\/agentie-multe\?pagina=2$/);
  await expect(page.locator(".discovery-listing h2")).toHaveText([
    "Proprietatea agenției 25",
    "Proprietatea agenției 26",
  ]);
  await page.goto("/cauta/agentie-goala");
  await expect(page.locator(".discovery-empty")).toContainText(
    "Agenția nu are momentan proprietăți publicate.",
  );
  for (const path of [
    "/cauta/necunoscuta",
    "/cauta/agentia-verde?pagina=2",
    "/cauta/agentia-verde?oferta=invalid",
    "/cauta/de-vanzare",
  ]) {
    expect((await page.goto(path))?.status()).toBe(404);
  }
});
