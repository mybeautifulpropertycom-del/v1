import { expect, test } from "@playwright/test";
import { workspace, id } from "./workspace-fixture";

for (const template of ["editorial", "minimal", "panorama"]) {
  test(`${template}: mortgage simulator is available in samples and fits mobile`, async ({
    page,
  }, testInfo) => {
    await page.goto(`/modele/${template}`);
    const calculator = page.locator(".property-mortgage");
    await calculator.scrollIntoViewIfNeeded();
    await expect(calculator).toBeVisible();
    await expect(
      calculator.getByRole("heading", {
        name: "Estimează bugetul cu ușurință",
        exact: true,
      }),
    ).toBeVisible();
    await expect(calculator.locator(".mortgage-result dl")).toBeVisible();
    if (template === "editorial") {
      await expect(calculator.locator(".mortgage-property-photo")).toHaveCSS(
        "border-radius",
        "12px",
      );
      const settings = (await calculator
        .locator(".mortgage-controls")
        .boundingBox())!;
      const estimate = (await calculator
        .locator(".mortgage-result")
        .boundingBox())!;
      const chart = (await calculator
        .locator(".mortgage-result .mortgage-balance")
        .boundingBox())!;
      const schedule = (await calculator
        .locator(".mortgage-layout + .mortgage-schedule")
        .boundingBox())!;
      expect(settings.y).toBeCloseTo(estimate.y);
      expect(settings.x + settings.width).toBeLessThan(estimate.x);
      expect(chart.y).toBeGreaterThan(estimate.y);
      expect(chart.y + chart.height).toBeLessThan(estimate.y + estimate.height);
      expect(schedule.y).toBeGreaterThan(
        Math.max(settings.y + settings.height, estimate.y + estimate.height),
      );
      expect(schedule.x).toBeCloseTo(settings.x);
      expect(schedule.x + schedule.width).toBeCloseTo(
        estimate.x + estimate.width,
      );
      await calculator
        .getByRole("button", { name: "Vezi planul de rambursare" })
        .click();
      await expect(
        calculator.getByRole("heading", { name: "Planul de rambursare" }),
      ).toBeInViewport();
    }
    await expect(
      calculator.locator(
        ".mortgage-breakdown summary, .mortgage-breakdown svg",
      ),
    ).toHaveCount(0);
    await expect(calculator.locator(".mortgage-monthly strong")).toHaveCSS(
      "font-size",
      "72px",
    );
    await expect(
      calculator.getByRole("spinbutton", { name: /Dobândă anuală/ }),
    ).toHaveValue("4.7");
    await expect(calculator).toContainText("Preluat din anunț");
    await expect(calculator.getByText(/^Sold în mii de/)).toHaveCount(0);
    await expect(
      calculator.getByText("Estimarea se actualizează automat."),
    ).toHaveCount(0);
    const assumptions = calculator.locator(".mortgage-plan-button + details");
    const summary = assumptions.locator("summary");
    await expect(summary).toHaveText("Ipotezele calculului");
    const notes = assumptions.locator("p");
    await expect(notes.first()).toBeHidden();
    await summary.click();
    await expect(notes.first()).toBeVisible();
    await expect(notes).toHaveText([
      "Simulare orientativă. Comisioanele, asigurările și taxele nu sunt incluse. Dobânda inițială de 4,7% este un exemplu, nu o ofertă bancară sau DAE. Calculul presupune rate egale și aceeași dobândă pe toată perioada.",
      "Dobânda variabilă (inclusiv IRCC + marjă), cursul valutar și condițiile băncii pot modifica rata. Avansul minim, eligibilitatea și durata acceptată sunt stabilite de bancă. Cursul pentru RON este orientativ și editabil.",
    ]);
    await summary.click();
    await expect
      .poll(() =>
        calculator
          .locator(".mortgage-property-photo")
          .evaluate(
            (img) =>
              img instanceof HTMLImageElement &&
              img.complete &&
              img.naturalWidth > 0,
          ),
      )
      .toBe(true);
    await calculator.screenshot({
      path: testInfo.outputPath(`mortgage-${template}.png`),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(calculator.locator(".mortgage-monthly strong")).toHaveCSS(
      "font-size",
      "47px",
    );
    await expect(calculator.locator(".mortgage-result dl")).toBeVisible();
    if (template === "editorial") {
      const settings = (await calculator
        .locator(".mortgage-controls")
        .boundingBox())!;
      const estimate = (await calculator
        .locator(".mortgage-result")
        .boundingBox())!;
      const chart = (await calculator
        .locator(".mortgage-result .mortgage-balance")
        .boundingBox())!;
      const schedule = (await calculator
        .locator(".mortgage-layout + .mortgage-schedule")
        .boundingBox())!;
      expect(estimate.y).toBeGreaterThan(settings.y + settings.height);
      expect(chart.y + chart.height).toBeLessThan(estimate.y + estimate.height);
      expect(schedule.y).toBeGreaterThanOrEqual(estimate.y + estimate.height);
      expect(schedule.width).toBeCloseTo(estimate.width);
      await expect(calculator).toHaveCSS("padding-left", "20px");
      await expect(calculator.locator(".mortgage-schedule")).toHaveCSS(
        "border-top-width",
        "0px",
      );
      await expect(calculator.locator(".mortgage-schedule")).toHaveCSS(
        "padding-top",
        "20px",
      );
    }
    await summary.click();
    await expect(notes.last()).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await calculator.screenshot({
      path: testInfo.outputPath(`mortgage-${template}-mobile.png`),
    });
  });
}
test("saved property price drives financing; visitors can adjust the estimate without editing the listing", async ({
  page,
}) => {
  const state = await workspace(page, {
    price: 100000,
    currency: "EUR",
    transaction: "sale",
  });
  await page.goto(`/previzualizare/${id}`);
  const calculator = page.locator(".property-mortgage");
  await calculator.scrollIntoViewIfNeeded();
  await expect(calculator.locator(".mortgage-price strong")).toContainText(
    "100.000",
  );
  await expect(calculator.locator(".mortgage-monthly strong")).toHaveText(
    "415",
  );
  await calculator.getByRole("button", { name: "RON", exact: true }).click();
  await expect(
    calculator.getByRole("spinbutton", { name: /Curs de calcul/ }),
  ).toHaveValue("5");
  await expect(calculator.locator(".mortgage-monthly strong")).toHaveText(
    "2.075",
  );
  await calculator.getByRole("spinbutton", { name: /Curs de calcul/ }).fill("");
  await expect(calculator.getByRole("alert")).toBeVisible();
  await expect(calculator.locator(".mortgage-monthly strong")).toHaveText("—");
  await calculator
    .getByRole("spinbutton", { name: /Curs de calcul/ })
    .fill("5");
  await calculator
    .getByRole("spinbutton", { name: /Dobândă anuală/ })
    .fill("0");
  await expect(calculator.locator(".mortgage-monthly strong")).toHaveText(
    "1.111",
  );
  await calculator.getByRole("slider", { name: "Avansul tău" }).press("End");
  await expect(calculator.locator(".mortgage-monthly strong")).toHaveText("0");
  expect(state.property.price).toBe(100000);
  state.property.price = 200000;
  await page.reload();
  await expect(calculator.locator(".mortgage-price strong")).toContainText(
    "200.000",
  );
  await expect(calculator.locator(".mortgage-monthly strong")).toHaveText(
    "830",
  );
});
test("rentals and unspecified prices never show a mortgage estimate", async ({
  page,
}) => {
  const state = await workspace(page, { transaction: "rent", price: 1000 });
  await page.goto(`/previzualizare/${id}`);
  await expect(page.locator(".heritage-story-copy")).toBeVisible();
  await expect(page.locator(".property-mortgage")).toHaveCount(0);
  state.property.transaction = "sale";
  state.property.price = 0;
  await page.reload();
  await expect(page.locator(".heritage-story-copy")).toBeVisible();
  await expect(page.locator(".property-mortgage")).toHaveCount(0);
});

test("the estimate remains readable when the listing photograph is missing or unavailable", async ({
  page,
}) => {
  const state = await workspace(page, {
    price: 100000,
    currency: "EUR",
    transaction: "sale",
    images: [],
  });
  await page.goto(`/previzualizare/${id}`);
  const calculator = page.locator(".property-mortgage");
  await calculator.scrollIntoViewIfNeeded();
  await expect(calculator.locator(".mortgage-monthly strong")).toHaveText(
    "415",
  );
  await expect(calculator.locator(".mortgage-property-photo")).toHaveCount(0);
  state.property.images = ["https://missing-photo.invalid/missing.webp"];
  await page.route("**/missing.webp*", (route) => route.abort());
  await page.reload();
  await calculator.scrollIntoViewIfNeeded();
  await expect(calculator.locator(".mortgage-result")).not.toHaveClass(
    /has-photo/,
  );
  await expect(calculator.locator(".mortgage-monthly strong")).toHaveText(
    "415",
  );
  await expect(calculator.locator(".mortgage-property-photo")).toHaveCount(0);
});

test("graphs and repayment rows update together, paginate and reset after changing assumptions", async ({
  page,
}) => {
  await workspace(page, {
    price: 100000,
    currency: "EUR",
    transaction: "sale",
  });
  await page.goto(`/previzualizare/${id}`);
  const calculator = page.locator(".property-mortgage");
  await calculator.scrollIntoViewIfNeeded();
  await expect(calculator.locator(".mortgage-controls svg")).toHaveCount(0);
  await expect(calculator.locator("tbody tr")).toHaveCount(6);
  await expect(calculator.locator("tbody tr").first().locator("th")).toHaveText(
    "1",
  );
  await expect(
    calculator.locator("tbody tr").first().locator("td").nth(2),
  ).toContainText("313,33");
  await calculator
    .getByRole("button", { name: "Următoarele 6", exact: true })
    .click();
  await expect(calculator.locator("tbody tr").first().locator("th")).toHaveText(
    "7",
  );
  await calculator
    .getByRole("spinbutton", { name: "Dobândă anuală", exact: true })
    .fill("0");
  await expect(calculator.locator("tbody tr").first().locator("th")).toHaveText(
    "1",
  );
  await expect(
    calculator.locator("tbody tr").first().locator("td").nth(2),
  ).toContainText("0,00");
  await expect(calculator.locator(".mortgage-donut")).toHaveAttribute(
    "aria-label",
    /dobândă totală 0/,
  );
  await calculator
    .getByRole("combobox", { name: "Perioada creditului", exact: true })
    .selectOption("5");
  await expect(calculator.locator(".mortgage-pagination")).toContainText(
    "din 60",
  );
  await calculator
    .getByRole("spinbutton", { name: "Avansul tău", exact: true })
    .fill("100");
  await expect(calculator.locator(".mortgage-monthly strong")).toHaveText("0");
  await expect(
    calculator.locator("tbody tr").first().locator("td").last(),
  ).toContainText("0,00");
  await calculator
    .getByRole("spinbutton", { name: "Dobândă anuală", exact: true })
    .fill("");
  await expect(calculator.getByRole("alert")).toBeVisible();
  await expect(calculator.locator("tbody tr")).toHaveCount(0);
  await expect(
    calculator.getByRole("button", {
      name: "Vezi planul de rambursare",
      exact: true,
    }),
  ).toBeDisabled();
});
