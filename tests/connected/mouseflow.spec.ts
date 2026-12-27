import { expect, test, type Page } from "@playwright/test";
import { workspace } from "./workspace-fixture";

const origin = "https://urmatoarea-proprietate.ro";
const project =
  "https://cdn.mouseflow.com/projects/71d8bad1-7e6b-4823-9018-df4500dfbe35.js";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

async function fixture(page: Page) {
  let loads = 0;
  await page.route(origin + "/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: "http://127.0.0.1:3002" + url.pathname + url.search,
      maxRedirects: 0,
    });
    await route.fulfill({ response });
  });
  await page.route(
    /https:\/\/[^/]*(googletagmanager\.com|google-analytics\.com|googleadservices\.com|doubleclick\.net|facebook\.com|mouseflow\.com)\//,
    (route) => route.abort(),
  );
  await page.route(project, (route) => {
    loads++;
    return route.fulfill({
      contentType: "application/javascript",
      body: "window.__mouseflowTestLoaded = true;",
    });
  });
  return () => loads;
}

test("global Mouseflow loads once on public pages, listing intake and the dashboard", async ({
  page,
}) => {
  const loads = await fixture(page);
  await workspace(page);
  for (const [index, path] of ["/", "/adauga-anunt", "/panou"].entries()) {
    await page.goto(origin + path);
    await expect.poll(loads).toBe(index + 1);
    await expect(page.locator("head #platform-mouseflow-project")).toHaveCount(1);
    await expect(
      page.locator(".advertising-consent, .advertising-preferences"),
    ).toHaveCount(0);
  }
  await page
    .getByRole("link", { name: "Adaugă un anunț imobiliar", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/panou\/proprietati\/nou/);
  expect(loads()).toBe(3);
  await expect(page.locator("#platform-mouseflow-project")).toHaveCount(1);
});

test("Mouseflow does not load on URLs containing authentication or payment secrets", async ({
  page,
}) => {
  const loads = await fixture(page);
  for (const path of [
    "/confirma-email",
    "/resetare-parola",
    "/?token_hash=test",
    "/?payment_intent_client_secret=test",
    "/#access_token=test",
  ]) {
    await page.goto(origin + path);
    await expect(page.locator("#platform-mouseflow")).toBeAttached();
    await expect(page.locator("#platform-mouseflow-project")).toHaveCount(0);
  }
  expect(loads()).toBe(0);
});
