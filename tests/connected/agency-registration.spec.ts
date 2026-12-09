import { expect, test } from "@playwright/test";
import { demoWorkspace } from "../../src/lib/demo";

const accountId = "11111111-1111-4111-8111-111111111111";
const agencyId = "22222222-2222-4222-8222-222222222222";
const email = "agency-test@example.com";
const name = "Ana Popescu";
const agencyName = "Agenția Test";

for (const routePath of ["/agentie-imobiliara", "/inregistrare"]) {
  test(`${routePath} creates a White Label manager and opens the agency workspace`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: routePath === "/inregistrare" ? 390 : 1440,
      height: 900,
    });
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const token = `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: accountId, exp: expires, role: "authenticated", aud: "authenticated" })).toString("base64url")}.test-signature`;
    const profile = {
      ...demoWorkspace().profile,
      id: accountId,
      name,
      email,
      profile_role: "agent",
    };
    let pending = false;
    let registered = false;
    let logoPath: string | null = null;
    let metadata: unknown;
    const user = () => ({
      id: accountId,
      aud: "authenticated",
      role: "authenticated",
      is_anonymous: true,
      email: "",
      ...(pending ? { new_email: email } : {}),
      user_metadata: metadata ?? { name },
    });
    await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith("/white_label_signup_ready"))
        return route.fulfill({ json: true });
      if (url.pathname === "/auth/v1/signup") {
        expect(request.postDataJSON().email).toBeUndefined();
        return route.fulfill({
          json: {
            access_token: token,
            refresh_token: "test-refresh",
            token_type: "bearer",
            expires_at: expires,
            expires_in: 3600,
            user: user(),
          },
        });
      }
      if (url.pathname.startsWith("/storage/v1/object/agent-avatars/")) {
        logoPath = url.pathname.split("/agent-avatars/")[1];
        expect(logoPath).toMatch(
          new RegExp(`^${accountId}/[0-9a-f-]{36}\\.webp$`),
        );
        expect(request.headers()["content-type"]).toMatch(
          /^multipart\/form-data|image\/webp/,
        );
        return route.fulfill({ json: { Key: `agent-avatars/${logoPath}` } });
      }
      if (url.pathname.startsWith("/storage/v1/object/public/agent-avatars/"))
        return route.fulfill({
          path: "public/images/villa.jpg",
          contentType: "image/jpeg",
        });
      if (url.pathname === "/auth/v1/user") {
        if (request.method() === "PUT") {
          const body = request.postDataJSON();
          expect(url.searchParams.get("redirect_to")).toMatch(
            /\/confirma-email$/,
          );
          expect(body).toMatchObject({
            email,
            password: "Test-parola-12",
            data: {
              name,
              white_label_signup: { name: agencyName, logo_path: logoPath },
            },
          });
          metadata = body.data;
          pending = true;
        }
        return route.fulfill({ json: user() });
      }
      if (url.pathname.endsWith("/white_label_register")) {
        expect(pending).toBe(true);
        expect(request.headers()["authorization"]).toBe(`Bearer ${token}`);
        registered = true;
        return route.fulfill({ status: 204 });
      }
      if (url.pathname.endsWith("/white_label_access"))
        return route.fulfill({
          json: {
            invitations: [],
            agency: registered
              ? {
                  id: agencyId,
                  name: agencyName,
                  logo_path: logoPath,
                  role: "manager",
                }
              : null,
          },
        });
      if (url.pathname.endsWith("/white_label_team"))
        return route.fulfill({
          json: { invitations: [], members: [], properties: [] },
        });
      if (url.pathname.endsWith("/is_platform_admin"))
        return route.fulfill({ json: false });
      if (url.pathname === "/rest/v1/profiles")
        return route.fulfill({ json: profile });
      if (request.method() === "HEAD")
        return route.fulfill({
          status: 200,
          headers: { "content-range": "*/0" },
        });
      return route.fulfill({ json: [] });
    });

    await page.goto(routePath);
    if (routePath === "/inregistrare") {
      await expect(
        page.getByRole("radio", { name: "Proprietar / Agent" }),
      ).toBeChecked();
      await page.getByRole("radio", { name: "Agenție imobiliară" }).check();
      await expect(page).toHaveURL(/\/inregistrare$/);
    }
    await page.getByLabel("Nume și prenume").fill(name);
    await page.getByLabel("Numele agenției", { exact: true }).fill(agencyName);
    await page.getByLabel("Adresă de e-mail").fill(email);
    await page.getByLabel("Parolă", { exact: true }).fill("Test-parola-12");
    if (routePath === "/agentie-imobiliara") {
      await page
        .getByLabel("Sigla agenției", { exact: true })
        .setInputFiles("public/images/villa.jpg");
      await expect(page.getByText("villa.jpg", { exact: true })).toBeVisible();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.getByRole("button", { name: "Creează contul agenției" }).click();
    await expect(page).toHaveURL(/\/panou\/agentie$/);
    await expect(page.getByRole("heading", { name: agencyName })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Proprietățile echipei" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Identitate vizuală" }),
    ).toBeVisible();
    expect(registered).toBe(true);
    if (routePath === "/agentie-imobiliara") expect(logoPath).not.toBeNull();
    await page.reload();
    await expect(page.getByRole("heading", { name: agencyName })).toBeVisible();
  });
}
