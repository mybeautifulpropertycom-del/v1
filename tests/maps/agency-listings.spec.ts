import { expect, test } from "@playwright/test";
import { mockGoogleMaps } from "../fixtures/google-maps-browser";

for (const width of [1440, 390, 320]) {
  test(`agency results use their own branding, listings and map at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockGoogleMaps(page);
    const response = await page.goto("/agentie-imobiliara/agentia-verde");
    expect(response?.status()).toBe(200);
    await expect(page.locator(".agency-public-header")).toContainText(
      "Agenția Verde",
    );
    await expect(page.locator(".agency-public-header")).not.toContainText(
      "Publică anunțul",
    );
    await expect(page.locator(".agency-public-header")).not.toContainText(
      "Vezi proprietățile",
    );
    const whatsapp = page.locator(".agency-public-header").getByRole("link", {
      name: "Vinzi sau Închiriezi o Proprietate?",
      exact: true,
    });
    await expect(whatsapp).toBeVisible();
    const href = new URL((await whatsapp.getAttribute("href"))!);
    expect(href.pathname).toBe("/40712345678");
    expect(href.searchParams.get("text")).toBe(
      "Bună ziua! Vreau să vând / închiriez o proprietate. Mă puteți îndruma?",
    );
    await expect(whatsapp).toHaveAttribute("target", "_blank");
    await expect(whatsapp).toHaveAttribute("rel", "noopener noreferrer");
    expect(await page.content()).not.toContain("browser-test-service-key");
    expect(await page.content()).not.toContain(
      "81818181-8181-4181-8181-818181818181",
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
      "https://urmatoarea-proprietate.ro/agentie-imobiliara/agentia-verde",
    );
    await expect(page).toHaveTitle(
      "Caută proprietățile agenției Agenția Verde",
    );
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
  await page.goto("/agentie-imobiliara/agentia-verde");
  await page
    .getByRole("navigation", { name: "Tipul ofertei" })
    .getByRole("link", { name: "De vânzare", exact: true })
    .click();
  await expect(page.locator(".discovery-listings h2")).toHaveText([
    "Casa managerului",
  ]);
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Aplică", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Tipul ofertei" })
    .getByRole("link", { name: "De închiriat", exact: true })
    .click();
  await expect(page.locator(".discovery-listings h2")).toHaveText([
    "Apartamentul agentului",
  ]);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    "content",
    /noindex/,
  );
  await page
    .getByRole("navigation", { name: "Tipul ofertei" })
    .getByRole("link", { name: "Toate", exact: true })
    .click();
  await expect(page).toHaveURL(/\/agentie-imobiliara\/agentia-verde$/);
  await expect(page.locator(".discovery-listing")).toHaveCount(2);
  await page.goto("/agentie-imobiliara/alta-agentie");
  await expect(page.locator(".discovery-listings h2")).toHaveText([
    "Proprietatea altei agenții",
  ]);
  const otherContact = new URL(
    (await page
      .locator(".agency-public-header .whatsapp-contact-link")
      .getAttribute("href"))!,
  );
  expect(otherContact.pathname).toBe("/40733222111");
});

test("old agency URLs permanently redirect to the new portfolio with filters and attribution", async ({
  page,
  request,
}) => {
  const legacy =
    "/cauta/agentia-verde?oferta=inchiriere&utm_source=facebook&gclid=test-click";
  const destination =
    "/agentie-imobiliara/agentia-verde?oferta=inchiriere&utm_source=facebook&gclid=test-click";
  const response = await request.get(legacy, { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(response.headers().location).toBe(destination);
  await mockGoogleMaps(page);
  await page.goto(legacy);
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(
    destination,
  );
  await expect(page.locator(".discovery-listings h2")).toHaveText([
    "Apartamentul agentului",
  ]);
  await expect(
    page.locator(".agency-public-header .whatsapp-contact-link"),
  ).toHaveAttribute("href", /^https:\/\/wa\.me\/40712345678\?/);
  expect((await request.get("/cauta/de-vanzare")).status()).toBe(404);
});

test("agency pagination, empty pages and unavailable agencies remain scoped", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/agentie-imobiliara/agentie-multe");
  await expect(page.locator(".discovery-listing")).toHaveCount(24);
  await page.getByRole("link", { name: "Pagina următoare" }).click();
  await expect(page).toHaveURL(
    /\/agentie-imobiliara\/agentie-multe\?pagina=2$/,
  );
  await expect(page.locator(".discovery-listing h2")).toHaveText([
    "Proprietatea agenției 25",
    "Proprietatea agenției 26",
  ]);
  await page.goto("/agentie-imobiliara/agentie-goala");
  await expect(page.locator(".discovery-empty")).toContainText(
    "Agenția nu are momentan proprietăți publicate.",
  );
  await expect(
    page.locator(".agency-public-header .whatsapp-contact-link"),
  ).toHaveAttribute("href", /^https:\/\/wa\.me\/40744222333\?/);
  await expect(page.locator(".agency-public-header")).not.toContainText(
    "Vezi proprietățile",
  );
  for (const path of [
    "/agentie-imobiliara/necunoscuta",
    "/agentie-imobiliara/agentia-verde?pagina=2",
    "/agentie-imobiliara/agentia-verde?oferta=invalid",
    "/agentie-imobiliara/de-vanzare",
  ]) {
    expect((await page.goto(path))?.status()).toBe(404);
  }
});

test("agency pages omit WhatsApp when their owner has no usable public contact", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  for (const slug of [
    "agentie-fara-telefon",
    "agentie-telefon-invalid",
    "agentie-in-stergere",
  ]) {
    expect((await page.goto(`/agentie-imobiliara/${slug}`))?.status()).toBe(
      200,
    );
    await expect(
      page.locator(".agency-public-header .whatsapp-contact-link"),
    ).toHaveCount(0);
    await expect(page.locator(".agency-public-header")).not.toContainText(
      "Vezi proprietățile",
    );
    await expect(page.locator(".agency-public-header")).not.toContainText(
      "40759773692",
    );
  }
});
