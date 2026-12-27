import { expect, test, type Page } from "@playwright/test";
import { workspace, id, owner } from "./workspace-fixture";
import { propertyStorySource } from "../../src/lib/property-story";
import { stripeElementsFixture } from "./stripe-elements-fixture";
import { storyFixture } from "../story-fixture";

async function fixture(page: Page, publishedPath = "/123-palm-drive") {
  const state = await workspace(page);
  await page.route("**/api/property-story", (route) =>
    route.fulfill({
      json: {
        draft: storyFixture(state.property),
        source: propertyStorySource(state.property),
      },
    }),
  );
  let paid = false,
    published = false,
    postCount = 0;
  const conversions: unknown[] = [];
  await page.exposeFunction("recordAdsConversion", (data: unknown) => {
    conversions.push(data);
  });
  await page.addInitScript(() => {
    Object.assign(window, {
      gtag: (command: string, event: string, data: unknown) => {
        if (command === "event" && event === "conversion")
          void (
            window as unknown as {
              recordAdsConversion: (data: unknown) => void;
            }
          ).recordAdsConversion(data);
      },
    });
  });
  await page.route("**/api/properties/first-publication?*", (route) => {
    expect(new URL(route.request().url()).searchParams.get("propertyId")).toBe(
      id,
    );
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    expect(published || paid).toBe(true);
    return route.fulfill({ json: { firstPublication: true } });
  });
  let selected: "photos" | "video" = "photos";
  let videoGate: Promise<void> | null = null;
  const holdVideoCheckout = () => {
    let release!: () => void;
    videoGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return () => {
      videoGate = null;
      release();
    };
  };
  await page.route("**/api/billing/checkout**", async (route) => {
    if (route.request().method() === "POST") {
      postCount++;
      selected = route.request().postDataJSON().package;
      expect(["photos", "video"]).toContain(selected);
      expect(route.request().postDataJSON()).toEqual({
        propertyId: id,
        embedded: true,
        package: selected,
        ...(selected === "video" && { videoOnly: true }),
        ...(selected === "photos" && { publishFree: true }),
      });
      if (selected === "photos") {
        published = true;
        state.property.status = "published";
        return route.fulfill({
          json: {
            published: true,
            allowed: true,
            paid: false,
            package: "photos",
            videoIncluded: false,
            publicPath: publishedPath,
          },
        });
      }
      if (videoGate) await videoGate;
      return route.fulfill({
        json: {
          clientSecret: "cs_live_browser_secret_fake",
          publishableKey: "pk_live_browser",
          mode: "live",
          package: selected,
          amount: 17500,
          billingDetails: {
            name: "Saved Agent",
            email: "saved@example.com",
            phone: "+40700123456",
          },
        },
      });
    }
    if (paid) {
      state.property.status = "published";
      selected = "video";
    }
    const visible = published || paid || state.property.status === "published";
    return route.fulfill({
      json: {
        enabled: true,
        mode: "live",
        canPurchase: true,
        requiresPayment: true,
        upgradeAvailable: true,
        pendingVideoUpgrade: visible && selected === "video" && !paid,
        paid,
        allowed: selected === "video" ? paid : visible,
        published: visible,
        publicPath: "/123-palm-drive",
        package: postCount ? selected : null,
        videoIncluded: selected === "video",
        videoStatus: paid && selected === "video" ? "queued" : null,
      },
    });
  });
  await stripeElementsFixture(page);
  await page.exposeFunction("markPaid", () => {
    paid = true;
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, "__paymentCompleted", {
      set() {
        void (window as unknown as { markPaid: () => void }).markPaid();
      },
    });
  });
  return {
    state,
    conversions,
    holdVideoCheckout,
    get posts() {
      return postCount;
    },
  };
}
const firstPublicationConversion = {
  send_to: "AW-18620981399/hAqJCKalrscdEJfBlq9F",
  value: 1,
  currency: "RON",
  transaction_id: `publication-${owner}`,
};

