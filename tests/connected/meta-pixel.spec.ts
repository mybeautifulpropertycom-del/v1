import { expect, test, type Page } from "@playwright/test";
import { ADVERTISING_CONSENT_KEY } from "../../src/lib/advertising-consent";

const origin = "https://urmatoarea-proprietate.ro";
const sdk = `(()=>{const q=window.fbq; q.callMethod=function(){window.__metaCalls.push(Array.from(arguments));};const pending=q.queue.splice(0);for(const args of pending)q.callMethod.apply(q,args);})();`;
async function fixture(
  page: Page,
  options: { accepted?: boolean; delayed?: boolean } = {},
) {
  let requests = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.addInitScript(
    ({ key, accepted }) => {
      const browser = window as any;
      browser.__metaCalls = [];
      browser.__googleCalls = [];
      browser.gtag = (...args: unknown[]) => browser.__googleCalls.push(args);
      if (accepted !== undefined)
        localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            marketing: accepted,
            expiresAt: Date.now() + 60_000,
          }),
        );
      document.addEventListener("click", (event) => {
        const target = event.target as Element;
        if (target.closest('a[href^="tel:"],a[href^="https://wa.me/"]'))
          event.preventDefault();
      });
    },
    { key: ADVERTISING_CONSENT_KEY, accepted: options.accepted },
  );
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

test("Pixel remains absent after refusal and the choice survives reload", async ({
  page,
}) => {
  const meta = await fixture(page);
  await page.goto(origin);
  await expect(
    page.getByRole("region", { name: "Alegi cum folosim cookie-urile" }),
  ).toBeVisible();
  expect(meta.requests()).toBe(0);
  await page
    .getByRole("button", { name: "Refuză publicitatea", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Preferințe cookie" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Preferințe cookie" }),
  ).toBeVisible();
  expect(meta.requests()).toBe(0);
  expect(await events(page)).toEqual([]);
});

test("consent loads one Pixel and tracks public content; withdrawal stops further contacts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const meta = await fixture(page);
  await page.goto(origin + "/owner-contact-test-editorial");
  expect(meta.requests()).toBe(0);
  await page
    .getByRole("button", { name: "Acceptă publicitatea", exact: true })
    .click();
  await expect
    .poll(async () => (await events(page)).map((args) => args[2]))
    .toEqual(["PageView", "ViewContent"]);
  expect(meta.requests()).toBe(1);
  expect(
    await page.evaluate(() =>
      (window as any).__metaCalls.filter((args: any[]) => args[0] === "init"),
    ),
  ).toEqual([["init", "1097658359994158"]]);
  await page.locator('#contact a[href^="tel:"]').click();
  await expect
    .poll(
      async () =>
        (await events(page)).filter((args) => args[2] === "Contact").length,
    )
    .toBe(1);
  await page.getByRole("button", { name: "Preferințe cookie" }).click();
  await page
    .getByRole("button", { name: "Refuză publicitatea", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__metaCalls.some(
          (args: any[]) => args[0] === "consent" && args[1] === "revoke",
        ),
      ),
    )
    .toBe(true);
  await page.locator('#contact a[href^="tel:"]').click();
  expect(
    (await events(page)).filter((args) => args[2] === "Contact"),
  ).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("a rejected request is not a Lead, while a confirmed viewing is counted without form data", async ({
  page,
}) => {
  await fixture(page, { accepted: true });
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

test("a delayed SDK never sends events that were revoked while loading", async ({
  page,
}) => {
  const meta = await fixture(page, { delayed: true });
  await page.goto(origin);
  await page
    .getByRole("button", { name: "Acceptă publicitatea", exact: true })
    .click();
  await expect.poll(meta.requests).toBe(1);
  await page.getByRole("button", { name: "Preferințe cookie" }).click();
  await page
    .getByRole("button", { name: "Refuză publicitatea", exact: true })
    .click();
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
  const meta = await fixture(page, { accepted: true });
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
