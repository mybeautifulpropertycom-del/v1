import { test, expect } from "@playwright/test";
import path from "node:path";
import { photos } from "../../src/lib/demo";

test("dashboard filters, searches, and changes view without fabricated analytics", async ({
  page,
}) => {
  await page.goto("/panou");
  await expect(page.locator(".property-card")).toHaveCount(3);
  await expect(page.locator("html")).toHaveAttribute("lang", "ro");
  await page.getByRole("tab", { name: "Ciorne" }).click();
  await expect(page.locator(".property-card")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Penthouse cu terasă" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Toate", exact: false }).click();
  await page.getByRole("textbox", { name: "Caută proprietăți" }).fill("Cluj");
  await expect(page.locator(".property-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Șterge căutarea" }).click();
  await page.getByRole("button", { name: "Vizualizare listă" }).click();
  await expect(page.locator(".property-grid")).toHaveClass(/list-layout/);
  await page.getByRole("button", { name: "Filtrare și sortare" }).click();
  await page.getByLabel("Tipul proprietății").selectOption("House");
  await expect(page.locator(".property-card")).toHaveCount(1);
});

test("agent creates, uploads, publishes locally, reloads, edits and unpublishes a listing", async ({
  page,
}) => {
  await page.goto("/panou/proprietati/noua");
  await page.getByLabel("Titlul proprietății").fill("A new chapter in Austin");
  await page.getByLabel("Adresă", { exact: false }).fill("Austin, TX");
  await page.getByLabel("Preț", { exact: true }).fill("695000");
  await page.getByLabel("Suprafață utilă (m²)", { exact: true }).fill("2100");
  await page
    .getByRole("button", { name: "Grădină privată", exact: true })
    .click();
  await page.getByRole("button", { name: "Adaugă fotografiile" }).click();
  await expect(
    page.getByRole("heading", { name: "Adaugă fotografiile" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Alege prezentarea" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publică prezentarea" }),
  ).toBeDisabled();
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.join(process.cwd(), "public/images/villa.jpg"));
  await expect(page.locator(".image-editor-card")).toHaveCount(1);
  await page.getByRole("button", { name: /The Atelier/ }).click();
  await page.getByRole("button", { name: "Publică prezentarea" }).click();
  await expect(page).toHaveURL(/\/panou\/proprietati\/[a-f0-9-]+$/);
  await page.getByRole("button", { name: "Publică în demo" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Site-ul proprietății a fost publicat și pregătit de distribuire.",
  );
  await page.getByRole("button", { name: "Înapoi la editare" }).click();
  await page.getByRole("button", { name: /Detaliile proprietății/ }).click();
  await expect(page.locator(".published-card")).toContainText(
    "Publicat în demo",
  );
  const editorUrl = page.url();
  await page.reload();
  await expect(page.getByLabel("Titlul proprietății")).toHaveValue(
    "A new chapter in Austin",
  );
  const propertyId = editorUrl.split("/").pop();
  await page.goto(`/previzualizare/${propertyId}`);
  await expect(page.locator(".website-panorama")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "A new chapter in Austin", level: 1 }),
  ).toBeVisible();
  await expect(page.locator(".atelier-cover img")).toHaveJSProperty(
    "naturalWidth",
    540,
  );
  await page.goto(editorUrl);
  await page.getByLabel("Titlul proprietății").fill("An even better chapter");
  await page.getByRole("button", { name: /Fotografii și prezentare/ }).click();
  const publishedStep = page.getByRole("region", {
    name: "Fotografii și prezentare",
  });
  await expect(
    publishedStep.getByRole("heading", { name: "Adaugă fotografiile" }),
  ).toBeVisible();
  await publishedStep.getByRole("button", { name: /^The Heritage/ }).click();
  await publishedStep
    .getByRole("button", { name: "Publică prezentarea" })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Modificările au fost salvate" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto(`/previzualizare/${propertyId}`);
  await expect(page.locator(".website-minimal")).toBeVisible();
  await page.goto(editorUrl);
  await page.getByRole("button", { name: "Șterge site-ul publicat" }).click();
  await expect(page.locator(".published-card")).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Titlul proprietății")).toHaveValue(
    "An even better chapter",
  );
});