async function chooseVideo(page: Page) {
  const close = page.getByRole("button", {
    name: "Înapoi la editare",
    exact: true,
  });
  await expect(close).toBeVisible();
  await close.click();
  await page
    .locator(".inline-edit-toolbar")
    .getByRole("button", { name: "Generează video", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Continuă la plată · 175 RON", exact: true })
    .click();
}

for (const template of ["editorial", "minimal", "panorama"] as const) {
  test(`${template}: standard photos publish directly without a package choice or charge`, async ({
    page,
  }) => {
    const setup = await fixture(page);
    setup.state.property.template = template;
    await page.goto(`/previzualizare/${id}`);
    await page
      .locator(".inline-edit-toolbar")
      .getByRole("button", { name: "Publică proprietatea" })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Site-ul proprietății a fost publicat și pregătit de distribuire.",
    );
    await expect(page.getByRole("radio")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Plătește/ })).toHaveCount(
      0,
    );
    await expect
      .poll(() => setup.conversions)
      .toEqual([firstPublicationConversion]);
    await page.getByRole("button", { name: "Înapoi la editare" }).click();
    await expect(page.locator("#film video")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".inline-edit-toolbar")).toBeVisible();
    expect(setup.posts).toBe(1);
    expect(setup.state.property.status).toBe("published");
  });
}

