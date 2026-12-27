import { expect, test, type Page } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";

const orderId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
async function fixture(page: Page, admin = false) {
  const saved = await workspace(
    page,
    {
      status: "published",
      city: "București",
      type: "Condo",
      price: 150000,
      currency: "EUR",
      title: "Apartament cu terasă",
      location: "Strada Test 12, București",
    },
    [],
    admin,
  );
  const state = {
    confirmed: false,
    occupied: 1,
    checkout: false,
    reserved: false,
    reservedUntil: new Date(Date.now() + 180000).toISOString(),
    next: new Date(Date.now() + 3180000).toISOString(),
    endsAt: new Date(Date.now() + 86400000).toISOString(),
    posts: [] as Record<string, unknown>[],
    reads: 0,
  };
  const quote = () => ({
    serverNow: new Date().toISOString(),
    property: saved.property,
    segment: {
      key: "bucuresti|sale|apartamente|EUR|100000",
      city: "București",
      city_slug: "bucuresti",
      kind: "apartamente",
      offer: "sale",
      currency: "EUR",
      min: 100000,
      max: 200000,
    },
    occupied: state.occupied + (state.reserved || state.confirmed ? 1 : 0),
    nextAvailableAt: state.next,
    isAdmin: admin,
    active: state.confirmed
      ? { id: orderId, endsAt: state.endsAt, source: admin ? "admin" : "paid" }
      : null,
    pending:
      state.reserved && !state.confirmed
        ? {
            id: orderId,
            reservedUntil: state.reservedUntil,
          }
        : null,
    enabled: true,
    mode: "live",
  });
  await page.route("**/api/featured**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET") {
      state.reads++;
      if (url.searchParams.has("order"))
        return route.fulfill({
          json: {
            receipt: {
              id: orderId,
              state: state.confirmed ? "active" : "pending",
              endsAt: state.confirmed ? state.endsAt : null,
              source: admin ? "admin" : "paid",
              live: true,
            },
            property: saved.property,
            serverNow: new Date().toISOString(),
          },
        });
      return route.fulfill({ json: quote() });
    }
    const body = route.request().postDataJSON();
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    if (body.action === "states")
      return route.fulfill({
        json: {
          states: state.confirmed
            ? [
                {
                  propertyId: id,
                  endsAt: state.endsAt,
                  source: admin ? "admin" : "paid",
                },
              ]
            : [],
          serverNow: new Date().toISOString(),
        },
      });
    state.posts.push(body);
    if (body.action === "checkout") {
      state.checkout = state.reserved = true;
      return route.fulfill({
        json: {
          orderId,
          clientSecret: "pi_featured_secret_test",
          publishableKey: "pk_live_featured_test",
          returnUrl: `https://urmatoarea-proprietate.ro/panou?featured_order=${orderId}`,
          billingDetails: {
            name: saved.profile.name,
            email: saved.profile.email,
            phone: saved.profile.phone,
          },
        },
      });
    }
    if (body.action === "grant") {
      state.confirmed = true;
      return route.fulfill({ json: { orderId, quote: quote() } });
    }
    if (body.action === "cancel") {
      state.reserved = false;
      return route.fulfill({ json: { cancelled: true } });
    }
    return route.abort();
  });
  await page.route("https://js.stripe.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.Stripe=function(){return {elements:function(options){window.__featuredElements=options;return {create:function(){let root;const handlers={};return {on:function(event,handler){handlers[event]=handler;},mount:function(node){root=node;node.innerHTML='<label>Numărul cardului<input aria-label="Numărul cardului" placeholder="1234 1234 1234 1234" /></label><label>Expirare<input aria-label="Expirare" placeholder="LL / AA" /></label><label>CVC<input aria-label="CVC" placeholder="CVC" /></label>';if(handlers.ready)handlers.ready();},destroy:function(){if(root)root.innerHTML='';}};}};},confirmPayment:async function(args){window.__featuredConfirm=args;window.__featuredConfirmCalls=(window.__featuredConfirmCalls||0)+1;if(window.__declineFeatured)return {error:{message:'Cardul a fost refuzat.'}};return {paymentIntent:{id:'pi_featured',status:'succeeded'}};}};};`,
    }),
  );
  return state;
}
async function open(page: Page) {
  await page.goto("/panou");
  const closeGuide = page.getByRole("button", {
    name: "Închide ghidul",
    exact: true,
  });
  if (await closeGuide.isVisible()) await closeGuide.click();
  await page.locator(`[data-featured-promote="${id}"]`).click();
  return page.getByRole("dialog", { name: "Promovează anunțul" });
}

