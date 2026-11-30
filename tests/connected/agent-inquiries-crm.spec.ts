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
  const tabs = page.getByRole("tablist", { name: "Mesaje și vizionări" });
  await expect(tabs.getByRole("tab")).toHaveText(["Mesaje", "Calendar", "CRM"]);
  const messages = tabs.getByRole("tab", { name: "Mesaje", exact: true });
  await expect(messages).toHaveAttribute("aria-selected", "true");
  await messages.press("ArrowRight");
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
  await workspace(page, {}, [lead, contact], false, "owner");
  await page.goto("/panou/mesaje");
  await expect(
    page.locator(".inquiry-card").getByText("Andrei Popescu", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "Mesaje", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Calendar" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "CRM" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Adaugă în calendar/ }),
  ).toHaveCount(0);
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

test("the agent inbox stays in sync with the calendar and the CRM", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await workspace(page, {}, [lead, contact], false, "agent");
  await page.goto("/panou/mesaje");
  const tabs = page.getByRole("tablist", { name: "Mesaje și vizionări" });
  const messages = tabs.getByRole("tab", { name: "Mesaje", exact: true });
  const crm = tabs.getByRole("tab", { name: "CRM", exact: true });
  await expect(crm).toBeInViewport();
  await expect(messages).toHaveAttribute("aria-selected", "true");
  const message = page
    .locator(".inquiry-card")
    .filter({ has: page.getByRole("heading", { name: lead.name }) });
  await expect(message).toContainText(lead.message);
  await expect(message.getByRole("link", { name: lead.email })).toBeVisible();
  await message
    .getByRole("button", {
      name: `Marchează mesajul de la ${lead.name} ca citit`,
    })
    .click();
  await expect(message.locator(".lead-new-label")).toHaveCount(0);
  await crm.click();
  const crmCard = page.locator(".agent-crm-card").filter({
    has: page.getByRole("button", {
      name: `Deschide solicitarea de la ${lead.name}`,
    }),
  });
  await expect(crmCard).toBeVisible();
  await expect(crmCard.getByText("Nou", { exact: true })).toHaveCount(0);
  await crm.press("ArrowRight");
  await expect(messages).toHaveAttribute("aria-selected", "true");
  page.once("dialog", (dialog) => dialog.accept());
  await message
    .getByRole("button", { name: `Șterge mesajul de la ${lead.name}` })
    .click();
  await expect(message).toHaveCount(0);
  await tabs.getByRole("tab", { name: "Calendar" }).click();
  await expect(
    page.getByRole("region", { name: "Agenda zilei" }),
  ).toContainText("Nicio cerere sau vizionare în această zi.");
  await crm.click();
  await expect(crmCard).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: `Deschide solicitarea de la ${contact.name}`,
    }),
  ).toBeVisible();
});

test("clicking or tapping the date and time fields opens their native selectors", async ({
  browser,
}) => {
  for (const touch of [false, true]) {
    const page = await browser.newPage({
      hasTouch: touch,
      locale: "en-US",
      viewport: touch
        ? { width: 390, height: 844 }
        : { width: 1440, height: 940 },
    });
    try {
      await page.addInitScript(() => {
        HTMLInputElement.prototype.showPicker = function () {
          document.documentElement.dataset.activeSchedulePicker = this.type;
        };
      });
      await workspace(page, {}, [lead], false, "agent");
      await page.goto(`/panou/mesaje?solicitare=${lead.id}`);
      const dialog = page.getByRole("dialog", { name: lead.name });
      const dateInput = dialog.getByLabel("Data", { exact: true });
      const year = Number(today.slice(0, 4)) + 1;
      await dateInput.fill(`${year}-12-31`);
      await expect(
        dialog.getByText(`31/12/${year}`, { exact: true }),
      ).toBeVisible();
      for (const [label, type] of [
        ["Data", "date"],
        ["Ora", "time"],
      ]) {
        const input = dialog.getByLabel(label, { exact: true });
        const options = { position: { x: 10, y: 20 } };
        if (touch) await input.tap(options);
        else await input.click(options);
        await expect(page.locator("html")).toHaveAttribute(
          "data-active-schedule-picker",
          type,
        );
      }
      await dateInput.press("Enter");
      await expect(page.locator("html")).toHaveAttribute(
        "data-active-schedule-picker",
        "date",
      );
    } finally {
      await page.close();
    }
  }
});

