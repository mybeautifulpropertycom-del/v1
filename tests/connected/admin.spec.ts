import { expect, test, type Page } from "@playwright/test";
import { workspace, id, owner } from "./workspace-fixture";
import { propertyStorySource } from "../../src/lib/property-story";
import { storyFixture } from "../story-fixture";
import type { Profile, Property } from "../../src/lib/model";

test("administrator selects an owner, uploads, publishes, edits and deletes within that workspace", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const session = await workspace(page, {}, [], true);
  const seller: Profile = {
    ...session.profile,
    id: "22222222-2222-4222-8222-222222222222",
    name: "Radu Proprietar",
    email: "radu@example.com",
    profile_role: "owner",
    agency: "",
  };
  let managed: Property | undefined;
  const base = `/panou/cont/${seller.id}`;
  let upload = "";
  let publications = 0;
  await page.route(/\/storage\/v1\/object\/property-images\//, (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().headers().authorization).toBe(
      `Bearer ${session.token}`,
    );
    upload = new URL(route.request().url()).pathname;
    expect(upload).toContain(`/property-images/${seller.id}/`);
    return route.fulfill({ json: { Key: upload } });
  });
  await page.route("**/_next/image?**", (route) =>
    route.fulfill({
      path: "public/images/villa.jpg",
      contentType: "image/jpeg",
    }),
  );
  await page.route("**/api/property-story", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      propertyId: managed!.id,
      ownerId: seller.id,
    });
    return route.fulfill({
      json: {
        draft: storyFixture(managed!),
        source: propertyStorySource(managed!),
      },
    });
  });
  await page.route("**/api/billing/checkout**", (route) => {
    throw new Error(
      `The managed editor contacted Stripe: ${route.request().url()}`,
    );
  });
  await page.route("**/api/admin/**", async (route) => {
    expect(route.request().headers().authorization).toBe(
      `Bearer ${session.token}`,
    );
    const url = new URL(route.request().url());
    const body = route.request().postDataJSON();
    switch (url.pathname.split("/").pop()) {
      case "accounts":
        expect(url.searchParams.get("managed")).toBe("1");
        return route.fulfill({
          json: {
            accounts: [{ ...seller, login_email: seller.email }],
            total: 1,
          },
        });
      case "managed-workspace":
        if (body) {
          expect(body.owner).toBe(seller.id);
          expect(body.property.owner_id).toBe(seller.id);
          expect(body.expectedUpdatedAt).toBe(managed?.updated_at ?? null);
          managed = body.property;
          return route.fulfill({ json: { property: managed } });
        }
        expect(url.searchParams.get("owner")).toBe(seller.id);
        return route.fulfill({
          json: url.searchParams.has("property")
            ? { property: managed }
            : { profile: seller, properties: managed ? [managed] : [] },
        });
      case "managed-inquiries":
        expect(url.searchParams.get("owner")).toBe(seller.id);
        return route.fulfill({ json: { count: 0 } });
      case "properties":
        expect(url.searchParams.get("owner")).toBe(seller.id);
        expect(url.searchParams.get("id")).toBe(managed!.id);
        return route.fulfill({
          json: {
            property: managed,
            profile: seller,
            packageLocked: false,
            videoIncluded: false,
          },
        });
      case "publish":
        expect(body).toMatchObject({
          propertyId: managed!.id,
          ownerId: seller.id,
          package: "photos",
        });
        managed!.status = "published";
        publications++;
        return route.fulfill({
          json: { published: true, videoIncluded: false },
        });
      case "delete":
        expect(body).toEqual({
          kind: "property",
          id: managed!.id,
          ownerId: seller.id,
        });
        managed = undefined;
        return route.fulfill({ json: { deleted: true, queued: true } });
      default:
        throw new Error(`Unexpected request ${url.pathname}`);
    }
  });
  await page.goto("/panou");
  await page
    .getByRole("button", { name: /Spațiul meu de lucru.*Administrator/ })
    .click();
  const picker = page.getByRole("dialog", { name: "Alege un cont" });
  await picker.getByRole("searchbox", { name: "Caută conturi" }).fill("Radu");
  await picker
    .getByRole("link", { name: /Radu Proprietar.*Proprietar/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`${base}$`));
  await expect(
    page.getByRole("complementary", { name: "Contul administrat" }),
  ).toContainText(seller.name);
  await page.getByRole("link", { name: "Adaugă o proprietate" }).click();
  await page.getByLabel("Titlul proprietății").fill("Locuința lui Radu");
  await page
    .getByLabel("Adresă", { exact: false })
    .fill("Strada Test 7, București");
  await page.getByLabel("Preț", { exact: true }).fill("250000");
  await page.getByLabel("Suprafață utilă (m²)", { exact: true }).fill("80");
  await page.getByRole("button", { name: "Adaugă fotografiile" }).click();
  await page
    .locator('input[type="file"]')
    .setInputFiles("public/images/villa.jpg");
  await expect(page.locator(".image-editor-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Alege designul" }).click();
  await page
    .getByRole("button", { name: "Deschide editorul site-ului" })
    .click();
  const propertyId = managed!.id;
  expect(upload).toContain(`/${seller.id}/${propertyId}/`);
  await expect(page).toHaveURL(
    new RegExp(`/previzualizare/cont/${seller.id}/${propertyId}$`),
  );
  await expect(page.locator("#contact")).toContainText(seller.name);
  await page
    .locator(".inline-edit-toolbar")
    .getByRole("button", { name: "Publică proprietatea" })
    .click();
  await page
    .getByRole("button", { name: "Publică proprietatea · Gratuit" })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Site-ul proprietății a fost publicat și pregătit de distribuire.",
  );
  expect(publications).toBe(1);
  await page.getByRole("button", { name: "Înapoi la editare" }).click();
  await page
    .getByRole("link", { name: "Detaliile proprietății", exact: true })
    .click();
  await page.getByLabel("Titlul proprietății").fill("Locuința actualizată");
  await page
    .getByRole("button", { name: "Salvează modificările", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("salvat");
  expect(managed?.status).toBe("published");
  await page.goto(base);
  await expect(
    page.getByRole("heading", { name: "Locuința actualizată" }),
  ).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Șterge Locuința actualizată" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Contul nu are încă proprietăți." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Înapoi la contul meu" }).click();
  await expect(page).toHaveURL(/\/panou$/);
  await expect(page.locator(".property-card")).toHaveCount(1);
});

