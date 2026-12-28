import { expect, test, type BrowserContext } from "@playwright/test";
import sharp from "sharp";
import { owner, workspace } from "./workspace-fixture";
import { demoWorkspace } from "../../src/lib/demo";
import { bucharestToday } from "../../src/lib/inquiry-crm";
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

test("an ordinary agent cannot open a managed White Label workspace", async ({
  page,
}) => {
  await workspace(page, {}, [], false, "agent");
  let managedRequests = 0;
  await page.route("**/rpc/admin_white_label_workspace", (route) => {
    managedRequests++;
    return route.fulfill({ status: 403, json: { code: "42501" } });
  });
  await page.goto(`/panou/cont/${agencyOwner}/agentie`);
  await expect(
    page.getByRole("heading", {
      name: "Este necesar accesul de administrator.",
    }),
  ).toBeVisible();
  expect(managedRequests).toBe(0);
});

test("the platform administrator opens a White Label owner workspace and manages its brand and team without changing sessions", async ({
  page,
}) => {
  const session = await workspace(page, {}, [], true);
  const profile = {
    ...session.profile,
    id: agencyOwner,
    name: "Manager Agenție",
    profile_role: "agent",
    agency: agencyName,
  };
  let agency: Agency = {
    id: agencyId,
    name: agencyName,
    role: "manager",
    logo_path: null,
  };
  const member = {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Ana Agent",
    email: "ana@example.com",
  };
  const team: AgencyTeam = {
    members: [member],
    invitations: [],
    properties: [],
  };
  const managedBase = `/panou/cont/${agencyOwner}`;
  const writes: string[] = [];
  await page.route("**/api/admin/accounts?*", (route) =>
    route.fulfill({
      json: {
        accounts: [
          { ...profile, login_email: "manager@example.com", property_count: 0 },
        ],
        total: 1,
      },
    }),
  );
  await page.route("**/rpc/white_label_admin_account", (route) =>
    route.fulfill({ json: { id: agencyId, name: agencyName, active: true } }),
  );
  await page.route("**/api/admin/managed-workspace?*", (route) => {
    expect(new URL(route.request().url()).searchParams.get("owner")).toBe(
      agencyOwner,
    );
    expect(route.request().headers().authorization).toBe(
      `Bearer ${session.token}`,
    );
    return route.fulfill({ json: { profile, properties: [] } });
  });
  await page.route("**/api/admin/managed-inquiries?*", (route) =>
    route.fulfill({ json: { count: 0 } }),
  );
  await page.route("**/rpc/admin_white_label_workspace", (route) => {
    const body = route.request().postDataJSON();
    expect(body.p_owner).toBe(agencyOwner);
    expect(route.request().headers().authorization).toBe(
      `Bearer ${session.token}`,
    );
    if (body.p_method === "white_label_access")
      return route.fulfill({ json: { agency, invitations: [] } });
    if (body.p_method === "white_label_team")
      return route.fulfill({ json: team });
    expect(body.p_method).toBe("white_label_manage");
    writes.push(body.p_params.p_action);
    if (body.p_params.p_action === "brand")
      agency = {
        ...agency,
        name: body.p_params.p_name,
        logo_path: body.p_params.p_logo_path,
      };
    if (body.p_params.p_action === "cancel_invitation")
      team.invitations = team.invitations.filter(
        (i) => i.id !== body.p_params.p_target,
      );
    return route.fulfill({ body: "null", contentType: "application/json" });
  });
  await page.route("**/storage/v1/object/agent-avatars/**", (route) => {
    expect(new URL(route.request().url()).pathname).toContain(
      `/agent-avatars/${agencyOwner}/`,
    );
    expect(route.request().headers().authorization).toBe(
      `Bearer ${session.token}`,
    );
    return route.fulfill({
      json: { Key: new URL(route.request().url()).pathname },
    });
  });
  await page.route("**/api/agency/invitations", (route) => {
    const body = route.request().postDataJSON();
    expect(body.owner).toBe(agencyOwner);
    expect(body.email).toBe("invited@example.com");
    expect(route.request().headers().authorization).toBe(
      `Bearer ${session.token}`,
    );
    team.invitations = [
      {
        id: "55555555-5555-4555-8555-555555555555",
        email: body.email,
        expires_at: expires,
      },
    ];
    return route.fulfill({ json: { saved: true, emailed: true } });
  });
  await page.goto("/panou/administrare");
  await page
    .getByRole("button", { name: "White Label pentru manager@example.com" })
    .click();
  await page.getByRole("link", { name: "Deschide White Label" }).click();
  await expect(page).toHaveURL(`${managedBase}/agentie`);
  await expect(
    page.getByRole("heading", { name: agencyName, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Agenția contului", exact: true }),
  ).toHaveAttribute("href", `${managedBase}/agentie`);
  await expect(
    page.getByRole("link", { name: "Vezi spațiul de lucru" }),
  ).toHaveAttribute("href", `/panou/cont/${member.id}`);
  await page.getByRole("button", { name: "Identitate vizuală" }).click();
  await page.getByLabel("Numele agenției").fill("Agenția Administrată");
  const logo = await sharp({
    create: { width: 120, height: 40, channels: 3, background: "#124030" },
  })
    .png()
    .toBuffer();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "sigla.png", mimeType: "image/png", buffer: logo });
  await page.getByRole("button", { name: "Salvează identitatea" }).click();
  await expect(
    page.getByRole("heading", { name: "Agenția Administrată", exact: true }),
  ).toBeVisible();
  expect(agency.logo_path).toMatch(new RegExp(`^${agencyOwner}/.*\\.webp$`));
  await page.getByRole("button", { name: "Echipă", exact: true }).click();
  await page.getByLabel("E-mailul agentului").fill("invited@example.com");
  await page
    .getByRole("button", { name: "Trimite pe email", exact: true })
    .click();
  await expect(
    page.getByText("invited@example.com", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retrage invitația" }).click();
  await expect(
    page.getByText("invited@example.com", { exact: true }),
  ).toHaveCount(0);
  expect(writes).toEqual(["brand", "cancel_invitation"]);
  await page
    .getByRole("link", { name: "Înapoi la contul meu", exact: true })
    .click();
  await expect(page).toHaveURL("/panou");
});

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
    public_slug: "agentia-verde",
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
  team.invitations = [];
  team.members.push({
    id: agencyOwner,
    name: "Agent nou",
    email: invitedEmail,
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const memberRow = page
    .getByRole("listitem")
    .filter({ hasText: invitedEmail });
  await expect(
    memberRow.getByRole("button", { name: "Șterge agentul Agent nou" }),
  ).toBeVisible();
  await expect(
    memberRow.getByRole("button", { name: "Retrage invitația" }),
  ).toHaveCount(0);
  const publicPage = page.getByRole("link", { name: "Pagina agenției" });
  await expect(publicPage).toHaveAttribute(
    "href",
    "/agentie-imobiliara/agentia-verde",
  );
  await expect(publicPage).toHaveAttribute("target", "_blank");
  await expect(publicPage).toHaveAttribute("rel", "noopener");
  const [publicWindow] = await Promise.all([
    page.waitForEvent("popup"),
    publicPage.click(),
  ]);
  await expect(publicWindow).toHaveURL(/\/agentie-imobiliara\/agentia-verde$/);
  await expect(publicWindow.locator(".agency-public-header")).toContainText(
    agencyName,
  );
  await publicWindow.close();

  await page.getByRole("button", { name: "Proprietățile echipei" }).click();
  await expect(
    page.getByRole("link", { name: "Vezi prezentarea" }),
  ).toHaveAttribute("href", "/white-label-test-editorial");
  await page.getByRole("button", { name: "Identitate vizuală" }).click();
  await expect(page.getByText("Alege fișier", { exact: true })).toBeVisible();
  await expect(page.getByText("Nici un fișier ales")).toBeVisible();
  const whiteLogo = await sharp({
    create: { width: 360, height: 100, channels: 4, background: "#0000" },
  })
    .composite([
      {
        input: {
          create: { width: 320, height: 58, channels: 4, background: "#fff" },
        },
        gravity: "center",
      },
    ])
    .webp({ lossless: true })
    .toBuffer();
  await page.route("**/storage/v1/object/public/agent-avatars/**", (route) =>
    route.fulfill({
      body: whiteLogo,
      contentType: "image/webp",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.getByLabel("Încarcă sigla").setInputFiles({
    name: "sigla-alba.webp",
    mimeType: "image/webp",
    buffer: whiteLogo,
  });
  await expect(
    page.getByText("sigla-alba.webp", { exact: true }),
  ).toBeVisible();
  await expect(page.getByAltText("Previzualizarea siglei")).toHaveCSS(
    "filter",
    "brightness(0)",
  );
  await page.getByRole("button", { name: "Salvează identitatea" }).click();
  const sidebarLogo = page.locator(".sidebar .agency-wordmark img");
  await expect(sidebarLogo).toHaveAttribute("src", /agent-avatars/);
  await expect(sidebarLogo).toHaveCSS("filter", "brightness(0)");
  await expect(sidebarLogo).toHaveCSS("height", "40px");
  await expect(sidebarLogo).toHaveCSS("max-width", "156px");
  await expect(page.getByText("Nici un fișier ales")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("agency manager can manage the agent's listings and consult their inbox, calendar and CRM", async ({
  page,
}) => {
  await workspace(
    page,
    { title: "Proprietatea administratorului" },
    [],
    false,
    "agent",
  );
  const member = { id: agencyOwner, name: "Ana Agent", email: invitedEmail };
  let listing = {
    ...demoWorkspace().properties[0],
    id: "a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1",
    owner_id: member.id,
    title: "Proprietatea Anei",
    status: "draft" as const,
  };
  const lead = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    property_id: listing.id,
    name: "Clientul Anei",
    email: "client@example.com",
    phone: "0712345678",
    message: "Vreau să văd proprietatea.",
    read_at: null,
    created_at: "2026-12-01T10:00:00Z",
    crm_stage: "scheduled",
    viewing_scheduled_on: bucharestToday(),
    viewing_scheduled_time: "14:00",
  };
  const agency: Agency = {
    id: agencyId,
    name: agencyName,
    role: "manager",
    logo_path: null,
  };
  await page.route("**/rpc/white_label_access", (route) =>
    route.fulfill({ json: { agency, invitations: [] } }),
  );
  await page.route("**/rpc/white_label_team", (route) =>
    route.fulfill({
      json: { members: [member], invitations: [], properties: [] },
    }),
  );
  let removed = false;
  let deleted = false;
  await page.route("**/rpc/white_label_manage_property", (route) => {
    const body = route.request().postDataJSON();
    expect(body.p_agent).toBe(member.id);
    expect(body.p_id).toBe(listing.id);
    if (body.p_action === "read")
      return route.fulfill({
        json: {
          property: listing,
          profile: {
            ...demoWorkspace().profile,
            ...member,
            profile_role: "agent",
          },
          brand: agency,
        },
      });
    if (body.p_action === "save") {
      expect(body.p_revision).toBe(listing.updated_at);
      expect(body.p_fields.title).toBe("Proprietatea Anei, actualizată");
      expect(body.p_fields.template).toBe("minimal");
      listing = {
        ...listing,
        title: body.p_fields.title,
        template: body.p_fields.template,
        updated_at: new Date().toISOString(),
      };
      return route.fulfill({ json: listing });
    }
    expect(body.p_action).toBe("delete");
    deleted = true;
    return route.fulfill({ json: true });
  });
  await page.route("**/api/agency/agent-workspace?*", (route) => {
    expect(route.request().method()).toBe("GET");
    const url = new URL(route.request().url());
    expect(url.searchParams.get("agent")).toBe(member.id);
    if (removed)
      return route.fulfill({
        status: 404,
        json: { error: "Agentul selectat nu este disponibil în echipa ta." },
      });
    return route.fulfill({
      json:
        url.searchParams.get("section") === "inquiries"
          ? { member, inquiries: [lead] }
          : {
              member,
              properties: deleted ? [] : [listing],
              canManageProperties: true,
            },
    });
  });
  await page.goto("/panou");
  await page.getByRole("button", { name: /Spațiul meu de lucru/ }).click();
  const picker = page.getByRole("dialog", { name: "Alege un agent" });
  await expect(picker.getByRole("link", { name: /Ana Agent/ })).toBeVisible();
  const search = picker.getByRole("searchbox", { name: "Caută agenți" });
  const [field, icon] = await Promise.all([
    search.boundingBox(),
    picker.locator(".admin-account-search svg").boundingBox(),
  ]);
  expect(icon!.x).toBeGreaterThan(field!.x + field!.width);
  expect(
    Math.abs(icon!.y + icon!.height / 2 - (field!.y + field!.height / 2)),
  ).toBeLessThan(2);
  await search.fill("alta");
  await expect(picker.getByText("Nu am găsit agenți.")).toBeVisible();
  await picker.getByRole("searchbox", { name: "Caută agenți" }).fill("ana");
  await picker.getByRole("link", { name: /Ana Agent/ }).click();
  await expect(page.getByRole("heading", { name: "Ana Agent" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Proprietatea Anei" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Proprietatea administratorului" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Editează site-ul" }),
  ).toHaveCount(0);
  const propertyCard = page.locator(".property-card");
  await expect(
    propertyCard.getByText("Descriere", { exact: true }),
  ).toHaveCount(0);
  const previewHref = `/previzualizare/agentie/${member.id}/${listing.id}`;
  await expect(
    propertyCard.getByRole("link", { name: "Vezi proprietatea" }),
  ).toHaveAttribute("href", previewHref);
  await propertyCard
    .getByRole("link", { name: "Editează", exact: true })
    .click();
  await page
    .getByLabel("Titlul proprietății")
    .fill("Proprietatea Anei, actualizată");
  await expect(
    page.getByRole("heading", { name: "Adaugă fotografiile" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Alege prezentarea" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^The Heritage/ }).click();
  await page
    .getByRole("button", { name: "Previzualizează proprietatea" })
    .click();
  await expect(page).toHaveURL(previewHref);
  await expect(
    page.getByRole("heading", { name: listing.title, exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Înapoi la editor" }).click();
  await page.locator("a.back-link").click();
  await expect(
    propertyCard.getByRole("heading", { name: listing.title }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Mesaje, Calendar și CRM" }).click();
  await expect(page.getByText("Vreau să văd proprietatea.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Marchează mesajul/ }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "Calendar" }).click();
  await expect(page.getByText("Clientul Anei", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "CRM" }).click();
  await page
    .getByRole("button", { name: "Deschide solicitarea de la Clientul Anei" })
    .click();
  const details = page.getByRole("dialog", { name: "Clientul Anei" });
  await expect(details.getByText(/Programare salvată/)).toBeVisible();
  await expect(
    details.getByRole("button", { name: "Salvează programarea" }),
  ).toHaveCount(0);
  await details
    .getByRole("button", { name: "Închide detaliile solicitării" })
    .click();
  await expect(
    page.getByRole("combobox", { name: /Mută solicitarea/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Proprietăți", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await propertyCard
    .getByRole("button", { name: /Șterge proprietatea/ })
    .click();
  await expect(
    page.getByText("Agentul nu are încă proprietăți."),
  ).toBeVisible();
  expect(deleted).toBe(true);

  removed = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByText("Agentul selectat nu este disponibil în echipa ta."),
  ).toBeVisible();
  await expect(page.getByText("Clientul Anei", { exact: true })).toHaveCount(0);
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
  await page.getByRole("button", { name: "Intră în echipă" }).click();
  await expect(page).toHaveURL(/\/panou\/profil$/);
  await expect(page.locator(".profile-role-field")).toContainText(agencyName);
  await page.getByRole("link", { name: "Echipa mea" }).click();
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
  await expect(
    page.getByRole("button", { name: /Spațiul meu de lucru/ }),
  ).toHaveCount(0);
  await page.goto(`/panou/agentie/agenti/${agencyOwner}`);
  await expect(
    page.getByRole("heading", {
      name: "Este necesar accesul de administrator al agenției.",
    }),
  ).toBeVisible();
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

for (const legacy of [true, false]) {
  test(
    legacy
      ? "legacy invitation signup uses the original confirmation e-mail and opens the agency profile"
      : "new invitation signup uses one email and opens the agency profile",
    async ({ page, browser }) => {
      const invite = {
        id: agencyId,
        agency_name: agencyName,
        expires_at: expires,
      };
      const logoPath = `${agencyOwner}/${agencyId}.webp`;
      const profile = {
        ...demoWorkspace().profile,
        id: owner,
        email: invitedEmail,
      };
      const expiry = Math.floor(Date.now() / 1000) + 3600;
      const jwt = [
        { alg: "HS256", typ: "JWT" },
        {
          sub: owner,
          exp: expiry,
          role: "authenticated",
          aud: "authenticated",
        },
      ]
        .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
        .join(".");
      const tokenHash = "a".repeat(56);
      const proof = "x".repeat(43);
      let metadata: Record<string, unknown> = {};
      let verified = false;
      let registered = false;
      let joined = false;
      const user = () => ({
        id: owner,
        aud: "authenticated",
        email: verified ? invitedEmail : "",
        is_anonymous: !verified,
        email_confirmed_at: verified ? "2026-12-08T10:00:00Z" : null,
        new_email: registered && !verified ? invitedEmail : "",
        user_metadata: metadata,
      });
      const session = () => ({
        access_token: `${jwt}.test-signature`,
        refresh_token: "test-refresh",
        token_type: "bearer",
        expires_at: expiry,
        expires_in: 3600,
        user: user(),
      });
      async function mockInvitation(context: BrowserContext) {
        await context.route(
          /https:\/\/[^/]+\.supabase\.co\//,
          async (route) => {
            const request = route.request();
            const url = new URL(request.url());
            switch (url.pathname) {
              case "/auth/v1/signup":
                expect(legacy).toBe(true);
                return route.fulfill({ json: session() });
              case "/auth/v1/user":
                if (request.method() === "PUT") {
                  const body = request.postDataJSON();
                  expect(legacy).toBe(true);
                  expect(body.email).toBe(invitedEmail);
                  expect(registered).toBe(false);
                  expect(body.data).toMatchObject({
                    white_label_invitation_id: agencyId,
                  });
                  metadata = body.data;
                  registered = true;
                }
                return route.fulfill({ json: user() });
              case "/auth/v1/verify":
                expect(legacy).toBe(true);
                expect(request.postDataJSON()).toMatchObject({
                  token_hash: tokenHash,
                  type: "email_change",
                });
                verified = true;
                return route.fulfill({ json: session() });
              case "/auth/v1/token":
                expect(legacy).toBe(false);
                expect(verified).toBe(true);
                expect(url.searchParams.get("grant_type")).toBe("password");
                expect(request.postDataJSON()).toMatchObject({
                  email: invitedEmail,
                  password: "Parola-de-test-12",
                });
                return route.fulfill({ json: session() });
              case "/rest/v1/rpc/white_label_invitation_preview":
                return route.fulfill({
                  json: {
                    ...invite,
                    email: invitedEmail,
                    existing_account: false,
                  },
                });
              case "/rest/v1/rpc/white_label_access":
                return route.fulfill({
                  json: {
                    agency: joined
                      ? {
                          id: agencyId,
                          name: agencyName,
                          role: "agent",
                          logo_path: logoPath,
                        }
                      : null,
                    invitations: verified && !joined ? [invite] : [],
                  },
                });
              case "/rest/v1/rpc/white_label_accept":
                expect(verified).toBe(true);
                expect(joined).toBe(false);
                expect(request.postDataJSON()).toEqual({
                  p_invitation: agencyId,
                });
                joined = true;
                return route.fulfill({ status: 204 });
              case "/rest/v1/rpc/is_platform_admin":
                return route.fulfill({ json: false });
              case "/rest/v1/profiles":
                return route.fulfill({
                  json: { ...profile, profile_role: joined ? "agent" : null },
                });
              default:
                if (url.pathname.startsWith("/storage/"))
                  return route.fulfill({
                    path: "public/images/discovery/apartament.webp",
                  });
                return route.fulfill({ json: [] });
            }
          },
        );
      }
      await mockInvitation(page.context());
      await page.route("**/api/agency/invitations/register", (route) => {
        expect(legacy).toBe(false);
        expect(route.request().postDataJSON()).toEqual({
          invitationId: agencyId,
          proof,
          name: "Agent Test",
          password: "Parola-de-test-12",
        });
        metadata = { white_label_invitation_id: agencyId };
        verified = true;
        return route.fulfill({ status: 201, json: { created: true } });
      });
      await page.goto(
        `/autentificare?actiune=agentie#invitatie=${agencyId}${legacy ? "" : `&acces=${proof}`}`,
      );
      await page.getByLabel("Nume complet").fill("Agent Test");
      await page.getByLabel("Alege o parolă").fill("Parola-de-test-12");
      await page
        .getByRole("button", { name: "Creează contul și acceptă invitația" })
        .click();
      await expect(page).toHaveURL(/\/panou\/profil$/);
      await expect(page.locator(".profile-role-field")).toContainText(
        `Agent imobiliar · ${agencyName}`,
      );
      await expect(page.locator(".profile-role-field select")).toHaveCount(0);
      await expect(
        page.getByText("Deschide mesajul de confirmare primit", {
          exact: false,
        }),
      ).toHaveCount(legacy ? 1 : 0);
      await expect(
        page.getByRole("link", { name: "Confirmă invitația" }),
      ).toHaveCount(0);
      expect(joined).toBe(!legacy);

      const emailBrowser = legacy
        ? await browser.newContext({
            baseURL: new URL(page.url()).origin,
          })
        : undefined;
      try {
        const confirmation = emailBrowser ? await emailBrowser.newPage() : page;
        if (emailBrowser) {
          await mockInvitation(emailBrowser);
          await confirmation.goto(
            `/confirma-email#token_hash=${tokenHash}&type=email_change`,
          );
        }
        await expect(confirmation).toHaveURL(/\/panou\/profil$/);
        await expect(
          confirmation
            .locator(".sidebar")
            .getByRole("img", { name: agencyName }),
        ).toHaveAttribute("src", new RegExp(logoPath + "$"));
        await expect(
          confirmation.getByRole("link", { name: "Echipa mea" }),
        ).toBeVisible();
        expect(joined).toBe(true);
        await expect(confirmation.locator(".profile-role-field")).toContainText(
          `Agent imobiliar · ${agencyName}`,
        );
        await expect(
          confirmation.getByRole("button", { name: "Schimbă tipul de profil" }),
        ).toHaveCount(0);
        await confirmation.getByRole("link", { name: "Echipa mea" }).click();
        await confirmation
          .getByRole("link", { name: "Mesaje, Calendar și CRM" })
          .click();
        await expect(
          confirmation.getByRole("tab", { name: "Calendar" }),
        ).toBeVisible();
        await expect(
          confirmation.getByRole("tab", { name: "CRM" }),
        ).toBeVisible();
        await confirmation.getByRole("link", { name: "Echipa mea" }).click();
        await expect(confirmation).toHaveURL(/\/panou\/agentie$/);
        await confirmation.reload();
        await expect(
          confirmation.getByRole("heading", { name: agencyName }),
        ).toBeVisible();
      } finally {
        await emailBrowser?.close();
      }
    },
  );
}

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
    const footer = page.locator(".property-footer");
    const agencyLink = footer.getByRole("link", { name: agencyName });
    const agencyLogo = agencyLink.locator(".agency-footer-logo");
    await expect(agencyLogo).toBeVisible();
    await expect(agencyLogo).toHaveCSS("height", "42px");
    await expect(footer.getByText(agencyName, { exact: true })).toHaveCount(0);
    if (theme === "editorial") {
      const nav = page.locator(".estate-nav");
      const logo = nav.getByAltText(agencyName);
      await expect(logo).toHaveCSS("height", "48px");
      const [logoBox, menuBox] = await Promise.all([
        logo.boundingBox(),
        nav.locator("nav").boundingBox(),
      ]);
      expect(logoBox!.y + logoBox!.height / 2).toBeCloseTo(
        menuBox!.y + menuBox!.height / 2,
        0,
      );
    }
    const credit = footer.locator(".footer-brand");
    const platformName = credit.locator(".footer-brand-name strong");
    const platformLogo = credit.locator("img");
    await expect(credit).toBeVisible();
    await expect(platformName).toBeVisible();
    await expect(page.locator("#contact")).toContainText(agencyName);
    if (theme === "editorial")
      await expect(
        page.locator("#contact .estate-agent-identity > span"),
      ).toHaveText(agencyName);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(platformName).toBeHidden();
    await expect(credit.locator(".footer-brand-credit")).toBeHidden();
    await expect(platformLogo).toBeVisible();
    await expect(platformLogo).toHaveCSS("height", "28px");
    await expect(agencyLogo).toHaveCSS("height", "34px");
    const [identity, platform] = await Promise.all([
      agencyLogo.boundingBox(),
      credit.boundingBox(),
    ]);
    expect(platform!.x).toBeGreaterThan(identity!.x + identity!.width);
    await page.goto(`/white-label-no-logo-test-${theme}`);
    await expect(agencyLink).toHaveText(agencyName);
    await expect(agencyLink).toHaveCSS("font-size", "17px");
    await expect(footer.locator(".agency-footer-logo")).toHaveCount(0);
    await expect(platformName).toBeHidden();
    await expect(platformLogo).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(agencyLink).toHaveCSS("font-size", "20px");
  }
  await page.goto("/p/white-label-test-editorial/tiparire");
  await expect(page.getByAltText(agencyName)).toBeVisible();
  await page.goto("/photos-test-editorial");
  await expect(page.locator(".property-footer .footer-brand")).toBeVisible();
});

test("published property logos follow the header and footer backgrounds", async ({
  page,
}) => {
  const logo = (fill: string) =>
    sharp(
      Buffer.from(
        `<svg width="240" height="56" xmlns="http://www.w3.org/2000/svg"><path fill="${fill}" d="M10 28 30 9 50 28v19H10z"/><text x="60" y="39" font-family="sans-serif" font-size="25" font-weight="bold" fill="${fill}">Agenția Verde</text></svg>`,
      ),
    )
      .webp({ lossless: true })
      .toBuffer();
  const whiteLogo = await logo("white");
  const blackLogo = await logo("black");
  let artwork = whiteLogo;
  await page.route("**/storage/v1/object/public/agent-avatars/**", (route) =>
    route.fulfill({
      body: artwork,
      contentType: "image/webp",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  const header = page.locator("header .property-agency-logo");
  const footer = page.locator(".property-footer .property-agency-logo");
  for (const theme of ["editorial", "minimal", "panorama"]) {
    await page.setViewportSize({ width: 1440, height: 900 });
    artwork = whiteLogo;
    await page.goto(`/white-label-test-${theme}`);
    await expect(header).toHaveCSS(
      "filter",
      theme === "panorama" ? "brightness(0)" : "none",
    );
    await expect(footer).toHaveCSS("filter", "brightness(0)");
    artwork = blackLogo;
    await page.goto(`/white-label-dark-test-${theme}`);
    await expect(header).toHaveCSS("filter", "brightness(0) invert(1)");
    await expect(footer).toHaveCSS("filter", "brightness(0) invert(1)");
    await expect(header).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(footer).toHaveCSS(
      "filter",
      theme === "panorama" ? "brightness(0) invert(1)" : "none",
    );
    await expect(page.locator(".footer-brand")).toBeVisible();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  artwork = await sharp(
    Buffer.from(
      '<svg width="240" height="56" xmlns="http://www.w3.org/2000/svg"><path fill="#132450" d="M10 28 30 9 50 28v19H10z"/><text x="60" y="39" font-family="sans-serif" font-size="25" font-weight="bold" fill="#511b37">Agenția Verde</text></svg>',
    ),
  )
    .webp({ lossless: true })
    .toBuffer();
  await page.goto("/white-label-dark-test-panorama");
  await expect(header).toHaveCSS("background-color", "rgb(247, 247, 241)");
  await expect(header).toHaveCSS("filter", "none");
  artwork = await sharp({
    create: { width: 240, height: 56, channels: 3, background: "#dba175" },
  })
    .webp()
    .toBuffer();
  await page.goto("/white-label-dark-test-panorama");
  await expect(header).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(header).toHaveCSS("filter", "none");
});
