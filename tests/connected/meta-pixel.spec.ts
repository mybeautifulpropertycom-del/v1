import { expect, test, type Page } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";
import { propertyStorySource } from "../../src/lib/property-story";
import { storyFixture } from "../story-fixture";

const origin = "https://urmatoarea-proprietate.ro";
const sdk = `(()=>{const q=window.fbq; q.callMethod=function(){window.__metaCalls.push(Array.from(arguments));};const pending=q.queue.splice(0);for(const args of pending)q.callMethod.apply(q,args);})();`;

test.afterEach(async ({ page }) => {
  // Finish local proxy responses before Playwright disposes the request context.
  await page.unrouteAll({ behavior: "wait" });
});

async function fixture(page: Page, options: { delayed?: boolean } = {}) {
  let requests = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.addInitScript(() => {
    const browser = window as any;
    browser.__metaCalls = [];
    browser.__googleCalls = [];
    browser.gtag = (...args: unknown[]) => browser.__googleCalls.push(args);
    document.addEventListener("click", (event) => {
      const target = event.target as Element;
      if (target.closest('a[href^="tel:"],a[href^="https://wa.me/"]'))
        event.preventDefault();
    });
  });
  // Render the actual application at its production hostname; all traffic is
  // fulfilled locally and both ad vendors are intercepted, with no live events.
  await page.route(origin + "/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: "http://127.0.0.1:3002" + url.pathname + url.search,
      maxRedirects: 0,
    });
    await route.fulfill({ response });
  });
  await page.route(
    /https:\/\/[^/]*(googletagmanager\.com|google-analytics\.com|googleadservices\.com|doubleclick\.net)\//,
    (r) => r.abort(),
  );
  await page.route("https://www.facebook.com/**", (r) => r.abort());
  await page.route("https://*.mouseflow.com/**", (r) => r.abort());
  await page.route("https://connect.facebook.net/**", async (route) => {
    requests++;
    if (options.delayed) await gate;
    await route.fulfill({ contentType: "application/javascript", body: sdk });
  });
  return { requests: () => requests, release };
}
async function events(page: Page) {
  return page.evaluate(() =>
    ((window as any).__metaCalls as unknown[][]).filter((args) =>
      String(args[0]).startsWith("track"),
    ),
  );
}

test("Pixel starts automatically on the homepage without cookie controls", async ({
  page,
}) => {
  const meta = await fixture(page);
  await page.goto(origin);
  await expect
    .poll(async () => (await events(page)).map((args) => args[2]))
    .toEqual(["PageView"]);
  expect(meta.requests()).toBe(1);
  await expect(
    page.locator(".advertising-consent, .advertising-preferences"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: /Acceptă publicitatea|Refuză publicitatea|Preferințe cookie/,
    }),
  ).toHaveCount(0);
  await page.reload();
  await expect
    .poll(async () => (await events(page)).map((args) => args[2]))
    .toEqual(["PageView"]);
  expect(meta.requests()).toBe(2);
});

