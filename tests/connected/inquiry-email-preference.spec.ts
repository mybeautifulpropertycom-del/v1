import { test, expect } from "@playwright/test";

for (const theme of ["editorial", "minimal", "panorama"]) {
  test(`the ${theme} contact form can be submitted with the follow-up option left off or selected`, async ({
    page,
  }) => {
    const submit = async (wantsFollowup: boolean) => {
      await page.goto(`/owner-contact-test-${theme}`);
      const consent = page.getByRole("checkbox", {
        name: "Vreau să primesc încă un email cu detaliile acestei proprietăți.",
      });
      await expect(consent).toBeVisible();
      await expect(consent).not.toBeChecked();
      const form = page.locator("form").filter({ has: consent });
      await form.locator('input[name="name"]').fill("Alex Ionescu");
      await form.locator('input[name="email"]').fill("contact@example.com");
      await form.locator('input[name="phone"]').fill("0712345678");
      if (wantsFollowup) await consent.check();
      const submitted = page.waitForResponse((response) =>
        response.url().endsWith("/api/inquiries"),
      );
      await form.locator("button").click();
      const response = await submitted;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON()).toMatchObject({
        wantsFollowup,
      });
      await expect(form.getByRole("status")).toContainText("Mesajul a ajuns");
    };
    await submit(false);
    await submit(true);
  });
}

test("the public form saves an inquiry when the new email SQL is still pending", async ({
  request,
}) => {
  const response = await request.post("/api/inquiries", {
    data: {
      slug: "legacy-inquiry",
      name: "Alex Ionescu",
      email: "contact@example.com",
      phone: "",
      wantsFollowup: true,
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

test("a mobile viewing request includes the selected date and the explicit email preference", async ({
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
  const consent = dialog.getByRole("checkbox", {
    name: "Vreau să primesc încă un email cu detaliile acestei proprietăți.",
  });
  await expect(consent).not.toBeChecked();
  await dialog.locator('input[name="name"]').fill("Alex Ionescu");
  await dialog.locator('input[name="email"]').fill("contact@example.com");
  await dialog.locator('input[name="phone"]').fill("0712345678");
  await consent.check();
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
    wantsFollowup: true,
  });
  await expect(dialog.getByRole("status")).toContainText("Cererea a ajuns");
});
