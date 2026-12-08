import { expect, test } from "@playwright/test";
import { owner, workspace } from "./workspace-fixture";
import type {
  Agency,
  AgencyGrant,
  AgencyTeam,
} from "../../src/lib/white-label";

const agencyId = "22222222-2222-4222-8222-222222222222";
const agencyName = "Agenția Verde";
const agencyOwner = "33333333-3333-4333-8333-333333333333";
const invitedEmail = "agent@example.com";
const expires = "2030-01-01T10:00:00Z";

test("the platform administrator can activate and suspend an agency account", async ({
  page,
}) => {
  await workspace(page, {}, [], true);
  let grant: AgencyGrant | null = null;
  await page.route("**/api/admin/accounts?*", (route) =>
    route.fulfill({
      json: {
        accounts: [
          {
            id: agencyOwner,
            name: "Manager Agenție",
            login_email: "manager@example.com",
            agency: agencyName,
            property_count: 0,
          },
        ],
        total: 1,
      },
    }),
  );
  await page.route("**/rpc/white_label_admin_account", (route) => {
    const body = route.request().postDataJSON();
    expect(body.p_owner).toBe(agencyOwner);
    if (typeof body.p_active === "boolean")
      grant = { id: agencyId, name: agencyName, active: body.p_active };
    return route.fulfill({
      body: JSON.stringify(grant),
      contentType: "application/json",
    });
  });
  await page.goto("/panou/administrare");
  await page
    .getByRole("button", { name: "White Label pentru manager@example.com" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Acces White Label" });
  await expect(dialog.getByLabel("Numele agenției")).toHaveValue(agencyName);
  await dialog.getByRole("button", { name: "Activează White Label" }).click();
  await expect(dialog.getByRole("status")).toContainText("Acces activ");
  await dialog.getByRole("button", { name: "Suspendă accesul" }).click();
  await expect(dialog.getByRole("status")).toContainText("Acces suspendat");
});

test("an agency manager can invite agents, view their listings and save a logo", async ({
  page,
}) => {
  await workspace(page, {}, [], false, "agent");
  const agency: Agency = {
    id: agencyId,
    name: agencyName,
    role: "manager",
    logo_path: null,
  };
  const team: AgencyTeam = {
    members: [{ id: agencyOwner, name: "Ana Agent", email: "ana@example.com" }],
    invitations: [],
    properties: [
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        title: "Apartament de vânzare",
        agent_name: "Ana Agent",
        status: "published",
        public_path: "/white-label-test-editorial",
      },
    ],
  };
  await page.route("**/rpc/white_label_access", (route) =>
    route.fulfill({ json: { agency, invitations: [] } }),
  );
  await page.route("**/rpc/white_label_team", (route) =>
    route.fulfill({ json: team }),
  );
  await page.route("**/api/agency/invitations", (route) => {
    const body = route.request().postDataJSON();
    expect(body.requestId).toBeTruthy();
    if (body.email) {
      expect(body.email).toBe(invitedEmail);
      team.invitations.push({
        id: agencyId,
        email: invitedEmail,
        expires_at: expires,
      });
      return route.fulfill({
        json: {
          saved: true,
          emailed: false,
          error: "Invitația este salvată. Poți reîncerca trimiterea din listă.",
        },
      });
    }
    expect(body.invitationId).toBe(agencyId);
    return route.fulfill({ json: { saved: true, emailed: true } });
  });
  await page.route("**/rpc/white_label_manage", (route) => {
    const body = route.request().postDataJSON();
    if (body.p_action === "remove_member") {
      expect(body.p_target).toBe(agencyOwner);
      team.members = [];
      return route.fulfill({ status: 204 });
    }
    expect(body.p_action).toBe("brand");
    expect(body.p_logo_path).toMatch(
      new RegExp("^" + owner + "/[a-f0-9-]+[.]webp$"),
    );
    agency.logo_path = body.p_logo_path;
    return route.fulfill({ status: 204 });
  });
  await page.goto("/panou");
  await page.getByRole("link", { name: "Agenția mea" }).click();
  await page.getByLabel("E-mailul agentului").fill(invitedEmail);
  await page
    .locator("form")
    .getByRole("button", { name: "Trimite pe email" })
    .click();
  await expect(page.getByText(invitedEmail)).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: "Invitația este salvată" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copiază invitația" }),
  ).toHaveCount(0);
  const invitationRow = page
    .getByRole("listitem")
    .filter({ hasText: invitedEmail });
  await invitationRow.getByRole("button", { name: "Trimite pe email" }).click();
  await expect(
    page.getByText("Invitația a fost trimisă prin e-mail."),
  ).toBeVisible();
  await expect(
    invitationRow.getByRole("button", { name: "Retrage invitația" }),
  ).toBeVisible();
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Agentul își păstrează contul");
    await dialog.accept();
  });
  await page.getByRole("button", { name: "Șterge agentul Ana Agent" }).click();
  await expect(page.getByText("ana@example.com")).toHaveCount(0);
  await page.getByRole("button", { name: "Proprietățile echipei" }).click();
  await expect(
    page.getByRole("link", { name: "Vezi prezentarea" }),
  ).toHaveAttribute("href", "/white-label-test-editorial");
  await page.getByRole("button", { name: "Identitate vizuală" }).click();
  await page
    .getByLabel("Încarcă sigla")
    .setInputFiles("public/images/discovery/apartament.webp");
  await expect(page.getByAltText("Previzualizarea siglei")).toBeVisible();
  await page.getByRole("button", { name: "Salvează identitatea" }).click();
  await expect(page.locator(".sidebar .agency-wordmark img")).toHaveAttribute(
    "src",
    /agent-avatars/,
  );

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("an invited agent accepts the invitation and keeps the existing agent tools", async ({
  page,
}) => {
  await workspace(page, {}, [], false, "agent");
  const agency: Agency = {
    id: agencyId,
    name: agencyName,
    role: "agent",
    logo_path: null,
  };
  let joined = false;
  await page.route("**/rpc/white_label_access", (route) =>
    route.fulfill({
      json: joined
        ? { agency, invitations: [] }
        : {
            agency: null,
            invitations: [
              { id: agencyId, agency_name: agencyName, expires_at: expires },
            ],
          },
    }),
  );
  await page.route("**/rpc/white_label_accept", (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_invitation: agencyId });
    joined = true;
    return route.fulfill({ status: 204 });
  });
  await page.goto("/autentificare?actiune=agentie");
  await expect(page).toHaveURL(new RegExp("/panou/agentie$"));
  await page.getByRole("button", { name: "Acceptă invitația" }).click();
  await expect(page.getByRole("heading", { name: agencyName })).toBeVisible();
  await expect(page.getByRole("link", { name: "Echipa mea" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Mesaje, Calendar și CRM" }),
  ).toHaveAttribute("href", "/panou/mesaje");
  await expect(
    page.getByRole("button", { name: "Identitate vizuală" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Șterge agentul" }),
  ).toHaveCount(0);
});

test("the emailed invitation opens signup with a fixed address and recognizes an existing account", async ({
  page,
}) => {
  let existing = false;
  await page.route("**/rpc/white_label_invitation_preview", (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_invitation: agencyId });
    return route.fulfill({
      json: {
        email: invitedEmail,
        agency_name: agencyName,
        existing_account: existing,
      },
    });
  });
  const link = "/autentificare?actiune=agentie#invitatie=" + agencyId;
  await page.goto(link);
  await expect(
    page.getByRole("heading", { name: "Creează-ți contul de agent" }),
  ).toBeVisible();
  const emailField = page.getByLabel("Adresă de e-mail");
  await expect(emailField).toHaveValue(invitedEmail);
  await expect(emailField).not.toBeEditable();
  await expect(page.getByLabel("Nume complet")).toBeEditable();
  await expect(page.getByLabel("Alege o parolă")).toHaveAttribute(
    "autocomplete",
    "new-password",
  );

  existing = true;
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Autentificare", exact: true }),
  ).toBeVisible();
  await expect(emailField).toHaveValue(invitedEmail);
  await expect(page.getByLabel("Nume complet")).toHaveCount(0);
  await expect(page.getByLabel("Parolă", { exact: true })).toHaveAttribute(
    "autocomplete",
    "current-password",
  );
});

test("published white label listings use the agency wordmark in every theme and in print", async ({
  page,
}) => {
  await page.route("**/storage/v1/object/public/agent-avatars/**", (route) =>
    route.fulfill({
      path: "public/images/discovery/apartament.webp",
      contentType: "image/webp",
    }),
  );
  for (const theme of ["editorial", "minimal", "panorama"]) {
    await page.goto("/white-label-test-" + theme);
    await expect(page.getByAltText(agencyName)).toBeVisible();
    await expect(
      page.locator(".property-footer .agency-footer-logo"),
    ).toBeVisible();
    await expect(page.locator(".property-footer .footer-brand")).toHaveCount(0);
    await expect(page.locator("#contact")).toContainText(agencyName);
  }
  await page.goto("/p/white-label-test-editorial/tiparire");
  await expect(page.getByAltText(agencyName)).toBeVisible();
  await page.goto("/photos-test-editorial");
  await expect(page.locator(".property-footer .footer-brand")).toBeVisible();
});
