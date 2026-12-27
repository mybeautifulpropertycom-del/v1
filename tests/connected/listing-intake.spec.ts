import { expect, test, type Page } from "@playwright/test";
import type { Property } from "../../src/lib/model";
import { owner, id, workspace } from "./workspace-fixture";

test.use({ actionTimeout: 10000 });

const email = "proprietar-test@example.com";
const name = "Proprietar Test";
const password = "Parola-test-123";
const phone = "0712345678";
const publishedPath = "/casa-de-vanzare-4-camere/strada-test-123-bucuresti";

async function verifyMiniatureGallery(page: Page, images: string[]) {
  const miniatures = page.locator(".template-miniature");
  await expect(miniatures).toHaveCount(4);
  for (const miniature of await miniatures.all()) {
    const template = await miniature.getAttribute("data-template-preview");
    const expected =
      template === "minimal" && images.length > 1
        ? [images[0], ...images.slice(0, 5)]
        : template === "panorama"
          ? images.slice(0, 7)
          : [images[0]];
    await expect
      .poll(() =>
        miniature
          .locator("image")
          .evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute("href")),
          ),
      )
      .toEqual(expected);
  }
}

test("the public intake keeps all listing sections in one step and retries publication on the same account and draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let registered = 0;
  let attachedEmail = false;
  let uploads = 0;
  let inserts = 0;
  let publicationAttempts = 0;
  let listing: Property | undefined;
  let savedProfile = {
    id: owner,
    email: "",
    agency: "",
    bio: "",
    name: "",
    phone: "",
  };
  const user = () => ({
    id: owner,
    is_anonymous: true,
    role: "authenticated",
    aud: "authenticated",
    email: "",
    ...(attachedEmail && { new_email: email }),
  });
  const jwt =
    [
      { alg: "HS256", typ: "JWT" },
      { sub: owner, exp: Math.floor(Date.now() / 1000) + 3600 },
    ]
      .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
      .join(".") + ".test-signature";

  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/auth/v1/signup") {
      registered++;
      expect(request.postDataJSON()).toMatchObject({ data: { name } });
      return route.fulfill({
        json: {
          user: user(),
          access_token: jwt,
          refresh_token: "test-refresh",
          expires_in: 3600,
        },
      });
    }
    if (url.pathname === "/auth/v1/user") {
      if (request.method() === "PUT") {
        expect(request.postDataJSON()).toMatchObject({ email, password });
        attachedEmail = true;
      }
      return route.fulfill({ json: user() });
    }
    if (
      url.pathname.startsWith("/storage/v1/object/") &&
      request.method() === "POST"
    ) {
      expect(url.pathname).toContain(`/${owner}/`);
      uploads++;
      return route.fulfill({ json: { Key: url.pathname } });
    }
    if (url.pathname === "/rest/v1/profiles") {
      expect(url.searchParams.get("id")).toBe(`eq.${owner}`);
      if (request.method() === "PATCH") {
        expect(request.postDataJSON()).toMatchObject({
          name,
          email,
          phone,
          profile_role: "agent",
        });
        savedProfile = { ...savedProfile, ...request.postDataJSON() };
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: savedProfile });
    }
    if (url.pathname === "/rest/v1/properties") {
      if (request.method() === "GET")
        return route.fulfill({ json: listing ? [listing] : [] });
      if (request.method() === "POST") {
        inserts++;
        listing = request.postDataJSON();
        expect(listing).toMatchObject({
          owner_id: owner,
          status: "draft",
          amenities: ["Balcon"],
          template: "minimal",
        });
      } else {
        expect(url.searchParams.get("status")).toBe("eq.draft");
        listing = { ...listing, ...request.postDataJSON() };
      }
      return route.fulfill({ json: listing });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.route("**/api/property-story", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Serviciu temporar indisponibil" },
    }),
  );
  await page.route("**/api/properties/first-publication?*", (route) =>
    route.fulfill({ json: { firstPublication: true } }),
  );
  await page.route("**/api/billing/checkout**", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          published: true,
          videoIncluded: false,
          allowed: true,
          upgradeAvailable: true,
        },
      });
    publicationAttempts++;
    expect(route.request().postDataJSON()).toEqual({
      propertyId: listing?.id,
      embedded: true,
      package: "photos",
      publishFree: true,
    });
    expect(listing?.description.length).toBeGreaterThanOrEqual(30);
    expect(listing?.images).toHaveLength(1);
    expect(listing?.website_copy).toBeTruthy();
    if (publicationAttempts === 1)
      return route.fulfill({
        status: 503,
        json: { error: "Publicarea este temporar indisponibilă." },
      });
    listing!.status = "published";
    return route.fulfill({
      json: { published: true, publicPath: publishedPath },
    });
  });

  await page.goto("/adauga-anunt");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Publică anunțul imobiliar",
  );
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Detaliile esențiale.",
    "Facilități și dotări",
    "Adaugă fotografiile",
    "Alege prezentarea",
    "Datele de contact",
  ]);
  const account = page.getByRole("form", { name: "Datele de contact" });
  await account.getByLabel("Nume complet").fill(name);
  await account.getByLabel("Adresă de e-mail").fill(email);
  const phoneField = account.getByLabel("Număr de telefon", { exact: true });
  await expect(phoneField).toHaveJSProperty("required", true);
  expect(await phoneField.getAttribute("placeholder")).toBeNull();
  await account.getByLabel("Tipul contului").selectOption("agent");
  await account.getByLabel(/^Parolă/).fill(password);
  const publish = page.getByRole("button", {
    name: "Publică anunțul imobiliar",
  });
  await publish.click();
  await expect(account.getByRole("alert")).toHaveText(
    "Acest câmp este obligatoriu",
  );
  await expect(phoneField).toBeFocused();
  await expect(phoneField).toHaveAttribute("aria-invalid", "true");
  expect(registered).toBe(0);
  await phoneField.fill("   ");
  await publish.click();
  await expect(account.getByRole("alert")).toHaveText(
    "Acest câmp este obligatoriu",
  );
  expect(registered).toBe(0);
  await phoneField.fill(phone);
  await expect(account.getByRole("alert")).toHaveCount(0);
  await expect(phoneField).not.toHaveAttribute("aria-invalid", "true");
  await publish.click();
  await expect(account.getByRole("alert")).toHaveText(
    "Adaugă un titlu de minimum 5 caractere.",
  );
  expect(registered).toBe(0);
  await page
    .getByLabel("Titlul proprietății")
    .fill("Apartament de test cu balcon");
  await page
    .getByLabel("Adresă", { exact: true })
    .fill("Strada Lalelelor 5, București");
  await page.locator('[data-property-guide-field="price"]').fill("89000");
  const alignment = await page
    .locator(".field-grid")
    .first()
    .evaluate((grid) => {
      const price = grid
        .querySelector('[data-property-guide-field="price"]')!
        .getBoundingClientRect();
      const currency = grid
        .querySelector('[data-property-guide-field="currency"]')!
        .getBoundingClientRect();
      return {
        topDifference: Math.abs(price.top - currency.top),
        gap: currency.left - price.right,
      };
    });
  expect(alignment.topDifference).toBeLessThanOrEqual(1);
  expect(alignment.gap).toBeGreaterThan(0);
  await page.getByLabel("Suprafață utilă").fill("58");
  await expect(
    page.getByRole("group", { name: "Prețul include TVA?" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Balcon", exact: true }).click();
  await page
    .locator('input[type="file"][multiple]')
    .setInputFiles("public/images/discovery/apartament.webp");
  await expect(page.getByText("1/40 fotografii")).toBeVisible();
  await page.getByRole("button", { name: /^The Heritage/ }).click();
  await expect(
    page.getByRole("button", { name: /^The Heritage/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("1/40 fotografii")).toBeVisible();
  expect(registered).toBe(0);
  expect(uploads).toBe(0);

  await expect(account.getByRole("alert")).toHaveCount(0);
  await expect(account.getByLabel("Nume complet")).toHaveValue(name);
  await expect(account.getByLabel(/^Parolă/)).toHaveValue(password);
  await publish.click();
  await expect(
    page.locator(".listing-intake-account").getByRole("alert"),
  ).toHaveText("Publicarea este temporar indisponibilă.");
  await publish.click();
  await expect(page).toHaveURL(`/previzualizare/${listing!.id}?from=intake`);
  await page
    .getByRole("button", { name: "Editează pe pagină", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Editează titlul proprietății" }),
  ).toHaveText("Apartament de test cu balcon");
  const back = page.getByRole("link", { name: "Înapoi în panou", exact: true });
  await expect(back).toHaveAttribute("href", "/panou");
  await back.click();
  await expect(page).toHaveURL("/panou");
  await expect(
    page.getByRole("heading", { name: "Apartament de test cu balcon" }),
  ).toBeVisible();
  expect(registered).toBe(1);
  expect(inserts).toBe(1);
  expect(uploads).toBe(1);
  expect(publicationAttempts).toBe(2);
  expect(listing!.website_copy?.vatIncluded).toBeUndefined();
});

test("intake headings, consultation link and gallery previews stay consistent without changing dashboard samples", async ({
  page,
}) => {
  await workspace(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/adauga-anunt");
  const whatsapp = page
    .locator(".listing-intake-header")
    .getByRole("link", { name: "Trimite un mesaj", exact: true });
  await expect(whatsapp).toBeVisible();
  const href = new URL((await whatsapp.getAttribute("href"))!);
  expect(href.pathname).toBe("/40759773692");
  expect(href.searchParams.get("text")).toBe(
    "Bună ziua! Mă puteți ajuta să adaug un anunț imobiliar?",
  );
  const contact = page.locator(".listing-intake-account .form-section-title");
  await expect(
    page.locator(".intake-form .form-section-title > span"),
  ).toHaveCount(0);
  const typography = await page
    .locator(".intake-form > section > .form-section-title > h2")
    .first()
    .evaluate((e) => {
      const s = getComputedStyle(e);
      return [s.fontFamily, s.fontSize, s.fontWeight];
    });
  expect(
    await contact.locator("h2").evaluate((e) => {
      const s = getComputedStyle(e);
      return [s.fontFamily, s.fontSize, s.fontWeight];
    }),
  ).toEqual(typography);
  await expect(
    page.getByText("PREZENTAREA PROPRIETĂȚII", { exact: true }),
  ).toBeAttached();
  await page
    .locator('input[type="file"][multiple]')
    .setInputFiles(["public/images/villa.jpg", "public/images/interior.jpg"]);
  await expect(page.locator(".image-editor-card")).toHaveCount(2);
  const verify = (images: string[]) => verifyMiniatureGallery(page, images);
  const initial = (await page
    .locator(".image-editor-card img")
    .first()
    .getAttribute("src"))!;
  const second = (await page
    .locator(".image-editor-card img")
    .nth(1)
    .getAttribute("src"))!;
  await verify([initial, second]);
  await page.getByRole("button", { name: "Setează drept copertă" }).click();
  await verify([second, initial]);
  await page.getByRole("button", { name: /^The Atelier/ }).click();
  await expect(
    page.locator(".editor-preview-card .template-miniature"),
  ).toHaveAttribute("data-template-preview", "panorama");
  await verify([second, initial]);
  await page
    .getByRole("button", { name: "Elimină fotografia 2", exact: true })
    .click();
  await verify([second]);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(whatsapp).toBeVisible();
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/panou/modele");
  for (const image of await page.locator(".template-miniature").all())
    await expect(image.locator("image").first()).toHaveAttribute(
      "href",
      "/images/template-property/01-exterior.webp",
    );
});

for (const existing of [false, true]) {
  test(`dashboard ${existing ? "editing" : "creation"} updates all theme photos after upload, cover changes and removal`, async ({
    page,
  }) => {
    await workspace(page, { images: [] });
    const uploaded = new Map<string, Buffer>();
    await page.route(
      /https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\//,
      async (route) => {
        const request = route.request();
        const pathname = new URL(request.url()).pathname.replace(
          "/public/",
          "/",
        );
        if (request.method() === "POST") {
          expect(pathname).toContain(`/property-images/${owner}/`);
          uploaded.set(pathname, request.postDataBuffer()!);
          return route.fulfill({ json: { Key: pathname } });
        }
        if (request.method() === "GET" && uploaded.has(pathname))
          return route.fulfill({
            body: uploaded.get(pathname),
            contentType: "image/webp",
          });
        return route.fallback();
      },
    );
    await page.setViewportSize({ width: existing ? 390 : 1440, height: 1000 });
    await page.goto(
      existing ? `/panou/proprietati/${id}` : "/panou/proprietati/noua",
    );
    await page
      .locator('input[type="file"][multiple]')
      .setInputFiles([
        "public/images/villa.jpg",
        "public/images/interior.jpg",
        "public/images/template-property/14-bedroom.webp",
      ]);
    await expect(page.locator(".image-editor-card")).toHaveCount(3);
    const images = await page
      .locator(".image-editor-card img")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("src")!));
    await verifyMiniatureGallery(page, images);
    await page
      .locator(".image-editor-card")
      .nth(2)
      .getByRole("button", { name: "Setează drept copertă" })
      .click();
    await verifyMiniatureGallery(page, [images[2], images[0], images[1]]);
    await page
      .getByRole("button", { name: "Elimină fotografia 2", exact: true })
      .click();
    await verifyMiniatureGallery(page, [images[2], images[1]]);
    await page
      .getByRole("button", { name: "Elimină fotografia 1", exact: true })
      .click();
    await verifyMiniatureGallery(page, [images[1]]);
    await page
      .getByRole("button", { name: "Elimină fotografia 1", exact: true })
      .click();
    for (const miniature of await page.locator(".template-miniature").all())
      await expect(miniature.locator("image").first()).toHaveAttribute(
        "href",
        "/images/template-property/01-exterior.webp",
      );
  });
}
