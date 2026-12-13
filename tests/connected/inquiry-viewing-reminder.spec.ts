import { test, expect, type Page } from "@playwright/test";

async function observeConversions(page: Page) {
  const conversions: unknown[] = [];
  await page.exposeFunction(
    "recordPropertyConversion",
    (parameters: unknown) => {
      conversions.push(parameters);
    },
  );
  await page.addInitScript(() => {
    Object.assign(window, {
      gtag: (command: string, event: string, parameters: unknown) => {
        if (command === "event" && event === "conversion")
          void (
            window as unknown as {
              recordPropertyConversion: (parameters: unknown) => void;
            }
          ).recordPropertyConversion(parameters);
      },
    });
    document.addEventListener("click", (event) => {
      const link = (event.target as Element).closest("a");
      if (link?.matches('a[href^="tel:"], a[href^="https://wa.me/"]'))
        event.preventDefault();
    });
  });
  return conversions;
}

const formConversion = {
  send_to:
    process.env.NEXT_PUBLIC_GOOGLE_ADS_PROPERTY_INQUIRY?.trim() ||
    "AW-18620981399/kLjmCPm80scdEJfBlq9F",
  value: 1,
  currency: "RON",
};

for (const theme of ["editorial", "minimal", "panorama"]) {
  test(`the ${theme} contact form sends a viewing date without requiring email`, async ({
    page,
  }) => {
    const conversions = await observeConversions(page);
    await page.goto(`/owner-contact-test-${theme}`);
    if (theme === "editorial")
      await expect(
        page.locator("#contact .estate-agent-identity > span"),
      ).toHaveText("Proprietar");
    const form = page.locator("#contact form");
    await expect(form.getByRole("checkbox")).toHaveCount(0);
    await expect(form.locator('input[name="email"]')).toHaveCount(0);
    await form.locator('input[name="name"]').fill("Alex Ionescu");
    await form.locator('input[name="phone"]').fill("0712345678");
    const day = form.locator(".viewing-days button:enabled").first();
    const preferredDate = await day.getAttribute("data-date");
    await day.click();
    const submitted = page.waitForResponse((response) =>
      response.url().endsWith("/api/inquiries"),
    );
    await form.locator('button[type="submit"]').click();
    const response = await submitted;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toHaveProperty(
      "preferredDate",
      preferredDate,
    );
    expect(response.request().postDataJSON()).not.toHaveProperty(
      "wantsFollowup",
    );
    await expect(form.getByRole("status")).toContainText("a ajuns la agent");
    await expect.poll(() => conversions).toEqual([formConversion]);
  });
}

test("rejected form submissions do not count as Google Ads conversions", async ({
  page,
}) => {
  const conversions = await observeConversions(page);
  await page.route("**/api/inquiries", (route) =>
    route.fulfill({
      status: 429,
      json: { error: "Ai trimis deja câteva mesaje." },
    }),
  );
  await page.goto("/owner-contact-test-editorial");
  const form = page.locator("#contact form");
  await form.locator('input[name="name"]').fill("Alex Ionescu");
  await form.locator('input[name="phone"]').fill("0712345678");
  await form.locator(".viewing-days button:enabled").first().click();
  await form.locator('button[type="submit"]').click();
  await expect(form.getByRole("status")).toContainText("Ai trimis deja");
  expect(conversions).toEqual([]);
});

test("phone and WhatsApp clicks report the contact conversion on desktop and mobile", async ({
  page,
}) => {
  const conversions = await observeConversions(page);
  await page.goto("/modele/minimal");
  await page.locator('#contact a[href^="tel:"]').click();
  await page.locator('#contact a[href^="https://wa.me/"]').click();
  expect(conversions).toEqual([]);

  await page.goto("/owner-contact-test-minimal");
  const contactClick = {
    send_to: "AW-18620981399/_KiQCJGg08cdEJfBlq9F",
    value: 1,
    currency: "RON",
  };
  const phone = {
    ...contactClick,
    send_to:
      process.env.NEXT_PUBLIC_GOOGLE_ADS_PROPERTY_PHONE || contactClick.send_to,
  };
  const whatsapp = {
    ...contactClick,
    send_to:
      process.env.NEXT_PUBLIC_GOOGLE_ADS_PROPERTY_WHATSAPP ||
      contactClick.send_to,
  };
  await page.locator('#contact a[href^="tel:"]').click();
  await page.locator('#contact a[href^="https://wa.me/"]').click();
  await expect.poll(() => conversions).toEqual([phone, whatsapp]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator("#details-gallery")
    .evaluate((element) =>
      element.scrollIntoView({ block: "start", behavior: "instant" }),
    );
  const quickContact = page.getByRole("complementary", {
    name: "Contact rapid",
  });
  await quickContact
    .getByRole("link", { name: "Apelează proprietarul" })
    .click();
  await quickContact
    .getByRole("link", { name: "Trimite mesaj pe WhatsApp" })
    .click();
  await expect
    .poll(() => conversions)
    .toEqual([phone, whatsapp, phone, whatsapp]);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/owner-contact-test-editorial");
  await page
    .locator("#contact")
    .getByRole("link", { name: "Trimite mesaj pe WhatsApp" })
    .click();
  await expect
    .poll(() => conversions)
    .toEqual([phone, whatsapp, phone, whatsapp, whatsapp]);
});

test("the previous email migration still allows confirmation during deployment", async ({
  request,
}) => {
  const response = await request.post("/api/inquiries", {
    data: {
      slug: "confirmation-only-inquiry",
      name: "Alex Ionescu",
      email: "contact@example.com",
      phone: "",
    },
  });
  expect(response.ok()).toBe(true);
  expect(await response.json()).toEqual({ success: true });
});

test("the public form saves an inquiry when the new email SQL is still pending", async ({
  request,
}) => {
  const response = await request.post("/api/inquiries", {
    data: {
      slug: "legacy-inquiry",
      name: "Alex Ionescu",
      email: "contact@example.com",
      phone: "",
    },
  });
  expect(response.ok()).toBe(true);
  expect(await response.json()).toEqual({
    success: true,
    emailsAvailable: false,
  });
});

test("opening a follow-up preference email link displays a confirmation form", async ({
  request,
}) => {
  const response = await request.get(
    "/api/inquiries/opreste-email?cod=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  );
  expect(response.ok()).toBe(true);
  expect(response.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(await response.text()).toContain('method="post"');
});

test("a mobile viewing request includes the selected date without an email checkbox", async ({
  page,
}) => {
  const conversions = await observeConversions(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/owner-contact-test-minimal");
  await page
    .getByRole("button", { name: "Programează o vizionare", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await expect(dialog.getByText(/Vei primi pe email|reamintire/)).toHaveCount(
    0,
  );
  await dialog.locator('input[name="name"]').fill("Alex Ionescu");
  await dialog.locator('input[name="email"]').fill("contact@example.com");
  await dialog.locator('input[name="phone"]').fill("0712345678");
  const date = dialog.locator("button[data-date]:enabled").first();
  const preferredDate = await date.getAttribute("data-date");
  await date.click();
  expect(conversions).toEqual([]);
  const submitted = page.waitForResponse((response) =>
    response.url().endsWith("/api/inquiries"),
  );
  await dialog
    .getByRole("button", { name: "Solicită o vizionare privată" })
    .click();
  const response = await submitted;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({
    preferredDate,
  });
  expect(response.request().postDataJSON()).not.toHaveProperty("wantsFollowup");
  await expect(dialog.getByRole("status")).toContainText("Cererea a ajuns");
  await expect.poll(() => conversions).toEqual([formConversion]);
});
