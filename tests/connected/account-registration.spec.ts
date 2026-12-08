import { expect, test, type BrowserContext } from "@playwright/test";
import { demoWorkspace } from "../../src/lib/demo";
import type { Property } from "../../src/lib/model";

const accountId = "82828282-8282-4282-8282-828282828282";
const email = "client-test@example.com";
const password = "Test-session-only-12";
const tokenHash = "a".repeat(56);
const registrationName = "Iulia Test";

test("signup opens the workspace and enables publication before email confirmation", async ({
  page,
  browser,
}) => {
  const demo = demoWorkspace();
  let pending = false;
  let verified = false;
  let draft: Property | undefined;
  let confirmations = 0;
  let registrations = 0;
  let confirmationResends = 0;
  const profile = {
    ...demo.profile,
    id: accountId,
    email,
    name: registrationName,
  };
  const user = () => ({
    id: accountId,
    aud: "authenticated",
    role: "authenticated",
    is_anonymous: !verified,
    email: verified ? email : "",
    ...(verified
      ? { email_confirmed_at: "2026-12-03T08:00:00Z" }
      : pending
        ? { new_email: email }
        : {}),
  });
  const session = () => {
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const head = Buffer.from(
      JSON.stringify({ alg: "HS256", typ: "JWT" }),
    ).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({ sub: accountId, exp: expires, role: "authenticated" }),
    ).toString("base64url");
    return {
      access_token: `${head}.${payload}.test-signature`,
      refresh_token: "test-refresh",
      token_type: "bearer",
      expires_at: expires,
      expires_in: 3600,
      user: user(),
    };
  };
  async function mockAuth(context: BrowserContext) {
    await context.addInitScript(() => {
      Object.assign(window, {
        gtag: (...args: unknown[]) => {
          if (args[0] !== "event" || args[1] !== "conversion") return;
          const conversions = JSON.parse(
            sessionStorage.getItem("test-google-ads-conversions") ?? "[]",
          );
          conversions.push(args[2]);
          sessionStorage.setItem(
            "test-google-ads-conversions",
            JSON.stringify(conversions),
          );
        },
      });
    });
    await context.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === "/auth/v1/signup") {
        registrations++;
        expect(request.postDataJSON()).toMatchObject({
          data: { name: registrationName },
        });
        expect(request.postDataJSON().email).toBeUndefined();
        return route.fulfill({ json: session() });
      }
      if (url.pathname === "/auth/v1/user") {
        if (request.method() === "PUT") {
          if (pending) {
            expect(request.postDataJSON()).toMatchObject({ email });
            expect(request.postDataJSON().password).toBeUndefined();
            confirmationResends++;
          } else {
            expect(request.postDataJSON()).toMatchObject({ email, password });
          }
          expect(url.searchParams.get("redirect_to")).toMatch(
            /\/confirma-email$/,
          );
          pending = true;
        }
        return route.fulfill({ json: user() });
      }
      if (url.pathname === "/auth/v1/verify") {
        expect(request.postDataJSON()).toMatchObject({
          token_hash: tokenHash,
          type: "email_change",
        });
        expect(pending).toBe(true);
        confirmations++;
        verified = true;
        return route.fulfill({ json: session() });
      }
      if (url.pathname === "/rest/v1/rpc/is_platform_admin")
        return route.fulfill({ json: false });
      if (url.pathname === "/rest/v1/profiles") {
        expect(url.searchParams.get("id")).toBe(`eq.${accountId}`);
        return route.fulfill({ json: profile });
      }
      if (url.pathname === "/rest/v1/properties") {
        if (request.method() === "POST") {
          draft = request.postDataJSON();
          expect(draft?.owner_id).toBe(accountId);
          expect(draft?.status).toBe("draft");
          return route.fulfill({ json: draft });
        }
        expect(url.searchParams.get("owner_id")).toBe(`eq.${accountId}`);
        return route.fulfill({ json: draft ? [draft] : [] });
      }
      if (request.method() === "HEAD") {
        return route.fulfill({
          status: 200,
          headers: { "content-range": "*/0" },
        });
      }
      return route.fulfill({ json: [] });
    });
  }
  await mockAuth(page.context());
  await page.goto("/inregistrare");
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("test-google-ads-conversions"),
    ),
  ).toBeNull();
  await page.getByLabel("Nume complet").fill(registrationName);
  await page.getByLabel("Adresă de e-mail").fill(email);
  const passwordInput = page.getByLabel("Parolă", { exact: true });
  await passwordInput.pressSequentially("Test123");
  await page
    .getByRole("button", { name: "Creează contul", exact: true })
    .click();
  await expect(passwordInput).toHaveJSProperty(
    "validationMessage",
    "Vă rugăm adăugați o parolă mai puternică formată din 8 sau mai multe caractere.",
  );
  expect(registrations).toBe(0);
  await passwordInput.fill(password);
  await page
    .getByRole("button", { name: "Creează contul", exact: true })
    .click();
  await expect(page).toHaveURL(/\/panou$/);
  await expect(
    page.getByRole("navigation", { name: "Navigare principală" }),
  ).toBeVisible();
  await expect(page.getByText(/confirmă adresa de e-mail/i)).toHaveCount(0);
  expect(registrations).toBe(1);
  expect(confirmations).toBe(0);

  const conversions = await page.evaluate(() =>
    sessionStorage.getItem("test-google-ads-conversions"),
  );
  expect(JSON.parse(conversions ?? "[]")).toEqual([
    {
      send_to: "AW-18620981399/v30qCPv7p8cdEJfBlq9F",
      value: 1,
      currency: "RON",
      transaction_id: `signup-${accountId}`,
    },
  ]);
  await page.reload();
  await expect(
    page.getByRole("navigation", { name: "Navigare principală" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("test-google-ads-conversions"),
    ),
  ).toBe(conversions);

  await page.goto("/panou/agentie");
  await page
    .getByRole("link", { name: "Cere un link nou de confirmare" })
    .click();
  await page.getByRole("button", { name: "Trimite un link nou" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Am solicitat un link nou",
  );
  expect(confirmationResends).toBe(1);

  await page.goto("/panou/proprietati/noua");
  await page.getByLabel("Titlul proprietății").fill("Ciornă din prima sesiune");
  await page
    .getByRole("button", { name: "Salvează modificările", exact: true })
    .click();
  await expect(page).toHaveURL(/\/panou\/proprietati\/[a-f0-9-]{36}$/);
  const draftId = draft!.id;
  await page.goto(`/previzualizare/${draftId}`);
  const toolbar = page.locator(".inline-edit-toolbar");
  await expect(
    toolbar.getByRole("button", { name: "Editează pe pagină" }),
  ).toBeVisible();
  await expect(
    toolbar.getByRole("button", { name: "Publică proprietatea" }),
  ).toBeEnabled();
  expect(confirmations).toBe(0);

  const mobile = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await mockAuth(mobile);
    const link = await mobile.newPage();
    await link.goto(
      `/confirma-email#token_hash=${tokenHash}&type=email_change`,
    );
    await expect(link).toHaveURL(/\/panou$/);
    expect(
      await link.evaluate(() =>
        sessionStorage.getItem("test-google-ads-conversions"),
      ),
    ).toBeNull();
    await expect(
      link.getByRole("heading", { name: "Ciornă din prima sesiune" }),
    ).toBeVisible();
    await expect(
      link.locator(`a[href="/panou/proprietati/${draftId}"]`).first(),
    ).toBeVisible();
    await link.goto(`/previzualizare/${draftId}`);
    await expect(
      link
        .locator(".inline-edit-toolbar")
        .getByRole("button", { name: "Publică proprietatea" }),
    ).toBeVisible();
    expect(confirmations).toBe(1);
    expect(registrations).toBe(1);
  } finally {
    await mobile.close();
  }
});