for (const width of [1440, 390, 320]) {
  test(`optional video example fits at ${width}px and opening it does not charge`, async ({
    page,
  }) => {
    const setup = await fixture(page);
    setup.state.property.status = "published";
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/previzualizare/${id}`);
    await page
      .locator(".inline-edit-toolbar")
      .getByRole("button", { name: "Generează video", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Generează video" }),
    ).toBeVisible();
    await expect(dialog.locator("video")).toHaveAttribute(
      "src",
      "/videos/publication-video-example.mp4",
    );
    await expect(dialog.locator("video")).toHaveAttribute("controls", "");
    await expect(dialog).toContainText("175 RON");
    await expect(dialog).toContainText("fotografiile pe care le-ai adăugat");
    await expect(dialog.getByRole("radio")).toHaveCount(0);
    expect(setup.posts).toBe(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await dialog.screenshot({
      path: `/workspace/previews/optional-video-${width}.png`,
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
}

test("video payment uses 175 RON and starts only after the separate confirmation", async ({
  page,
}) => {
  const setup = await fixture(page);
  await page.goto(`/previzualizare/${id}`);
  await page
    .locator(".inline-edit-toolbar")
    .getByRole("button", { name: "Publică proprietatea" })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Site-ul proprietății a fost publicat și pregătit de distribuire.",
  );
  const releaseCheckout = setup.holdVideoCheckout();
  await chooseVideo(page);
  await expect(
    page
      .getByRole("dialog")
      .getByRole("heading", { name: "Generează video", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Se încarcă formularul…", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("heading", {
      name: "Pregătită pentru următorul capitol.",
      exact: true,
    }),
  ).toHaveCount(0);
  releaseCheckout();
  await expect(
    page.getByRole("button", { name: "Plătește 175 RON" }),
  ).toBeVisible();
  expect(setup.posts).toBe(2);
  expect(setup.state.property.status).toBe("published");
  await page.getByRole("button", { name: "Plătește 175 RON" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Generarea videoclipului este pregătită.",
  );
  await expect(
    page
      .getByRole("dialog")
      .getByRole("link", { name: "Vezi site-ul publicat" }),
  ).toBeVisible();
  expect(setup.posts).toBe(2);
});

for (const route of ["/panou", `/panou/proprietati/${id}`]) {
  test(`video action placement at ${route} does not create a charge`, async ({
    page,
  }) => {
    const setup = await fixture(page);
    setup.state.property.status = "published";
    await page.goto(route);
    const guide = page.getByRole("button", {
      name: "Închide ghidul",
      exact: true,
    });
    if (await guide.isVisible()) await guide.click();
    if (route !== "/panou") {
      await expect(
        page.getByRole("heading", { name: "Fiecare detaliu contează." }),
      ).toBeVisible();
      await expect(
        page
          .locator(".editor-header-actions")
          .getByRole("button", { name: "Generează video", exact: true }),
      ).toHaveCount(0);
      expect(setup.posts).toBe(0);
      return;
    }
    await page
      .getByRole("button", { name: "Generează video", exact: true })
      .first()
      .click();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("heading", { name: "Generează video" }),
    ).toBeVisible();
    expect(setup.posts).toBe(0);
    await expect(
      page.getByRole("heading", { name: "Alege pachetul" }),
    ).toHaveCount(0);
  });
}
test("one dashboard form publishes directly on mobile and can retry a failed request", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const setup = await fixture(page, "/print-test-address");
  let first = true;
  await page.route("**/api/billing/checkout", (route) => {
    if (!first) return route.fallback();
    first = false;
    return route.fulfill({
      status: 503,
      json: { error: "Publicarea este temporar indisponibilă." },
    });
  });
  await page.goto(`/panou/proprietati/${id}`);
  const editor = page.getByRole("region", { name: "Editorul proprietății" });
  for (const name of [
    "Detaliile esențiale.",
    "Facilități și dotări",
    "Adaugă fotografiile",
    "Alege prezentarea",
    "Alege pachetul",
  ]) {
    await expect(
      editor.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  await expect(page.locator(".editor-steps")).toHaveCount(0);
  await expect(
    editor.getByRole("radio", { name: "Prezentare cu fotografii" }),
  ).toBeChecked();
  await editor.getByRole("button", { name: /^The Heritage/ }).click();
  const publish = editor.getByRole("button", { name: "Publică prezentarea" });
  await publish.click();
  await expect(page.locator(".editor-error")).toContainText(
    "Publicarea este temporar indisponibilă.",
  );
  await expect(page).toHaveURL(`/panou/proprietati/${id}`);
  expect(setup.state.property.status).toBe("draft");
  await expect(
    editor.getByRole("button", { name: /^The Heritage/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await publish.click();
  await expect(page).toHaveURL(`/previzualizare/${id}`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(setup.posts).toBe(1);
  expect(setup.state.property.status).toBe("published");
});

for (const width of [1440, 390]) {
  test(`editor package selection preserves free photos and confirms video separately at ${width}px`, async ({
    page,
  }) => {
    const setup = await fixture(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/panou/proprietati/${id}`);
    const editor = page.getByRole("region", { name: "Editorul proprietății" });
    const packages = editor.locator("#pachet-publicare");
    await expect(packages.getByRole("heading")).toHaveText("Alege pachetul");
    await expect(
      packages
        .locator("xpath=preceding-sibling::section[1]")
        .getByRole("heading"),
    ).toHaveText("Alege prezentarea");
    await expect(packages).toContainText("Gratuit");
    await expect(packages).toContainText("175 RON");
    await packages.getByRole("button", { name: "Vezi exemplu" }).click();
    await expect(page.getByRole("dialog").locator("video")).toHaveAttribute(
      "src",
      "/videos/publication-video-example.mp4",
    );
    await page.keyboard.press("Escape");
    await packages
      .getByRole("radio", { name: "Videoclip de prezentare" })
      .check();
    expect(setup.posts).toBe(0);
    await editor
      .getByRole("button", { name: "Publică prezentarea", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Generează video" }),
    ).toBeVisible();
    expect(setup.state.property.status).toBe("published");
    expect(setup.posts).toBe(1);
    await expect(
      dialog.getByRole("button", { name: "Continuă la plată · 175 RON" }),
    ).toBeEnabled();
    await dialog
      .getByRole("button", { name: "Continuă la plată · 175 RON" })
      .click();
    await expect(
      dialog.getByRole("heading", { name: "Plată securizată" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Plătește 175 RON" }),
    ).toBeVisible();
    expect(setup.posts).toBe(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(setup.state.property.status).toBe("published");
  });
}

test("returning from card verification resumes publication of the saved property", async ({
  page,
}) => {
  const setup = await fixture(page);
  await page.goto(
    `/panou/proprietati/${id}?checkout=return&payment_intent=pi_test`,
  );
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(
    "Se confirmă plata și se pregătește videoclipul",
  );
  await expect(page).toHaveURL(new RegExp(`/panou/proprietati/${id}$`));
  await page.evaluate(() => {
    (window as unknown as { __paymentCompleted: boolean }).__paymentCompleted =
      true;
  });
  await expect(page).toHaveURL(`/previzualizare/${id}`);
  expect(setup.posts).toBe(0);
});

test("video verification returns to the private preview without a second purchase", async ({
  page,
}) => {
  const setup = await fixture(page);
  setup.state.property.status = "published";
  await page.goto(
    `/previzualizare/${id}?checkout=return&payment_intent=pi_test`,
  );
  await expect(page.getByRole("dialog")).toContainText(
    "Se confirmă plata și se pregătește videoclipul",
  );
  await expect(page).toHaveURL(`/previzualizare/${id}`);
  await page.evaluate(() => {
    (window as unknown as { __paymentCompleted: boolean }).__paymentCompleted =
      true;
  });
  await expect(page.getByRole("dialog")).toContainText(
    "Generarea videoclipului este pregătită.",
  );
  expect(setup.posts).toBe(0);
  expect(setup.state.property.status).toBe("published");
});

test("returning from failed card verification keeps the property as a draft", async ({
  page,
}) => {
  const setup = await fixture(page);
  await page.goto(
    `/panou/proprietati/${id}?checkout=return&redirect_status=failed`,
  );
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Ciorna este salvată",
  );
  expect(setup.state.property.status).toBe("draft");
  expect(setup.posts).toBe(0);
});

test("completed provider video replaces the pending panel in every property design", async ({
  page,
}) => {
  const { state } = await fixture(page);
  state.property.status = "published";
  const src =
    "https://browser-test.supabase.co/storage/v1/object/public/property-videos/finished.mp4";
  await page.route("**/api/billing/checkout**", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        mode: "live",
        paid: true,
        published: true,
        videoStatus: "completed",
        film: { src },
      },
    }),
  );
  for (const template of ["editorial", "minimal", "panorama"] as const) {
    state.property.template = template;
    await page.goto(`/previzualizare/${id}`);
    await expect(page.locator("#film video source")).toHaveAttribute(
      "src",
      src,
    );
    await expect(page.locator(".property-video-prompt")).toHaveCount(0);
  }
});