test("mobile properties load one Pixel automatically and track content and contact without a banner", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const meta = await fixture(page);
  await page.goto(origin + "/owner-contact-test-editorial");
  await expect
    .poll(async () => (await events(page)).map((args) => args[2]))
    .toEqual(["PageView", "ViewContent"]);
  expect(meta.requests()).toBe(1);
  expect(
    await page.evaluate(() =>
      (window as any).__metaCalls.filter((args: any[]) => args[0] === "init"),
    ),
  ).toEqual([["init", "1098809303272347"]]);
  await page.locator('#contact a[href^="tel:"]').click();
  await expect
    .poll(
      async () =>
        (await events(page)).filter((args) => args[2] === "Contact").length,
    )
    .toBe(1);
  await page.locator('#contact a[href^="https://wa.me/"]').click();
  await expect
    .poll(
      async () =>
        (await events(page)).filter((args) => args[2] === "Contact").length,
    )
    .toBe(2);
  await expect(
    page.locator(".advertising-consent, .advertising-preferences"),
  ).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("successful registration reports CompleteRegistration without email or name", async ({
  page,
}) => {
  await fixture(page);
  await page.route(
    /https:\/\/[^/]+\.supabase\.co\/auth\/v1\/signup(?:\?|$)/,
    (route) => {
      const body = route.request().postDataJSON();
      if (!body.email)
        return route.fulfill({
          status: 422,
          json: {
            code: 422,
            error_code: "anonymous_provider_disabled",
            msg: "Anonymous sign-ins are disabled",
          },
        });
      return route.fulfill({
        json: {
          id: "82828282-8282-4282-8282-828282828282",
          email: body.email,
          aud: "authenticated",
          role: "authenticated",
          identities: [{ provider: "email" }],
        },
      });
    },
  );
  await page.goto(origin + "/inregistrare");
  await page.getByLabel("Nume complet").fill("Meta Registration Test");
  await page
    .getByLabel("Adresă de e-mail")
    .fill("meta-registration@example.com");
  await page.getByLabel("Parolă", { exact: true }).fill("Test-session-only-12");
  await page
    .getByRole("button", { name: "Creează contul", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Ți-am trimis un e-mail",
  );
  await expect
    .poll(
      async () =>
        (await events(page)).filter(
          (args) => args[2] === "CompleteRegistration",
        ).length,
    )
    .toBe(1);
  const registration = (await events(page)).find(
    (args) => args[2] === "CompleteRegistration",
  )!;
  expect(registration[3]).toEqual({
    audience: "publisher",
    registration_type: "individual",
  });
  expect(JSON.stringify(registration)).not.toContain(
    "meta-registration@example.com",
  );
  expect(JSON.stringify(registration)).not.toContain("Meta Registration Test");
  expect(JSON.stringify(registration)).not.toContain(
    "82828282-8282-4282-8282-828282828282",
  );
});

for (const firstPublication of [true, false]) {
  test(`private publication tracks FirstListingPublished only with server approval: ${firstPublication}`, async ({
    page,
  }) => {
    const meta = await fixture(page);
    const state = await workspace(page);
    let published = false;
    let confirmations = 0;
    await page.route("**/api/property-story", (route) =>
      route.fulfill({
        json: {
          draft: storyFixture(state.property),
          source: propertyStorySource(state.property),
        },
      }),
    );
    await page.route("**/api/billing/checkout**", (route) => {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toMatchObject({
          package: "photos",
          publishFree: true,
        });
        published = true;
        state.property.status = "published";
      }
      return route.fulfill({
        json: {
          enabled: true,
          canPurchase: true,
          paid: false,
          allowed: published,
          published,
          package: published ? "photos" : null,
          videoIncluded: false,
          publicPath: "/123-palm-drive",
        },
      });
    });
    await page.route("**/api/properties/first-publication?*", (route) => {
      expect(published).toBe(true);
      expect(route.request().headers().authorization).toMatch(/^Bearer /);
      confirmations++;
      return route.fulfill({ json: { firstPublication } });
    });
    await page.goto(origin + `/previzualizare/${id}`);
    await page
      .locator(".inline-edit-toolbar")
      .getByRole("button", { name: "Publică proprietatea" })
      .click();
    expect(meta.requests()).toBe(0);
    expect(await events(page)).toEqual([]);
    await page
      .getByRole("button", { name: "Publică proprietatea · Gratuit" })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Site-ul proprietății a fost publicat",
    );
    await expect.poll(() => confirmations).toBe(1);
    if (firstPublication) {
      await expect
        .poll(async () => (await events(page)).map((args) => args[2]))
        .toEqual(["FirstListingPublished"]);
      expect(meta.requests()).toBe(1);
    } else {
      expect(await events(page)).toEqual([]);
      expect(meta.requests()).toBe(0);
    }
  });
}

test("a rejected request is not a Lead, while a confirmed viewing is counted without form data", async ({
  page,
}) => {
  await fixture(page);
  let attempts = 0;
  await page.route(origin + "/api/inquiries", (route) =>
    route.fulfill(
      ++attempts === 1
        ? { status: 429, json: { error: "Încearcă mai târziu." } }
        : { json: { success: true } },
    ),
  );
  await page.goto(origin + "/owner-contact-test-editorial");
  const form = page.locator("#contact form");
  await form.locator('input[name="name"]').fill("Meta Private Client");
  await form.locator('input[name="phone"]').fill("0712345678");
  await form.locator(".viewing-days button:enabled").first().click();
  await form.locator('button[type="submit"]').click();
  await expect(form.getByRole("status")).toContainText("Încearcă mai târziu");
  expect(
    (await events(page)).filter((args) => args[2] === "Lead"),
  ).toHaveLength(0);
  await form.locator('button[type="submit"]').click();
  await expect(form.getByRole("status")).toContainText("a ajuns la agent");
  await expect
    .poll(
      async () =>
        (await events(page)).filter((args) => args[2] === "Lead").length,
    )
    .toBe(1);
  const lead = (await events(page)).find((args) => args[2] === "Lead")!;
  expect(lead[3]).toEqual({
    audience: "property_seeker",
    contact_method: "viewing",
  });
  expect(JSON.stringify(await events(page))).not.toContain(
    "Meta Private Client",
  );
  expect(JSON.stringify(await events(page))).not.toContain("0712345678");
});

test("a delayed SDK drops pending events when navigation enters a protected URL", async ({
  page,
}) => {
  const meta = await fixture(page, { delayed: true });
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await expect.poll(meta.requests).toBe(1);
  await page.evaluate(() => {
    window.history.pushState(
      null,
      "",
      "/modele/minimal?email=private@example.com",
    );
  });
  await expect
    .poll(() => page.evaluate(() => (window as any).fbq?.queue?.at(-1)?.[1]))
    .toBe("revoke");
  meta.release();
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).fbq?.callMethod))
    .toBe("function");
  expect(await events(page)).toEqual([]);
});

test("previews, credential URLs, and non-production hosts never load this Pixel", async ({
  page,
}) => {
  const meta = await fixture(page);
  for (const url of [
    "http://127.0.0.1:3002/",
    origin + "/modele/minimal?email=private@example.com",
    origin + "/inregistrare#access_token=secret",
  ]) {
    await page.goto(url);
    await expect(
      page.getByRole("button", { name: "Preferințe cookie" }),
    ).toHaveCount(0);
    expect(meta.requests()).toBe(0);
    expect(await events(page)).toEqual([]);
  }
});