test("an expired email link gives a recovery path instead of opening the wrong account", async ({
  page,
}) => {
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, (route) => {
    if (new URL(route.request().url()).pathname === "/auth/v1/verify")
      return route.fulfill({
        status: 403,
        json: {
          code: 403,
          error_code: "otp_expired",
          msg: "Invalid or expired link",
        },
      });
    throw new Error(`Unexpected request ${route.request().url()}`);
  });
  await page.goto(`/confirma-email#token_hash=${tokenHash}&type=email_change`);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Linkul a expirat sau a fost deja folosit.",
  );
  await expect(
    page.getByRole("link", { name: "Autentificare" }),
  ).toHaveAttribute("href", "/autentificare");
  expect(new URL(page.url()).hash).toBe("");
});

test("signup keeps the existing email flow available until immediate access is enabled", async ({
  page,
}) => {
  let requests = 0;
  await page.route(
    /https:\/\/[^/]+\.supabase\.co\/auth\/v1\/signup(?:\?|$)/,
    (route) => {
      requests++;
      const body = route.request().postDataJSON();
      if (!body.email) {
        return route.fulfill({
          status: 422,
          json: {
            code: 422,
            error_code: "anonymous_provider_disabled",
            msg: "Anonymous sign-ins are disabled",
          },
        });
      }
      expect(body).toMatchObject({ email, password });
      expect(
        new URL(route.request().url()).searchParams.get("redirect_to"),
      ).toMatch(/\/dashboard\/profile$/);
      return route.fulfill({
        json: {
          id: accountId,
          email,
          aud: "authenticated",
          role: "authenticated",
        },
      });
    },
  );
  await page.goto("/inregistrare");
  await page.getByLabel("Nume complet").fill(registrationName);
  await page.getByLabel("Adresă de e-mail").fill(email);
  await page.getByLabel("Parolă", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Creează contul", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Ți-am trimis un e-mail",
  );
  await expect(
    page.getByRole("link", { name: "Cere un link nou" }),
  ).toHaveAttribute("href", "/confirma-email");
  expect(requests).toBe(2);
});
