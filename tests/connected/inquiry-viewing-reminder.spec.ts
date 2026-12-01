import { test, expect } from "@playwright/test";

for (const theme of ["editorial", "minimal", "panorama"]) {
  test(`the ${theme} contact form sends a message without an email checkbox`, async ({
    page,
  }) => {
    await page.goto(`/owner-contact-test-${theme}`);
    const form = page
      .locator("form")
      .filter({ has: page.locator('input[name="email"]') });
    await expect(form.getByRole("checkbox")).toHaveCount(0);
    await form.locator('input[name="name"]').fill("Alex Ionescu");
    await form.locator('input[name="email"]').fill("contact@example.com");
    await form.locator('input[name="phone"]').fill("0712345678");
    const submitted = page.waitForResponse((response) =>
      response.url().endsWith("/api/inquiries"),
    );
    await form.locator("button").click();
    const response = await submitted;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).not.toHaveProperty(
      "preferredDate",
    );
    expect(response.request().postDataJSON()).not.toHaveProperty(
      "wantsFollowup",
    );
    await expect(form.getByRole("status")).toContainText("Mesajul a ajuns");
  });
}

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
});