test("the selected account keeps its own profile, inbox, templates and promotions when navigating", async ({
  page,
}) => {
  const personalInquiry = {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    property_id: id,
    name: "Client Administrator",
    email: "personal@example.com",
    phone: "0740000000",
    message: "Solicitare pentru administrator.",
    created_at: "2026-12-03T08:00:00Z",
    read_at: null,
  };
  const session = await workspace(page, {}, [personalInquiry], true);
  let agent: Profile = {
    ...session.profile,
    id: "22222222-2222-4222-8222-222222222222",
    name: "Mara Agent",
    email: "mara@example.com",
    profile_role: "agent",
  };
  const listing: Property = {
    ...session.property,
    owner_id: agent.id,
    title: "Locuința Marei",
  };
  const inquiry = {
    ...personalInquiry,
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    name: "Client Mara",
    email: "client-mara@example.com",
    read_at: null as string | null,
    crm_stage: "new",
    viewing_requested_on: null,
    viewing_scheduled_on: null,
    viewing_scheduled_time: null,
  };
  const home = `/panou/cont/${agent.id}`;
  await page.route("**/api/profile-bio?**", (route) => {
    expect(new URL(route.request().url()).searchParams.get("owner")).toBe(
      agent.id,
    );
    return route.fulfill({ json: { remaining: 3 } });
  });
  await page.route("**/api/admin/**", (route) => {
    expect(route.request().headers().authorization).toBe(
      `Bearer ${session.token}`,
    );
    const url = new URL(route.request().url());
    const body = route.request().postDataJSON();
    if (url.pathname.endsWith("/accounts"))
      return route.fulfill({
        json: { accounts: [{ ...agent, login_email: agent.email }], total: 1 },
      });
    expect(body?.owner ?? url.searchParams.get("owner")).toBe(agent.id);
    if (url.pathname.endsWith("/managed-workspace"))
      return route.fulfill({ json: { profile: agent, properties: [listing] } });
    if (url.pathname.endsWith("/managed-profile")) {
      expect(body.expected.name).toBe(agent.name);
      agent = { ...body.profile, id: agent.id };
      return route.fulfill({ json: { profile: agent } });
    }
    if (url.pathname.endsWith("/managed-promotions"))
      return route.fulfill({ json: { orders: [] } });
    if (url.pathname.endsWith("/managed-inquiries")) {
      if (body) {
        expect(body).toMatchObject({ action: "read", id: inquiry.id });
        inquiry.read_at = new Date().toISOString();
        return route.fulfill({ json: { inquiry } });
      }
      return route.fulfill({
        json: url.searchParams.has("unread")
          ? { count: inquiry.read_at ? 0 : 1 }
          : { inquiries: [inquiry] },
      });
    }
    throw new Error(`Unexpected route ${url.pathname}`);
  });

  await page.goto("/panou");
  await page
    .getByRole("button", { name: /Spațiul meu de lucru.*Administrator/ })
    .click();
  await page.getByRole("link", { name: /Mara Agent/ }).click();
  const menu = page.getByRole("navigation", { name: "Navigare principală" });
  await expect(
    page.getByRole("heading", { name: listing.title }),
  ).toBeVisible();
  await expect(
    menu.getByRole("link", { name: "Administrare", exact: true }),
  ).toHaveCount(0);
  await menu.getByRole("link", { name: /^Mesaje/ }).click();
  await expect(page).toHaveURL(`${home}/mesaje`);
  await expect(page.getByRole("tab", { name: "Calendar" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "CRM" })).toBeVisible();
  await expect(page.getByText("Client Mara", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Client Administrator", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Marchează mesajul de la Client Mara ca citit",
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Marchează mesajul de la Client Mara ca citit",
    }),
  ).toHaveCount(0);
  await expect(
    menu.getByRole("link", { name: "Mesaje", exact: true }),
  ).toBeVisible();
  await menu.getByRole("link", { name: "Profilul meu" }).click();
  await expect(page).toHaveURL(`${home}/profil`);
  const name = page.getByPlaceholder("Numele tău");
  await expect(name).toHaveValue(agent.name);
  await name.fill("Mara Actualizată");
  await page
    .getByRole("button", { name: "Salvează modificările", exact: true })
    .click();
  await expect(
    page.getByRole("complementary", { name: "Contul administrat" }),
  ).toContainText("Mara Actualizată");
  await menu.getByRole("link", { name: "Modele prezentare" }).click();
  await expect(
    page.getByRole("link", { name: "Folosește acest design" }).first(),
  ).toHaveAttribute("href", `${home}/proprietati/noua?template=editorial`);
  await menu.getByRole("link", { name: "Promovare" }).click();
  await expect(page).toHaveURL(`${home}/promovare`);
  await expect(page.getByText("Contul nu are încă promovări.")).toBeVisible();
  await menu.getByRole("link", { name: "Proprietățile contului" }).click();
  await expect(
    page.getByRole("heading", { name: listing.title }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Înapoi la contul meu" }).click();
  await menu.getByRole("link", { name: /^Mesaje/ }).click();
  await expect(page).toHaveURL(/\/panou\/mesaje$/);
  await expect(
    page.getByText("Client Administrator", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Client Mara", { exact: true })).toHaveCount(0);
  expect(session.profile.name).not.toBe(agent.name);
});

async function admin(page: Page) {
  const state = await workspace(page, {}, [], true);
  let published = false,
    calls = 0;
  let includesVideo = true;
  await page.route("**/api/admin/**", (route) => {
    const url = new URL(route.request().url());
    expect(route.request().headers().authorization).toBe(
      `Bearer ${state.token}`,
    );
    if (url.pathname.endsWith("/accounts"))
      return route.fulfill({
        json: {
          accounts: [
            {
              id: owner,
              name: "Olivia Agent",
              login_email: "agent@example.com",
              property_count: 1,
            },
          ],
          total: 1,
        },
      });
    if (url.pathname.endsWith("/publish")) {
      expect(route.request().postDataJSON().propertyId).toBe(id);
      includesVideo = route.request().postDataJSON().package !== "photos";
      calls++;
      published = true;
      state.property.status = "published";
      return route.fulfill({
        json: {
          published: true,
          complimentary: true,
          paid: false,
          publicPath: `/p/${state.property.slug}`,
          videoIncluded: includesVideo,
        },
      });
    }
    if (url.searchParams.has("id"))
      return route.fulfill({
        json: {
          property: state.property,
          profile: state.profile,
          videoIncluded: includesVideo,
          packageLocked: published,
          grant: published
            ? {
                reason: "Complimentary showcase",
                granted_at: "2026-10-26T10:00:00Z",
              }
            : null,
          video:
            published && includesVideo
              ? { status: "queued", completed: 0, total: 0, film: null }
              : null,
        },
      });
    expect(url.searchParams.get("owner")).toBe(owner);
    return route.fulfill({
      json: {
        properties: [{ ...state.property, agent: state.profile }],
        total: 1,
      },
    });
  });
  await page.route("**/api/billing/checkout**", (route) => {
    expect(
      route.request().method(),
      "An administrator never opens Stripe checkout",
    ).toBe("GET");
    return route.fulfill({
      json: {
        mode: "live",
        published,
        paid: false,
        allowed: published,
        videoStatus: published ? "queued" : null,
      },
    });
  });
  await page.route("**/api/property-story", (route) =>
    route.fulfill({
      json: {
        draft: storyFixture(state.property),
        source: propertyStorySource(state.property),
      },
    }),
  );
  return {
    state,
    get calls() {
      return calls;
    },
  };
}

test("admin reviews an agent's property, publishes at no charge and sees its video queue", async ({
  page,
}) => {
  const setup = await admin(page);
  await page.goto("/panou/administrare");
  await expect(
    page.getByRole("link", { name: "Administrare", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("agent@example.com", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Vezi proprietățile" }).click();
  await page.getByRole("link", { name: "Verifică proprietatea" }).click();
  await expect(page).toHaveURL(new RegExp(`/administrare/proprietati/${id}$`));
  await expect(page.locator(".heritage-story-copy")).toBeVisible();
  await page.getByLabel("Notă de publicare").fill("Complimentary showcase");
  await page
    .getByRole("radio", { name: /Prezentare cu fotografii și videoclip/ })
    .check();
  await page.getByRole("button", { name: "Publică gratuit" }).click();
  await expect(
    page.getByText("Video: în coadă.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Vezi site-ul public" }),
  ).toHaveAttribute("href", `/p/${setup.state.property.slug}`);
  expect(setup.calls).toBe(1);
  await page.screenshot({
    path: "/tmp/mbp-admin-property.jpg",
    type: "jpeg",
    quality: 65,
  });
});

test("admin's own editor publishes directly without requesting a payment session", async ({
  page,
}) => {
  const setup = await admin(page);
  await page.goto(`/previzualizare/${id}`);
  await expect(
    page.getByRole("button", { name: "Salvează site-ul" }),
  ).toBeEnabled();
  await page
    .locator(".inline-edit-toolbar")
    .getByRole("button", { name: "Publică proprietatea" })
    .click();
  await page
    .getByRole("radio", { name: /Prezentare cu fotografii și videoclip/ })
    .check();
  await page
    .getByRole("button", { name: "Publică proprietatea · Gratuit" })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Site-ul proprietății a fost publicat.",
  );
  await expect(page.getByRole("dialog")).not.toContainText("249 RON");
  expect(setup.calls).toBe(1);
  await page.getByRole("button", { name: "Înapoi la editare" }).click();
  await expect(page.locator(".property-video-prompt")).toContainText(
    "Filmul este în coadă",
  );
});

test("ordinary agents have neither the admin navigation nor client access to the panel", async ({
  page,
}) => {
  await workspace(page);
  let requests = 0;
  await page.route("**/api/admin/**", (route) => {
    requests++;
    return route.abort();
  });
  await page.goto("/panou/administrare");
  await expect(
    page.getByRole("heading", {
      name: "Este necesar accesul de administrator.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Administrare", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Spațiul meu de lucru/ }),
  ).toHaveCount(0);
  await page.goto("/panou/cont/22222222-2222-4222-8222-222222222222");
  await expect(
    page.getByRole("heading", {
      name: "Este necesar accesul de administrator.",
    }),
  ).toBeVisible();
  expect(requests).toBe(0);
});

test("administrator defaults to photos, publishes an agent's property for free and hides the video section", async ({
  page,
}) => {
  const setup = await admin(page);
  let checkouts = 0;
  await page.route("**/api/billing/checkout**", (route) => {
    if (route.request().method() === "POST") checkouts++;
    return route.fulfill({
      json: {
        enabled: true,
        mode: "live",
        published: true,
        allowed: true,
        videoIncluded: false,
        videoStatus: null,
      },
    });
  });
  await page.goto(`/administrare/proprietati/${id}`);
  await expect(page.getByRole("radio").first()).toBeChecked();
  await expect(page.locator("#film")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Publică gratuit", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Proprietatea este publică, fără videoclip." }),
  ).toBeVisible();
  await expect(page.locator("#film")).toHaveCount(0);
  expect(setup.calls).toBe(1);
  expect(checkouts).toBe(0);
});

test("administrator chooses photos in the personal editor without a card form or video progress", async ({
  page,
}) => {
  const setup = await admin(page);
  await page.goto(`/previzualizare/${id}`);
  await page
    .locator(".inline-edit-toolbar")
    .getByRole("button", { name: "Publică proprietatea" })
    .click();
  await expect(
    page.getByRole("dialog").getByRole("radio").first(),
  ).toBeChecked();
  await expect(page.getByRole("dialog")).not.toContainText("149 RON");
  await page
    .getByRole("button", { name: "Publică proprietatea · Gratuit" })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Site-ul proprietății a fost publicat și pregătit de distribuire.",
  );
  await page.getByRole("button", { name: "Înapoi la editare" }).click();
  await expect(page.locator("#film,.property-video-status")).toHaveCount(0);
  expect(setup.calls).toBe(1);
});

test("admin directory remains usable on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await admin(page);
  await page.goto("/panou/administrare");
  await expect(
    page.getByText("agent@example.com", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: "/tmp/mbp-admin-mobile.jpg",
    type: "jpeg",
    quality: 65,
  });
});

test("admin rebuild keeps the current public film while the replacement is queued", async ({
  page,
}) => {
  const { state } = await admin(page);
  state.property.status = "published";
  let rebuilt = false;
  const src =
    "https://browser-test.supabase.co/storage/v1/object/public/property-videos/current.mp4";
  await page.route("**/api/admin/properties?**", (route) =>
    route.fulfill({
      json: {
        property: state.property,
        profile: state.profile,
        grant: null,
        video: {
          status: rebuilt ? "queued" : "completed",
          canRebuild: !rebuilt,
          rebuildUsesCredits: true,
          film: { src },
          completed: 0,
          total: 0,
        },
      },
    }),
  );
  await page.route("**/api/admin/rebuild-film", (route) => {
    expect(route.request().postDataJSON()).toEqual({ propertyId: id });
    rebuilt = true;
    return route.fulfill({
      json: { videoStatus: "queued", previousVideoRetained: true },
    });
  });
  await page.goto(`/administrare/proprietati/${id}`);
  await expect(page.locator("#film video source")).toHaveAttribute("src", src);
  await page
    .getByRole("button", { name: "Refă filmul · Folosește credite API" })
    .click();
  await expect(
    page.getByText("Video: în coadă.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("#film video source")).toHaveAttribute("src", src);
  await expect(
    page.getByRole("button", { name: "Refă filmul · Folosește credite API" }),
  ).toHaveCount(0);
  await expect(page.getByText(/Filmul actual rămâne disponibil/)).toBeVisible();
});