for (const touch of [false, true]) {
  test.describe(touch ? "Touch photo editor" : "Desktop photo editor", () => {
    test.use({
      hasTouch: touch,
      viewport: touch
        ? { width: 390, height: 720 }
        : { width: 1440, height: 1000 },
    });

    test("dragging photo 8 to position 2 preserves the saved order and cover", async ({
      page,
    }) => {
      const editorPath = "/panou/proprietati/demo-penthouse";
      const openPhotos = () =>
        page.getByRole("button", { name: "Adaugă fotografiile" }).click();
      await page.goto(editorPath);
      await openPhotos();
      await page
        .locator('input[type="file"]')
        .setInputFiles(
          Object.values(photos).map((file) =>
            path.join(process.cwd(), "public", file),
          ),
        );

      const cards = page.locator(".image-editor-card");
      const sources = (images = cards.locator("img")) =>
        images.evaluateAll((items) =>
          items.map((item) => item.getAttribute("src")),
        );
      await expect(cards).toHaveCount(8);
      await page.getByRole("button", { name: "Închide notificarea" }).click();
      const before = await sources();
      const source = page.getByRole("button", {
        name: "Mută fotografia 8",
        exact: true,
      });
      const target = cards.nth(1).locator(".image-editor-preview");
      await (touch ? source : target).evaluate(
        (element, isTouch) =>
          element.scrollIntoView({
            block: isTouch ? "center" : "start",
            behavior: "instant",
          }),
        touch,
      );
      const start = await source.boundingBox();
      const end = await target.boundingBox();
      if (!start || !end)
        throw new Error("Drag source and target must be visible");
      const from = {
        x: start.x + start.width / 2,
        y: start.y + start.height / 2,
      };
      const to = { x: end.x + end.width / 2, y: end.y + end.height / 2 };
      expect(
        await source.evaluate(
          (handle, point) =>
            handle.contains(document.elementFromPoint(point.x, point.y)),
          from,
        ),
      ).toBe(true);

      if (touch) {
        expect(end.y + end.height).toBeLessThan(0);
        const edge = { x: to.x, y: 90 };
        const input = await page.context().newCDPSession(page);
        await input.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [from],
        });
        for (let step = 1; step <= 20; step++) {
          await input.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [
              {
                x: from.x + ((edge.x - from.x) * step) / 20,
                y: from.y + ((edge.y - from.y) * step) / 20,
              },
            ],
          });
        }
        await expect(cards.nth(7)).toHaveAttribute("data-dragging", "true");
        const gridTop = () =>
          page
            .locator(".image-editor-grid")
            .evaluate((grid) => grid.getBoundingClientRect().top);
        await expect.poll(gridTop).toBeGreaterThan(55);
        await input.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: to.x, y: Math.max(151, (await gridTop()) + 72) }],
        });
        await expect(cards.nth(1)).toHaveAttribute("data-drop-target", "true");
        await input.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        await input.detach();
      } else {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 20 });
        await expect(cards.nth(7)).toHaveAttribute("data-dragging", "true");
        await page.mouse.up();
      }

      const reordered = [before[0], before[7], ...before.slice(1, 7)];
      await expect.poll(sources).toEqual(reordered);
      await expect(
        cards.first().getByText("Fotografie de copertă"),
      ).toBeVisible();

      if (!touch) {
        const handle = page.getByRole("button", {
          name: "Mută fotografia 2",
          exact: true,
        });
        await handle.press("Space");
        await handle.press("ArrowLeft");
        await handle.press("Escape");
        await expect.poll(sources).toEqual(reordered);
      }

      await cards
        .nth(1)
        .getByRole("button", { name: "Setează drept copertă" })
        .click();
      const finalOrder = [before[7], ...before.slice(0, 7)];
      await expect.poll(sources).toEqual(finalOrder);
      await page.getByRole("button", { name: "Salvează modificările" }).click();
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: "Modificările au fost salvate" }),
      ).toBeVisible();

      await page.reload();
      await openPhotos();
      expect(await sources()).toEqual(finalOrder);

      await page.goto("/previzualizare/demo-penthouse");
      await expect(page.locator(".atelier-cover img")).toHaveAttribute(
        "src",
        finalOrder[0]!,
      );
      await page.locator(".atelier-cover").click();
      const galleryImages = page.locator(".property-photo-thumbnails img");
      await expect(galleryImages).toHaveCount(finalOrder.length);
      expect(await sources(galleryImages)).toEqual(finalOrder);
    });
  });
}

