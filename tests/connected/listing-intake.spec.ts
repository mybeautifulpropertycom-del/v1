import { expect, test } from "@playwright/test";
import type { Property } from "../../src/lib/model";
import { owner } from "./workspace-fixture";

test.use({ actionTimeout: 10000 });

const email = "proprietar-test@example.com";
const name = "Proprietar Test";
const password = "Parola-test-123";
const phone = "0712345678";
const publishedPath = "/casa-de-vanzare-4-camere/strada-test-123-bucuresti";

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
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({
        json: { id: owner, email: "", agency: "", bio: "" },
      });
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
  await page.route("**/api/billing/checkout", (route) => {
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
    return route.fulfill({
      json: { published: true, publicPath: publishedPath },
    });
  });

  await page.goto("/adauga-anunt");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "O nouă poveste începe aici.",
  );
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Detaliile esențiale.",
    "Facilități și dotări",
    "Adaugă fotografiile",
    "Alege prezentarea",
    "Creează-ți contul",
  ]);
  const account = page.getByRole("form", { name: "Creează-ți contul" });
  await account.getByLabel("Nume complet").fill(name);
  await account.getByLabel("Adresă de e-mail").fill(email);
  await account.getByLabel("Număr de telefon").fill(phone);
  await account.getByLabel("Tipul contului").selectOption("agent");
  await account.getByLabel(/^Parolă/).fill(password);
  const publish = page.getByRole("button", { name: "Publică proprietatea" });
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
  await page.getByLabel("Suprafață utilă").fill("58");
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
  await expect(page).toHaveURL(publishedPath);
  expect(registered).toBe(1);
  expect(inserts).toBe(1);
  expect(uploads).toBe(1);
  expect(publicationAttempts).toBe(2);
});
