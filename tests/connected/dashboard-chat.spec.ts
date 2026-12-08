import { expect, test } from "@playwright/test";
import { id, workspace } from "./workspace-fixture";

test("the dashboard opens its pages without loading the chat widget", async ({
  page,
}) => {
  await workspace(page);
  const widgetRequests: string[] = [];
  await page.route("https://code.jivosite.com/**", (route) => {
    widgetRequests.push(route.request().url());
    return route.abort();
  });

  await page.goto("/panou");
  for (const [label, path] of [
    ["Profilul meu", "/panou/profil"],
    ["Mesaje", "/panou/mesaje"],
    ["Modele prezentare", "/panou/modele"],
  ]) {
    await page.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator("#jivo-dashboard-chat")).toHaveCount(0);
  }

  await page.goto(`/panou/proprietati/${id}`);
  await expect(
    page.getByRole("heading", { name: "Adaugă fotografiile" }),
  ).toBeVisible();
  await expect(page.locator("#jivo-dashboard-chat")).toHaveCount(0);
  expect(widgetRequests).toEqual([]);
});