test("editing contact details updates all three saved previews", async ({
  page,
}) => {
  await page.goto("/panou/profil");
  await page.getByLabel("Nume complet").fill("Taylor Parker");
  await page.getByLabel("E-mail public de contact").fill("taylor@example.com");
  await page.getByRole("button", { name: "Salvează modificările" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Profilul tău a fost salvat",
  );
  for (const id of ["demo-villa", "demo-apartment", "demo-penthouse"]) {
    await page.goto(`/previzualizare/${id}`);
    await expect(page.locator(".landing-agent-profile")).toContainText(
      "Taylor Parker",
    );
    await expect(
      page.locator('.landing-agent a[href="mailto:taylor@example.com"]'),
    ).toBeVisible();
  }
});

test("each template has working gallery controls and honest preview contact behavior", async ({
  page,
}) => {
  test.setTimeout(90000); // Loads all 40 photographs across each of three templates.
  for (const template of ["editorial", "minimal", "panorama"]) {
    await page.goto(`/modele/${template}`);
    await expect(page.locator(`.website-${template}`)).toBeVisible();
    const inlineOnly = template === "panorama";
    const gallery = page.locator(
      inlineOnly ? ".property-photo-thumbnails" : "#gallery",
    );
    const opener =
      template === "panorama"
        ? page.locator(".atelier-cover")
        : gallery.getByRole("button", {
            name: "Mărește fotografia proprietății 1",
            exact: true,
          });
    await opener.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(gallery.locator("img")).toHaveCount(40);
    await page.keyboard.press("ArrowRight");
    await expect(page.locator(".property-photo-count")).toHaveText("2 / 40");
    if (!inlineOnly) await page.keyboard.press("Escape");
    // Offscreen photographs load lazily. Check them after bringing each
    // gallery image into view, rather than requiring every image at page load.
    for (const photo of await gallery.locator("img").all()) {
      await photo.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          photo.evaluate((image) => (image as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);
    }
    if (inlineOnly) await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.getByLabel("Numele tău").fill("Alex Popescu");
  await page.getByLabel("Adresă de e-mail").fill("alex@example.com");
  await page
    .getByLabel("Mesajul tău")
    .fill("I would love to arrange a showing.");
  await page
    .getByRole("button", { name: "Încearcă formularul de contact" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Aceasta este o previzualizare. Nu a fost trimis niciun mesaj.",
  );
});

test("incomplete properties cannot publish", async ({ page }) => {
  await page.goto("/panou/proprietati/noua");
  await page.getByRole("button", { name: /Fotografii și prezentare/ }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Adaugă un titlu" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Salvează modificările" }).click();
  await expect(page).toHaveURL(/\/panou\/proprietati\/[a-f0-9-]+$/);
  const id = new URL(page.url()).pathname.split("/").at(-1);
  await page.goto(`/previzualizare/${id}`);
  await page
    .locator(".inline-edit-toolbar")
    .getByRole("button", { name: "Publică proprietatea" })
    .click();
  await page.getByRole("button", { name: "Publică în demo" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Adaugă cel puțin o fotografie.",
  );
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Titlul trebuie să conțină cel puțin 5 caractere.",
  );
});

test("inline editing saves the property headline and survives reload", async ({
  page,
}) => {
  await page.goto("/previzualizare/demo-villa");
  await page.getByRole("button", { name: "Editează pe pagină" }).click();
  await page
    .getByRole("textbox", { name: "Editează titlul proprietății" })
    .fill("The Garden Residence");
  await page
    .getByRole("textbox", { name: "Editează titlul proprietății" })
    .press("Tab");
  await page.getByRole("button", { name: "Salvează site-ul" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Modificările site-ului au fost salvate.",
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "The Garden Residence", level: 1 }),
  ).toBeVisible();
});

test("public routes do not leak local demo data and contact API validates requests", async ({
  request,
  page,
}) => {
  const publicPage = await request.get("/p/the-palm-residence-demo");
  expect(publicPage.status()).toBe(404);
  const invalid = await request.post("/api/inquiries", {
    data: { email: "invalid" },
  });
  expect(invalid.status()).toBe(400);
  const notConnected = await request.post("/api/inquiries", {
    data: {
      slug: "some-home",
      name: "Alex Popescu",
      email: "alex@example.com",
      phone: "",
      message: "I would love to arrange a showing.",
      website: "",
    },
  });
  expect(notConnected.status()).toBe(503);
  await page.goto("/autentificare");
  await expect(
    page.getByRole("link", { name: "Explorează versiunea demo" }),
  ).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
});

test("mobile dashboard, editor, and three designs fit the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/panou");
  await expect(page.locator(".property-card")).toHaveCount(3);
  await page.getByRole("button", { name: "Deschide meniul" }).click();
  await page.getByRole("link", { name: "Profilul meu", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Câteva cuvinte despre tine." }),
  ).toBeVisible();
  for (const route of [
    "/panou",
    "/panou/proprietati/demo-villa",
    "/panou/modele",
    "/modele/editorial",
    "/modele/minimal",
    "/modele/panorama",
  ]) {
    await page.goto(route);
    await expect(page.locator("h1")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      route,
    ).toBe(true);
  }
});