test("the example client appears in all three agent tabs and can only be removed from the lost column", async ({
  page,
}) => {
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const testClient = {
    ...lead,
    name: "Client Test",
    email: "client@test.ro",
    phone: "0740 100 100",
    message:
      "Bună ziua! Aș vrea să programez o vizionare. Adresă: Strada Traian 15, București",
    viewing_requested_on: tomorrow.toISOString().slice(0, 10),
    is_demo: true,
    crm_removed_at: null,
  };
  await workspace(page, {}, [testClient], false, "agent");
  await page.goto("/panou/mesaje");
  await expect(page.locator(".inbox-unread-badge")).toHaveText("01");
  await expect(page.locator(".inquiry-card")).toContainText("Client Test");
  await expect(page.locator(".inquiry-card")).toContainText("Strada Traian 15");
  await expect(page.getByRole("link", { name: "client@test.ro" })).toHaveCount(
    0,
  );
  await page.getByRole("tab", { name: "Calendar" }).click();
  const agenda = page.getByRole("region", { name: "Agenda zilei" });
  await agenda.getByRole("button", { name: /Client Test/ }).click();
  const detail = page.getByRole("dialog", { name: "Client Test" });
  await expect(detail.getByLabel("Data", { exact: true })).toHaveValue(
    testClient.viewing_requested_on,
  );
  await expect(detail.getByRole("button", { name: /Șterge/ })).toHaveCount(0);
  await detail
    .getByRole("button", { name: "Închide detaliile solicitării" })
    .click();
  await page.getByRole("tab", { name: "CRM" }).click();
  const card = page
    .locator(".agent-crm-card")
    .filter({
      has: page.getByRole("button", {
        name: "Deschide solicitarea de la Client Test",
      }),
    });
  await expect(card.getByText("Demonstrativ")).toBeVisible();
  const stage = card.getByRole("combobox");
  const remove = card.getByRole("button", {
    name: "Șterge din CRM solicitarea de la Client Test",
  });
  await expect(remove).toHaveCount(0);
  await stage.selectOption("lost");
  await expect(remove).toBeVisible();
  await stage.selectOption("followup");
  await expect(
    page
      .getByRole("region", { name: "Follow-up", exact: true })
      .getByText("Client Test", { exact: true }),
  ).toBeVisible();
  await expect(remove).toHaveCount(0);
  await stage.selectOption("lost");
  await expect(remove).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await remove.click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".inquiry-card")).toContainText("Client Test");
  await page.getByRole("tab", { name: "CRM" }).click();
  await expect(card).toHaveCount(0);
});

test("the agent can schedule a contact-form lead directly from the inbox", async ({
  page,
}) => {
  await workspace(page, {}, [contact, lead], false, "agent");
  await page.goto("/panou/mesaje");
  const tabs = page.getByRole("tablist", { name: "Mesaje și vizionări" });
  await expect(tabs.getByRole("tab")).toHaveText(["Mesaje", "Calendar", "CRM"]);

  const add = page.getByRole("button", {
    name: `Adaugă în calendar solicitarea de la ${contact.name}`,
  });
  await expect(
    page.getByRole("button", {
      name: `Adaugă în calendar solicitarea de la ${lead.name}`,
    }),
  ).toHaveCount(0);
  await add.click();
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const date = tomorrow.toISOString().slice(0, 10);
  const dialog = page.getByRole("dialog", { name: contact.name });
  await dialog.getByLabel("Data", { exact: true }).fill(date);
  await dialog.getByLabel("Ora", { exact: true }).fill("16:45");
  await dialog.getByRole("button", { name: /Salvează programarea/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(add).toHaveCount(0);

  await tabs.getByRole("tab", { name: "Calendar" }).click();
  await expect(
    page
      .getByRole("region", { name: "Agenda zilei" })
      .getByRole("button", { name: /16:45 Ioana Marin/ }),
  ).toBeVisible();
  await tabs.getByRole("tab", { name: "CRM" }).click();
  await expect(
    page
      .getByRole("region", { name: "Vizionare programată", exact: true })
      .getByText(contact.name, { exact: true }),
  ).toBeVisible();
});