test("an uncertain generation explains the delay without offering another paid submission", async ({
  page,
}) => {
  const { state } = await fixture(page);
  state.property.status = "published";
  await page.route("**/api/billing/checkout**", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        mode: "live",
        paid: true,
        published: true,
        videoStatus: "processing",
        videoNeedsReview: true,
      },
    }),
  );
  await page.goto(`/previzualizare/${id}`);
  await expect(page.locator(".property-video-prompt")).toContainText(
    "necesită o verificare",
  );
  await expect(page.locator(".property-video-prompt")).toContainText(
    "Contactează asistența",
  );
  await expect(page.locator(".property-video-prompt button")).toHaveCount(0);
});

for (const template of ["editorial", "minimal", "panorama"] as const) {
  test(`${template}: scene progress updates to the completed film without a reload or generation request`, async ({
    page,
  }) => {
    await page.clock.install();
    const { state } = await fixture(page);
    state.property.status = "published";
    state.property.template = template;
    let completed = false;
    let scenesReady = 3;
    let generationRequests = 0;
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        /\/api\/(video|billing)/.test(request.url())
      )
        generationRequests++;
    });
    const src =
      "https://browser-test.supabase.co/storage/v1/object/public/property-videos/finished.mp4";
    await page.route("**/api/billing/checkout**", (route) =>
      route.fulfill({
        json: {
          published: true,
          paid: true,
          videoStatus: completed ? "completed" : "processing",
          videoProgress: { completed: scenesReady, total: 11 },
          film: completed ? { src } : null,
        },
      }),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/previzualizare/${id}`);
    await expect(page.locator(".property-video-status-strip")).toHaveText(
      "Video: în pregătire · 3 din 11 scene pregătite",
    );
    const panel = page.locator(".property-video-prompt");
    await expect(panel).toContainText(
      "Filmul va apărea automat aici când este gata.",
    );
    await expect(panel.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "3",
    );
    await expect(panel.locator(".property-video-spinner")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(
      "Estimated video generation",
    );
    await expect(page.locator("body")).not.toContainText("API credits");
    if (template === "panorama") {
      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({ path: "/tmp/mbp-video-progress-mobile.png" });
    }
    scenesReady = 11;
    await page.clock.fastForward(15001);
    await expect(page.locator(".property-video-status-strip")).toHaveText(
      "Video: în pregătire · 11 din 11 scene pregătite",
    );
    await expect(panel).toContainText(
      "Toate scenele sunt pregătite. Finalizăm filmul.",
    );
    await expect(page.locator("#film video")).toHaveCount(0);
    completed = true;
    await page.clock.fastForward(15001);
    await expect(page.locator(".property-video-status-strip")).toHaveText(
      "Video: finalizat · 11 din 11 scene pregătite",
    );
    await expect(page.locator("#film video source")).toHaveAttribute(
      "src",
      src,
    );
    await expect(panel).toHaveCount(0);
    expect(generationRequests).toBe(0);
  });
}

test("a stopped video shows its saved progress without a loading animation or provider diagnostics", async ({
  page,
}) => {
  const { state } = await fixture(page);
  state.property.status = "published";
  await page.route("**/api/billing/checkout**", (route) =>
    route.fulfill({
      json: {
        published: true,
        videoStatus: "failed",
        videoProgress: { completed: 3, total: 11 },
        canRetryVideo: false,
        videoError:
          "Internal provider diagnostics should stay out of the agent view",
      },
    }),
  );
  await page.goto(`/previzualizare/${id}`);
  await expect(page.locator(".property-video-status-strip")).toHaveText(
    "Video: eșuat · 3 din 11 scene pregătite",
  );
  await expect(page.locator(".property-video-prompt")).toContainText(
    "Contactează asistența",
  );
  await expect(
    page.locator(".property-video-spinner, .property-video-emblem.is-working"),
  ).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(
    "Internal provider diagnostics",
  );
});

test("a declined card keeps the form and retries without reserving another checkout", async ({
  page,
}) => {
  const setup = await fixture(page);
  await page.goto(`/previzualizare/${id}`);
  await page
    .locator(".inline-edit-toolbar")
    .getByRole("button", { name: "Publică proprietatea" })
    .click();
  await chooseVideo(page);
  await expect(
    page.getByRole("button", { name: "Plătește 175 RON" }),
  ).toBeEnabled();
  await page.evaluate(() => {
    (window as any).__declinePayment = true;
  });
  await page.getByRole("button", { name: "Plătește 175 RON" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Cardul a fost refuzat.",
  );
  expect(setup.state.property.status).toBe("published");
  expect(setup.posts).toBe(2);
  expect(
    await page.evaluate(() => (window as any).__confirmArguments),
  ).toMatchObject({
    savePaymentMethod: false,
    redirect: "if_required",
    billingAddress: {
      name: "Saved Agent",
      address: { country: "RO", postal_code: "105400" },
    },
  });
  await page.getByRole("button", { name: "Plătește 175 RON" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Generarea videoclipului este pregătită.",
    { timeout: 10000 },
  );
  expect(setup.posts).toBe(2);
});

test("repeated submission confirms once and waits for server publication", async ({
  page,
}) => {
  const setup = await fixture(page);
  await page.goto(`/previzualizare/${id}`);
  await page
    .locator(".inline-edit-toolbar")
    .getByRole("button", { name: "Publică proprietatea" })
    .click();
  await chooseVideo(page);
  await expect(
    page.getByRole("button", { name: "Plătește 175 RON" }),
  ).toBeEnabled();
  await page.evaluate(() => {
    (window as any).__holdConfirmation = true;
    const form = document.querySelector<HTMLFormElement>(
      ".publish-payment-form",
    )!;
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(
    page.getByRole("button", { name: "Se procesează plata…" }),
  ).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__confirmCalls)).toBe(1);
  expect(setup.state.property.status).toBe("published");
  await page.evaluate(() => (window as any).__resolveConfirmation());
  await expect(page.getByRole("dialog")).toContainText(
    "Generarea videoclipului este pregătită.",
    { timeout: 10000 },
  );
  expect(setup.posts).toBe(2);
});