for (const width of [1440, 390, 320]) {
  test(`property promotion is clear and fits at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page);
    const dialog = await open(page);
    await expect(dialog).toContainText("Apartament cu terasă");
    await expect(dialog).toContainText("Strada Test 12, București");
    await expect(dialog).toContainText("4 din 5 locuri disponibile");
    await expect(dialog.getByRole("group")).not.toHaveAttribute("open", "");
    await expect(dialog.getByLabel("Numărul cardului")).toHaveCount(0);
    await dialog.getByText("Detalii promovare", { exact: true }).click();
    await expect(dialog.getByText(/100.000–200.000 EUR/)).toBeVisible();
    await dialog.getByText("Detalii promovare", { exact: true }).click();
    await expect(
      page.getByRole("link", { name: "Promovare", exact: true }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    const box = await dialog.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(width - 28);
    expect(box!.width).toBeLessThanOrEqual(460);
    expect(box!.height).toBeLessThanOrEqual(600);
    const action = await dialog
      .getByRole("button", { name: "Promovează acum · 95 RON", exact: true })
      .boundingBox();
    expect(action!.y + action!.height).toBeLessThan(900);
    await dialog.screenshot({
      path: `/workspace/previews/featured-dialog-${width}.png`,
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(`[data-featured-promote="${id}"]`)).toBeFocused();
    await page
      .getByRole("button", { name: "Vizualizare listă", exact: true })
      .click();
    const [card, cardAction] = await Promise.all([
      page.locator(".property-card").first().boundingBox(),
      page.locator(`[data-featured-promote="${id}"]`).boundingBox(),
    ]);
    expect(cardAction!.width).toBeGreaterThan(card!.width * 0.8);
  });
}

test("card fields stay in Stripe and placement waits for server confirmation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const state = await fixture(page);
  const dialog = await open(page);
  await dialog
    .getByRole("button", { name: "Promovează acum · 95 RON", exact: true })
    .click();
  await expect(dialog.getByLabel("Numărul cardului")).toBeVisible();
  await expect(dialog.locator(".featured-places")).toHaveText(
    "3 din 5 locuri disponibile",
  );
  await expect(dialog.locator(".featured-countdown")).toHaveText(
    /^00:0[23]:\d{2}$/,
  );
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await dialog.screenshot({
    path: "/workspace/previews/featured-payment-mobile.png",
  });
  await dialog.getByLabel("Numărul cardului").fill("4242424242424242");
  await dialog.getByLabel("Expirare").fill("12 / 30");
  await dialog.getByLabel("CVC").fill("123");
  await page.evaluate(() => {
    (window as unknown as { __declineFeatured: boolean }).__declineFeatured =
      true;
  });
  await dialog
    .getByRole("button", { name: "Plătește 95 RON · Promovează 24 de ore" })
    .click();
  await expect(dialog.getByRole("alert")).toHaveText("Cardul a fost refuzat.");
  await page.evaluate(() => {
    (window as unknown as { __declineFeatured: boolean }).__declineFeatured =
      false;
  });
  await dialog
    .getByRole("button", { name: "Plătește 95 RON · Promovează 24 de ore" })
    .click();
  await expect(
    dialog.getByRole("heading", { name: "Confirmăm plata…" }),
  ).toBeVisible();
  await expect(
    dialog.getByText("Promovare activă", { exact: true }),
  ).toHaveCount(0);
  expect(state.posts).toEqual([{ action: "checkout", propertyId: id }]);
  state.confirmed = true;
  await expect(
    dialog.getByRole("heading", { name: "Promovare activă" }),
  ).toBeVisible();
  await expect(dialog.locator(".featured-countdown")).toHaveText(
    /^(23:59:\d{2}|24:00:00)$/,
  );
  await dialog.getByRole("button", { name: "Închide promovarea" }).click();
  await expect(page.locator(`[data-featured-promote="${id}"]`)).toContainText(
    "Promovat",
  );
  expect(JSON.stringify(state.posts)).not.toContain("424242");
});

test("full inventory shows the next release countdown without offering payment", async ({
  page,
}) => {
  const state = await fixture(page);
  state.occupied = 5;
  const dialog = await open(page);
  await expect(
    dialog.getByRole("heading", { name: "Cele 5 locuri sunt ocupate" }),
  ).toBeVisible();
  const before = await dialog.locator(".featured-countdown").textContent();
  await expect(dialog.locator(".featured-countdown")).not.toHaveText(before!);
  await expect(
    dialog.getByRole("button", { name: "Promovează acum · 95 RON" }),
  ).toHaveCount(0);
  expect(state.posts).toHaveLength(0);
});

test("an existing reservation shows a three-minute countdown and remaining places", async ({
  page,
}) => {
  const state = await fixture(page);
  state.reserved = true;
  const dialog = await open(page);
  await expect(dialog.locator(".featured-places")).toHaveText(
    "3 din 5 locuri disponibile",
  );
  await expect(dialog.locator(".featured-countdown")).toHaveText(
    /^00:0[23]:\d{2}$/,
  );
  await expect(
    dialog.getByRole("button", { name: "Continuă plata · 95 RON" }),
  ).toBeVisible();
  expect(state.posts).toHaveLength(0);
});

test("a reservation released by the server closes the expired card form and allows a new reservation", async ({
  page,
}) => {
  const state = await fixture(page);
  await page.clock.install();
  const dialog = await open(page);
  await dialog
    .getByRole("button", { name: "Promovează acum · 95 RON", exact: true })
    .click();
  await expect(dialog.getByLabel("Numărul cardului")).toBeVisible();
  state.reserved = false;
  await page.clock.fastForward(21000);
  await expect(dialog.getByLabel("Numărul cardului")).toHaveCount(0);
  await expect(dialog).toContainText("Rezervarea a expirat.");
  await expect(dialog.locator(".featured-places")).toHaveText(
    "4 din 5 locuri disponibile",
  );
  await expect(
    dialog.getByRole("button", {
      name: "Promovează acum · 95 RON",
      exact: true,
    }),
  ).toBeEnabled();
});

test("administrator grants use the same duration and never create card fields", async ({
  page,
}) => {
  const state = await fixture(page, true);
  const dialog = await open(page);
  await dialog
    .getByRole("button", { name: "Activează 24 de ore · Administrator" })
    .click();
  await expect(
    dialog.getByRole("heading", { name: "Promovare activă" }),
  ).toBeVisible();
  await expect(dialog).toContainText("Nu s-a efectuat nicio plată");
  await expect(dialog.getByLabel("Numărul cardului")).toHaveCount(0);
  expect(state.posts).toEqual([{ action: "grant", propertyId: id }]);
});

test("the retired promotion tab redirects to properties", async ({ page }) => {
  await fixture(page);
  await page.goto("/panou/promovare");
  await expect(page).toHaveURL(/\/panou$/);
  await expect(
    page.getByRole("link", { name: "Promovare", exact: true }),
  ).toHaveCount(0);
});
