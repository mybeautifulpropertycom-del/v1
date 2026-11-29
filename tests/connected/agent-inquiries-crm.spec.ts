import { expect, test } from "@playwright/test";
import { bucharestToday } from "../../src/lib/inquiry-crm";
import { id, workspace } from "./workspace-fixture";

const today = bucharestToday();
const lead = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  property_id: id,
  name: "Andrei Popescu",
  email: "andrei@example.com",
  phone: "0712345678",
  message: "Aș prefera să vizitez apartamentul după prânz.",
  created_at: new Date().toISOString(),
  read_at: null,
  crm_stage: "new",
  viewing_requested_on: today,
  viewing_scheduled_on: null,
  viewing_scheduled_time: null,
};
const contact = {
  ...lead,
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  name: "Ioana Marin",
  message: "Aș vrea să aflu mai multe despre proprietate.",
  viewing_requested_on: null,
};

test("the agent can schedule a viewing, move leads and reopen them after reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  const state = await workspace(page, {}, [lead, contact], false, "agent");
  await page.goto("/panou/mesaje");
  await expect(page.getByRole("tab", { name: "Calendar" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const agenda = page.getByRole("region", { name: "Agenda zilei" });
  await expect(agenda.getByText("Ioana Marin", { exact: true })).toHaveCount(0);
  await agenda
    .getByRole("button", { name: /Alege ora Andrei Popescu/ })
    .click();
  const dialog = page.getByRole("dialog", { name: "Andrei Popescu" });
  await expect(dialog.getByText(lead.message)).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: "andrei@example.com" }),
  ).toHaveAttribute("href", "mailto:andrei@example.com");
  await expect(dialog.getByLabel("Data", { exact: true })).toHaveValue(today);
  await dialog.getByLabel("Ora", { exact: true }).fill("15:30");
  await dialog.getByRole("button", { name: /Salvează programarea/ }).click();
  await expect(agenda.getByText("15:30")).toBeVisible();
  await page.getByRole("tab", { name: "CRM" }).click();
  for (const label of [
    "Clienți noi",
    "Vizionare programată",
    "Follow-up",
    "Client închis",
    "Client pierdut",
  ])
    await expect(
      page.getByRole("region", { name: label, exact: true }),
    ).toBeVisible();
  const scheduled = page.getByRole("region", {
    name: "Vizionare programată",
    exact: true,
  });
  await expect(
    scheduled.getByText("Andrei Popescu", { exact: true }),
  ).toBeVisible();
  const newClients = page.getByRole("region", {
    name: "Clienți noi",
    exact: true,
  });
  await expect(
    newClients.getByText("Ioana Marin", { exact: true }),
  ).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Caută solicitări" });
  await search.fill("Ioana");
  await expect(
    scheduled.getByText("Andrei Popescu", { exact: true }),
  ).toHaveCount(0);
  await search.clear();
  await newClients
    .getByRole("combobox", { name: "Mută solicitarea de la Ioana Marin" })
    .selectOption("followup");
  const followup = page.getByRole("region", { name: "Follow-up", exact: true });
  await expect(
    followup.getByText("Ioana Marin", { exact: true }),
  ).toBeVisible();

  const drag = await scheduled
    .getByRole("button", { name: "Trage solicitarea de la Andrei Popescu" })
    .boundingBox();
  const closed = page.getByRole("region", {
    name: "Client închis",
    exact: true,
  });
  const destination = await closed.boundingBox();
  if (!drag || !destination) throw new Error("CRM columns did not open");
  await page.mouse.move(drag.x + drag.width / 2, drag.y + drag.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    destination.x + destination.width / 2,
    destination.y + 80,
    { steps: 14 },
  );
  await page.mouse.up();
  await expect(
    closed.getByText("Andrei Popescu", { exact: true }),
  ).toBeVisible();
  expect(
    state.leads.find((item) => item.name === "Andrei Popescu")?.crm_stage,
  ).toBe("closed");

  await page.goto(`/panou/mesaje?solicitare=${lead.id}`);
  await expect(
    page.getByRole("dialog", { name: "Andrei Popescu" }),
  ).toBeVisible();
  await expect(page.getByText(/Programare salvată/)).toContainText("15:30");
});

test("owners keep the existing inbox without agent tabs", async ({ page }) => {
  await workspace(page, {}, [lead], false, "owner");
  await page.goto("/panou/mesaje");
  await expect(
    page.locator(".inquiry-card").getByText("Andrei Popescu", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Calendar" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "CRM" })).toHaveCount(0);
});

test("the agent can move a card on mobile and the board scrolls within the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await workspace(page, {}, [lead], false, "agent");
  await page.goto("/panou/mesaje");
  await page.getByRole("tab", { name: "CRM" }).click();
  const board = page.locator(".agent-board");
  await expect(board).toBeVisible();
  expect(
    await board.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(391);
  await board
    .getByRole("combobox", { name: "Mută solicitarea de la Andrei Popescu" })
    .selectOption("scheduled");
  await expect(
    page.getByRole("dialog", { name: "Andrei Popescu" }),
  ).toBeVisible();
  await page.getByLabel("Ora", { exact: true }).fill("10:15");
  await page.getByRole("button", { name: /Salvează programarea/ }).click();
  await expect(
    page
      .getByRole("region", { name: "Vizionare programată", exact: true })
      .getByText("Andrei Popescu", { exact: true }),
  ).toHaveCount(1);
});
