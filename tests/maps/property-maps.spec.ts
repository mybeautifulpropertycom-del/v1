import { test, expect } from "@playwright/test";
import { mockGoogleMaps, blockGoogle } from "../fixtures/google-maps-browser";
import { workspace, id } from "../connected/workspace-fixture";

test("Romanian address selection persists; editing it clears the pin, without blocking manual saving", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  const state = await workspace(page);
  await page.route("**/api/property-story", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Use your own description for this test." },
    }),
  );
  await page.goto(`/panou/proprietati/${id}`);
  expect(await page.evaluate(() => window.__mapsTest.imports.length)).toBe(0);
  const address = page.getByRole("combobox", { name: "Adresă", exact: true });
  await expect(
    page.getByText(
      "Poți indica adresa exactă sau doar strada ori zona, de exemplu „Strada Toamnei, Corbeanca” sau „Berceni, Ilfov”. Alege sugestia potrivită pentru hartă. Numărul casei este opțional.",
    ),
  ).toBeVisible();
  await address.fill("123 Test");
  await expect(
    page.getByRole("listbox", { name: "Adrese sugerate din România" }),
  ).toBeVisible();
  await address.press("ArrowDown");
  await address.press("Enter");
  await expect(address).toHaveValue("Strada Test 123, București, România");
  await expect(
    page.getByText(
      "Locația a fost selectată. Fără numărul casei, harta indică aproximativ strada sau zona.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.locator(".property-neighbourhood")).toHaveCount(0);
  const requests = await page.evaluate(() => window.__mapsTest);
  expect(requests.autocomplete).toHaveLength(1);
  expect(requests.autocomplete[0].includedRegionCodes).toEqual(["ro"]);
  expect(requests.photos).toBe(0);
  expect(requests.maps).toBe(0);
  await page
    .getByRole("button", { name: "Salvează modificările", exact: true })
    .click();
  await expect
    .poll(() => state.property.google_place_id)
    .toBe("ChIJ-test-home");
  expect(state.property.city).toBe("București");
  expect(state.property.county).toBe("București");
  await page.reload();
  await expect(address).toHaveValue("Strada Test 123, București, România");
  await address.fill("Strada Exemplu 456, Cluj-Napoca");
  await expect(page.locator(".property-neighbourhood")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Salvează modificările", exact: true })
    .click();
  await expect.poll(() => state.property.google_place_id).toBe(null);
  expect(state.property.location).toBe("Strada Exemplu 456, Cluj-Napoca");
  expect(state.property.city).toBeNull();
  expect(state.property.county).toBeNull();
});

test("non-Romanian or incomplete selections and stale asynchronous selections never create a pin", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await workspace(page);
  await page.goto(`/panou/proprietati/${id}`);
  const address = page.getByRole("combobox", { name: "Adresă", exact: true });
  for (const query of ["Canada address", "City only"]) {
    await address.fill(query);
    await page
      .getByRole("listbox", { name: "Adrese sugerate din România" })
      .getByRole("option")
      .click();
    await expect(
      page.locator(".property-address-field [role=status]"),
    ).toBeEmpty();
    await expect(
      page.getByText(
        "Choose a full US street address or building, rather than a city or region.",
      ),
    ).toHaveCount(0);
    await expect(address).toHaveValue(query);
    await expect(page.locator(".property-neighbourhood")).toHaveCount(0);
  }
  await page.evaluate(() => {
    window.__mapsTest.delay = 500;
  });
  await address.fill("123 Slow");
  await page
    .getByRole("listbox", { name: "Adrese sugerate din România" })
    .getByRole("option")
    .click();
  await address.fill("Different address");
  await page
    .getByRole("heading", { name: /O nouă poveste|Fiecare detaliu/ })
    .click();
  await expect(address).toHaveValue("Different address");
  await expect(page.locator(".property-neighbourhood")).toHaveCount(0);
});

for (const template of ["editorial", "minimal", "panorama"]) {
  test(`${template}: map loads near the viewport with Schools selected and a responsive nearby list`, async ({
    page,
  }, testInfo) => {
    await mockGoogleMaps(page);
    await page.goto(`/map-test-${template}`);
    const section = page.getByRole("region", {
      name: "Cunoaște zonele din apropiere",
    });
    await expect(section).toBeVisible();
    expect(await page.evaluate(() => window.__mapsTest.imports.length)).toBe(0);
    await expect(
      section.getByRole("button", { name: "Show map", exact: true }),
    ).toHaveCount(0);
    await section.scrollIntoViewIfNeeded();
    const pin = section.getByRole("button", { name: "Marcajul proprietății" });
    const pinCaption = section.getByText("Următoarea ta locuință", {
      exact: true,
    });
    await expect(pin).toBeVisible();
    await expect(pinCaption).toBeHidden();
    await pin.click();
    await expect(pinCaption).toBeVisible();
    await expect(pin).toHaveAttribute("aria-expanded", "true");
    await pin.click();
    await expect(pinCaption).toBeHidden();
    await expect(pin).toHaveAttribute("aria-expanded", "false");
    await expect(
      section.getByRole("button", { name: "Școli", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(section.locator(".neighbourhood-card")).toHaveCount(2);
    const requests = await page.evaluate(() => window.__mapsTest);
    expect(requests.searches).toHaveLength(1);
    expect(requests.searches[0].maxResultCount).toBe(6);
    expect(requests.searches[0].rankPreference).toBe("DISTANCE");
    expect(requests.searches[0].fields).not.toContain("*");
    expect(requests.searches[0].fields).not.toContain("photos");
    expect(requests.photos).toBe(0);
    expect(
      requests.details.filter((request) => request.fields.includes("photos")),
    ).toHaveLength(0);
    await expect(
      section.getByRole("link", { name: "Open in Google Maps" }),
    ).toHaveCount(0);
    await expect(
      section.getByRole("link", { name: "View place", exact: true }),
    ).toHaveCount(0);
    expect(requests.maps).toBe(1);
    expect(requests.details).toHaveLength(1);
    expect(requests.searches[0].includedTypes).toEqual([
      "primary_school",
      "secondary_school",
    ]);
    expect(requests.searches[0].fields).not.toContain("fotografii");
    await expect(section.locator(".neighbourhood-cards img")).toHaveCount(0);
    await expect(
      section.locator(
        ".neighbourhood-cards svg, .neighbourhood-categories svg",
      ),
    ).toHaveCount(0);
    const address = section.locator(
      ".neighbourhood-heading h2 + .neighbourhood-address",
    );
    await expect(address).toHaveText("Strada Test 123, București, România");
    await expect(address).toHaveCSS("font-size", "12px");
    await expect(address).toHaveCSS("position", "static");
    expect(
      await pin.evaluate(
        (element) => getComputedStyle(element, "::before").width,
      ),
    ).toBe("36px");
    await expect(section.locator(".neighbourhood-map-wrap")).toHaveCSS(
      "border-radius",
      "20px",
    );
    await expect(section.locator(".neighbourhood-cards")).toHaveCSS(
      "box-shadow",
      /rgba\(85, 66, 31/,
    );
    for (const tab of await section
      .locator(".neighbourhood-categories button")
      .all()) {
      await expect(tab).toHaveCSS("box-shadow", /rgba\(85, 66, 31/);
    }
    const tabs = await section
      .locator(".neighbourhood-categories")
      .boundingBox();
    const list = await section.locator(".neighbourhood-cards").boundingBox();
    expect(tabs!.y + tabs!.height).toBeLessThan(list!.y);
    await expect(
      section.getByRole("link", { name: "Local data provider" }),
    ).toHaveCount(2);
    const mapBox = await section
      .locator(".neighbourhood-map-wrap")
      .boundingBox();
    const panelBox = await section
      .locator(".neighbourhood-panel")
      .boundingBox();
    expect(tabs!.y + tabs!.height).toBeLessThan(mapBox!.y);
    expect(mapBox!.y + mapBox!.height).toBeLessThan(panelBox!.y);
    expect(mapBox!.x).toBeCloseTo(panelBox!.x);
    await section
      .getByRole("button", { name: "Restaurante", exact: true })
      .click();
    await expect(
      section.getByRole("button", { name: "Nearby Restaurant", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => window.__mapsTest.searches[1].includedTypes),
    ).toEqual(["restaurant"]);
    await section.locator(".neighbourhood-card-copy > button").first().click();
    await expect(
      section.locator(".neighbourhood-card.is-selected"),
    ).toHaveCount(1);
    await section.getByRole("button", { name: "Parcuri", exact: true }).click();
    await expect(
      section.getByText(
        "Nu au fost găsite locuri din categoria parcuri în apropiere. Încearcă altă categorie.",
      ),
    ).toBeVisible();
    await section.getByRole("button", { name: "Școli", exact: true }).click();
    await expect(section.locator(".neighbourhood-card")).toHaveCount(2);
    expect(await page.evaluate(() => window.__mapsTest.searches.length)).toBe(
      3,
    );
    // Leaving and returning to the section must not reload the map or Schools.
    await page.evaluate(() => window.scrollTo(0, 0));
    await section.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.__mapsTest.maps)).toBe(1);
    expect(await page.evaluate(() => window.__mapsTest.searches.length)).toBe(
      3,
    );
    await section.screenshot({
      path: testInfo.outputPath("neighbourhood-desktop.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(pinCaption).toBeHidden();
    await pin.click();
    await expect(pinCaption).toBeVisible();
    await expect(address).toHaveCSS("font-size", "11px");
    await expect(section.locator(".neighbourhood-map")).toHaveCSS(
      "height",
      "360px",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const mobileMap = await section.locator(".neighbourhood-map").boundingBox();
    const mobilePanel = await section
      .locator(".neighbourhood-panel")
      .boundingBox();
    expect(mobileMap!.y + mobileMap!.height).toBeLessThan(mobilePanel!.y);
    await section.screenshot({
      path: testInfo.outputPath("neighbourhood-mobile.png"),
      animations: "disabled",
    });
    await expect(
      section.locator(".neighbourhood-categories button").nth(-2),
    ).toHaveText("Medical");
    await expect(
      section.locator(".neighbourhood-categories button").last(),
    ).toHaveText("Transport");
    const medical = section.getByRole("button", {
      name: "Medical",
      exact: true,
    });
    await medical.click();
    await expect(medical).toHaveAttribute("aria-pressed", "true");
    await expect(
      section.locator(".neighbourhood-card-copy > button"),
    ).toHaveText([
      /Spitalul Municipal Test/,
      /Spitalul Județean Test/,
      /Cabinet Stomatologic Test/,
      /Cabinet Medical Test/,
    ]);
    const medicalRequests = await page.evaluate(() =>
      window.__mapsTest.searches.slice(3),
    );
    expect(medicalRequests.map((request) => request.includedTypes)).toEqual([
      ["hospital"],
      ["dentist", "dental_clinic"],
      ["doctor", "medical_lab", "pharmacy", "physiotherapist"],
    ]);
    expect(medicalRequests.map((request) => request.rankPreference)).toEqual([
      "DISTANCE",
      "DISTANCE",
      "DISTANCE",
    ]);
  });
}

test("Street View uses the property pin and opens and closes inside the map in every theme", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  for (const [template, width] of [
    ["editorial", 1440],
    ["minimal", 390],
    ["panorama", 1440],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const url = `/map-test-${template}`;
    await page.goto(url);
    const map = page.locator(".neighbourhood-map");
    await map.scrollIntoViewIfNeeded();
    const open = page
      .locator(".neighbourhood-map-wrap")
      .getByRole("button", { name: "Street View la adresa proprietății" });
    await expect(open).toBeVisible();
    expect(await page.evaluate(() => window.__mapsTest.imports)).not.toContain(
      "streetView",
    );
    await page
      .getByRole("button", { name: "Nearby Elementary School", exact: true })
      .click();
    await open.click();
    await expect(map).toHaveAttribute(
      "data-street-view",
      "test-street-panorama",
    );
    await expect(page).toHaveURL(url);
    expect(page.context().pages()).toHaveLength(1);
    const request = await page.evaluate(() => ({
      lookups: window.__mapsTest.streetViewRequests,
      pov: window.__mapsTest.streetViewPov,
    }));
    expect(request.lookups).toEqual([
      {
        location: { lat: 44.4268, lng: 26.1025 },
        radius: 40,
        preference: "nearest",
        sources: ["google", "outdoor"],
      },
    ]);
    expect(request.pov?.heading).toBeCloseTo(90, 1);
    await page.getByRole("button", { name: "Înapoi la hartă" }).click();
    await expect(map).not.toHaveAttribute("data-street-view");
    await expect(open).toBeFocused();
    await expect(
      page.getByRole("button", {
        name: "Nearby Elementary School",
        exact: true,
      }),
    ).toBeVisible();
  }
});

test("Street View keeps the map available if the street, coverage, or Google authorization fails", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/map-test-editorial");
  const map = page.locator(".neighbourhood-map");
  await map.scrollIntoViewIfNeeded();
  const open = page.getByRole("button", {
    name: "Street View la adresa proprietății",
  });
  for (const result of ["wrong-street", "too-far", "no-coverage"] as const) {
    await page.evaluate((result) => {
      window.__mapsTest.streetViewResult = result;
    }, result);
    await open.click();
    await expect(
      page.getByText(/Nu sunt disponibile imagini Street View/),
    ).toBeVisible();
    await expect(map).not.toHaveAttribute("data-street-view");
  }
  await page.evaluate(() => {
    window.__mapsTest.streetViewResult = "same-street";
    window.__mapsTest.streetViewRenderError = true;
  });
  await open.click();
  await expect(
    page.getByText(/Google a găsit panorama, dar nu a putut afișa imaginile/),
  ).toBeVisible();
  await expect(map).not.toHaveAttribute("data-street-view");
  await page.evaluate(() => {
    window.__mapsTest.streetViewResult = "denied";
  });
  await open.click();
  await expect(
    page.getByText(/Google nu a putut autoriza Street View/),
  ).toBeVisible();
  await expect(map).not.toHaveAttribute("data-street-view");
  await expect(open).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Marcajul proprietății" }),
  ).toBeVisible();
});

test("Street View releases the control after a slow lookup and ignores the earlier result", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/map-test-editorial");
  const map = page.locator(".neighbourhood-map");
  await map.scrollIntoViewIfNeeded();
  const open = page.getByRole("button", {
    name: "Street View la adresa proprietății",
  });
  await expect(open).toBeEnabled();
  await page.clock.install();
  await page.evaluate(() => {
    window.__mapsTest.streetViewLookupDelay = 30_000;
  });
  await open.click();
  await expect
    .poll(() =>
      page.evaluate(() => window.__mapsTest.streetViewRequests.length),
    )
    .toBe(1);
  await page.clock.fastForward(10_001);
  await expect(
    page.getByText(/Google nu a răspuns la căutarea Street View/),
  ).toBeVisible();
  await expect(open).toBeEnabled();
  await page.clock.fastForward(25_000);
  await expect(map).not.toHaveAttribute("data-street-view");
  await page.evaluate(() => {
    window.__mapsTest.streetViewLookupDelay = 0;
  });
  await open.click();
  await expect(map).toHaveAttribute("data-street-view", "test-street-panorama");
});

test("the neighbourhood uses matching and distinct icons for each nearby category", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/map-test-editorial");
  await page.evaluate(() => {
    window.__mapsTest.hasParks = true;
  });
  const section = page.locator(".property-neighbourhood");
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator(".neighbourhood-card")).toHaveCount(2);
  const masks = new Set<string>();
  for (const [label, category] of [
    ["Școli", "schools"],
    ["Grădinițe", "childcare"],
    ["Restaurante", "restaurants"],
    ["Parcuri", "parks"],
    ["Cumpărături", "shopping"],
    ["Cultură", "culture"],
    ["Medical", "medical"],
  ]) {
    await section.getByRole("button", { name: label, exact: true }).click();
    const marker = section
      .locator(`.neighbourhood-place-pin[data-place-icon="${category}"]`)
      .first();
    const badge = section
      .locator(`.neighbourhood-place-badge[data-place-icon="${category}"]`)
      .first();
    await expect(marker).toBeVisible();
    await expect(badge).toBeVisible();
    const mask = await marker.evaluate(
      (node) => getComputedStyle(node, "::before").maskImage,
    );
    expect(mask).toContain("data:image/svg+xml");
    expect(
      await badge.evaluate(
        (node) => getComputedStyle(node, "::before").maskImage,
      ),
    ).toBe(mask);
    masks.add(mask);
  }
  expect(masks.size).toBe(7);
});

for (const hospitalCount of [0, 6]) {
  test(`Medical uses other places only when needed with ${hospitalCount} nearby hospitals`, async ({
    page,
  }) => {
    await mockGoogleMaps(page);
    await page.goto("/map-test-editorial");
    await page.evaluate((count) => {
      window.__mapsTest.hospitalCount = count;
    }, hospitalCount);
    const section = page.getByRole("region", {
      name: "Cunoaște zonele din apropiere",
    });
    await section.scrollIntoViewIfNeeded();
    await section.getByRole("button", { name: "Medical", exact: true }).click();
    const cards = section.locator(".neighbourhood-card-copy > button");
    if (hospitalCount) {
      await expect(cards).toHaveText(
        Array.from({ length: hospitalCount }, () => /Spitalul/),
      );
    } else {
      await expect(cards).toHaveText([
        /Cabinet Stomatologic Test/,
        /Cabinet Medical Test/,
      ]);
    }
    expect(await page.evaluate(() => window.__mapsTest.searches.length)).toBe(
      hospitalCount ? 2 : 4,
    );
    expect(
      await page.evaluate(() => window.__mapsTest.textSearches.length),
    ).toBe(hospitalCount ? 0 : 1);
  });
}

test("Medical prioritizes a hospital missing from the type-filtered Google search", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/map-test-editorial");
  await page.evaluate(() => {
    window.__mapsTest.hospitalCount = 0;
    window.__mapsTest.hospitalsByName = true;
  });
  const section = page.getByRole("region", {
    name: "Cunoaște zonele din apropiere",
  });
  await section.scrollIntoViewIfNeeded();
  await section.getByRole("button", { name: "Medical", exact: true }).click();
  await expect(section.locator(".neighbourhood-card-copy > button")).toHaveText(
    [
      /Spitalul Clinic Test/,
      /Cabinet Stomatologic Test/,
      /Cabinet Medical Test/,
    ],
  );
  const firstMarker = section.locator(".neighbourhood-place-pin").first();
  await expect(firstMarker).toHaveAttribute("title", "Spitalul Clinic Test");
  await expect(firstMarker).toHaveAttribute("data-place-icon", "medical");
  const [lookup] = await page.evaluate(() => window.__mapsTest.textSearches);
  expect(lookup).toMatchObject({
    textQuery: "spital",
    locationBias: { center: { lat: 44.4268, lng: 26.1025 }, radius: 5000 },
  });
});

test("Minimal has no separator when the map immediately follows Details", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/photos-test-minimal");
  const map = page.locator("#details + .property-neighbourhood");
  await expect(map).toHaveCSS("border-top-width", "0px");
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(map).toHaveCSS("border-top-width", "0px");
});

test("A published dark theme asks Google Maps for its native dark scheme", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/dark-test-panorama");
  await page.locator("#neighbourhood").scrollIntoViewIfNeeded();
  await expect
    .poll(() => page.evaluate(() => window.__mapsTest.colorSchemes))
    .toEqual(["DARK"]);
  await expect(page.locator("#neighbourhood .neighbourhood-card")).toHaveCount(
    2,
  );
});

test("Panorama keeps the map in the main content column, including when there is no film", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/photos-test-panorama");
  await expect(page.locator("#film")).toHaveCount(0);
  const map = page.locator("#details + .property-neighbourhood");
  await expect(map).toBeVisible();

  for (const width of [1600, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const mapBox = (await map.boundingBox())!;
    const detailsBox = (await page.locator("#details").boundingBox())!;
    const contactBox = (await page.locator("#contact").boundingBox())!;
    expect(mapBox.y).toBeGreaterThan(detailsBox.y + detailsBox.height);
    if (width >= 1001) {
      expect(mapBox.x).toBeCloseTo(detailsBox.x);
      expect(contactBox.x).toBeGreaterThan(mapBox.x + mapBox.width);
    }
  }

  await page.goto("/modele/panorama");
  await expect(
    page.locator(".estate-main-content > #film + .property-neighbourhood"),
  ).toBeVisible();
});

for (const [template, headerSelector, desktopWidth] of [
  ["editorial", ".estate-nav", 900],
  ["minimal", ".heritage-nav", 768],
  ["panorama", ".atelier-nav", 901],
] as const) {
  test(`${template}: the header provides section navigation and fits on desktop and phone`, async ({
    page,
  }) => {
    await mockGoogleMaps(page);
    const sentenceCase = template !== "minimal";
    const sections = [
      ["Detalii", "#details"],
      [sentenceCase ? "Galerie foto" : "Galerie Foto", "#gallery"],
      [sentenceCase ? "Cunoaște zona" : "Cunoaște Zonă", "#neighbourhood"],
      [
        sentenceCase ? "Calculator de credit" : "Calculator de Credit",
        "#mortgage",
      ],
      ["Contact", "#contact"],
    ] as const;

    await page.setViewportSize({ width: desktopWidth, height: 900 });
    await page.goto(`/modele/${template}`);
    const header = page.locator(headerSelector);
    const schedule = header.getByRole("button", {
      name: "Programează o vizionare",
    });
    for (const [label, anchor] of sections) {
      await expect(
        header.getByRole("link", { name: label, exact: true }),
      ).toHaveAttribute("href", anchor);
      await expect(page.locator(anchor)).toBeVisible();
    }
    if (template === "editorial") {
      await expect(header.locator("nav a").allTextContents()).resolves.toEqual([
        "Detalii",
        "Cunoaște zona",
        "Calculator de credit",
        "Galerie foto",
        "Contact",
      ]);
    }
    await expect(schedule).toBeVisible();
    expect(
      await header.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);

    await page.setViewportSize({ width: 320, height: 760 });
    await expect(schedule).toBeVisible();
    expect(
      await header.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await expect(header.getByRole("navigation")).toBeHidden();
    const call = header.getByRole("link", { name: "Apelează agentul" });
    await expect(call).toBeVisible();
    await expect(call).toHaveAttribute("href", "tel:0759773692");
    await schedule.click();
    await expect(
      page.getByRole("dialog", { name: /Să ne întâlnim/ }),
    ).toBeVisible();
  });
}

test("Minimal places the gallery between financing or the map and contact", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/sale-price-test-minimal-apartment");
  await expect(
    page.locator("#neighbourhood + #mortgage + #gallery + #contact"),
  ).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const headings = await page
      .locator(
        ".neighbourhood-heading h2, .mortgage-intro h2, #heritage-gallery-title",
      )
      .evaluateAll((elements) =>
        elements.map((heading) => {
          const {
            fontFamily,
            fontSize,
            fontWeight,
            lineHeight,
            letterSpacing,
            color,
          } = getComputedStyle(heading);
          return {
            fontFamily,
            fontSize,
            fontWeight,
            lineHeight,
            letterSpacing,
            color,
          };
        }),
      );
    expect(headings).toHaveLength(3);
    expect(headings[0]).toEqual(headings[2]);
    expect(headings[1]).toEqual(headings[2]);
    const headingColor = await page
      .locator("#heritage-details-title")
      .evaluate((heading) => getComputedStyle(heading).color);
    expect(headings[2].color).toBe(headingColor);
  }
  await page.goto("/rent-price-test-minimal-apartment");
  await expect(
    page.locator("#neighbourhood + #gallery + #contact"),
  ).toBeVisible();
  await expect(page.locator("#mortgage")).toHaveCount(0);
});

test("the property header hides links whose sections are absent", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/rent-price-test-editorial-house");
  const header = page.locator(".estate-nav");
  await expect(header.getByRole("link", { name: "Cunoaște zona" })).toHaveCount(
    0,
  );
  await expect(
    header.getByRole("link", { name: "Calculator de credit" }),
  ).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Contact" })).toBeVisible();
});

test("Editorial places the map after the optional film and keeps contact to its right", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/modele/editorial");
  await expect(page.locator("#details + #film + #neighbourhood")).toBeVisible();
  await expect(page.locator("#film video")).toBeVisible();
  for (const offer of ["sale", "rent"]) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/${offer}-price-test-editorial-apartment`);
    const map = page.locator("#details + #neighbourhood");
    const contact = page.locator(".estate-content > #contact");
    await expect(page.locator("#film")).toHaveCount(0);
    await expect(map).toBeVisible();
    await map.evaluate((section) =>
      section.scrollIntoView({ behavior: "instant" }),
    );
    const bounds = (await map.boundingBox())!;
    const card = (await contact.boundingBox())!;
    expect(bounds.x + bounds.width).toBeLessThan(card.x);
    expect(card.y).toBeCloseTo(20);
    const afterMap =
      offer === "sale" ? "#neighbourhood + #mortgage" : "#neighbourhood";
    await expect(page.locator(`${afterMap} + #gallery`)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 900 });
    const categories = map.locator(
      ".neighbourhood-panel .neighbourhood-categories",
    );
    await expect(categories).toBeVisible();
    const category = await categories.boundingBox();
    const mobileMap = await map.locator(".neighbourhood-map").boundingBox();
    const panel = await map.locator(".neighbourhood-panel").boundingBox();
    expect(mobileMap!.y + mobileMap!.height).toBeLessThan(panel!.y);
    expect(panel!.y).toBeLessThan(category!.y);
    await expect(map).toHaveCSS("padding-top", "32px");

    await expect(
      await page
        .locator(".estate-nav nav a")
        .evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
    ).toEqual([
      "#details",
      "#neighbourhood",
      ...(offer === "sale" ? ["#mortgage"] : []),
      "#gallery",
      "#contact",
    ]);
  }
});

test("quota errors keep the property page usable and let the visitor retry", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/map-test-editorial");
  const section = page.getByRole("region", {
    name: "Cunoaște zonele din apropiere",
  });
  await page.evaluate(() => {
    window.__mapsTest.failSearch = true;
  });
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole("status")).toContainText(
    "Locurile din apropiere nu au putut fi încărcate",
  );
  await expect(
    section.getByRole("link", { name: "Open in Google Maps" }),
  ).toHaveCount(0);
  await page.evaluate(() => {
    window.__mapsTest.failSearch = false;
  });
  await section
    .getByRole("button", { name: "Reîncarcă locurile", exact: true })
    .click();
  await expect(section.locator(".neighbourhood-card")).toHaveCount(2);
});

test("a blocked Google script offers an in-page retry without external navigation", async ({
  page,
}) => {
  await blockGoogle(page);
  await page.goto("/map-test-minimal");
  const section = page.getByRole("region", {
    name: "Cunoaște zonele din apropiere",
  });
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole("status")).toContainText(
    "Harta nu este disponibilă",
  );
  await expect(
    section.getByRole("link", { name: "Open in Google Maps" }),
  ).toHaveCount(0);
  await expect(
    section.getByRole("button", { name: "Reîncarcă harta", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("heading", { name: /Comunică eficient cu vânzătorul/ }),
  ).toBeVisible();
});

test("old listings without a selected place keep their existing layout", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/map-test-unmapped");
  await expect(page.locator(".property-neighbourhood")).toHaveCount(0);
  expect(await page.evaluate(() => window.__mapsTest.imports.length)).toBe(0);
});

test("a manually entered full address shows the neighbourhood only at the verified location", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await page.goto("/map-test-incomplete");
  await expect(page.locator(".property-neighbourhood")).toHaveCount(0);
  expect(await page.evaluate(() => window.__mapsTest.textSearches)).toEqual([]);

  await page.goto("/map-test-manual");
  await page.evaluate(() => {
    window.__mapsTest.templateAddressResult = "wrong-address";
  });
  const section = page.locator(".property-neighbourhood");
  await expect(section).toContainText("Strada Traian 15, București");
  await section.scrollIntoViewIfNeeded();
  const retry = section.getByRole("button", { name: "Reîncarcă harta" });
  await expect(retry).toBeVisible();
  expect(await page.evaluate(() => window.__mapsTest.maps)).toBe(0);
  await page.evaluate(() => {
    window.__mapsTest.templateAddressResult = "match";
  });
  await retry.click();
  await expect(
    section.getByRole("button", { name: "Marcajul proprietății" }),
  ).toBeVisible();
  await expect(section.locator(".neighbourhood-card")).toHaveCount(2);
  const search = await page.evaluate(() => window.__mapsTest.textSearches[0]);
  expect(search.textQuery).toBe("Strada Traian 15, București, România");
});

for (const template of ["editorial", "minimal", "panorama"]) {
  test(`${template}: samples resolve the Romanian demonstration address lazily and show nearby places`, async ({
    page,
  }, testInfo) => {
    await mockGoogleMaps(page);
    await page.goto(`/modele/${template}`);
    await expect(page.locator(`.website-${template}`)).toBeVisible();
    const section = page.locator(".property-neighbourhood");
    await expect(section).toContainText("Strada Sipca Numar 9, București");
    expect(await page.evaluate(() => window.__mapsTest.imports.length)).toBe(0);
    await section.scrollIntoViewIfNeeded();
    const pin = section.getByRole("button", {
      name: "Marcajul adresei demonstrative",
    });
    const pinCaption = section.getByText("Următoarea ta locuință", {
      exact: true,
    });
    await expect(pin).toBeVisible();
    await expect(pinCaption).toBeHidden();
    await pin.click();
    await expect(pinCaption).toBeVisible();
    await expect(section.locator(".neighbourhood-card")).toHaveCount(2);
    const initial = await page.evaluate(() => window.__mapsTest);
    expect(initial.textSearches).toHaveLength(1);
    expect(initial.textSearches[0]).toMatchObject({
      textQuery: "Strada Sipca 9, București, România",
      fields: ["id"],
      maxResultCount: 1,
      region: "ro",
    });
    expect(initial.maps).toBe(1);
    expect(initial.searches[0].includedTypes).toEqual([
      "primary_school",
      "secondary_school",
    ]);
    await section
      .getByRole("button", { name: "Cumpărături", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => window.__mapsTest.searches.length))
      .toBe(2);
    expect(
      await page.evaluate(() => window.__mapsTest.searches[1].includedTypes),
    ).toEqual(["supermarket", "grocery_store", "shopping_mall"]);
    await page.evaluate(() => window.scrollTo(0, 0));
    await section.scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(() => window.__mapsTest.textSearches.length),
    ).toBe(1);
    const map = await section.locator(".neighbourhood-map").boundingBox();
    const panel = await section.locator(".neighbourhood-panel").boundingBox();
    expect(map!.y + map!.height).toBeLessThan(panel!.y);
    await section.screenshot({
      path: testInfo.outputPath("sample-map-desktop.png"),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await section.screenshot({
      path: testInfo.outputPath("sample-map-mobile.png"),
    });
  });
}

for (const result of ["wrong-address", "empty"] as const) {
  test(`a ${result} sample address result never creates a false marker and can be retried`, async ({
    page,
  }) => {
    await mockGoogleMaps(page);
    await page.goto("/modele/minimal");
    await page.evaluate((value) => {
      window.__mapsTest.templateAddressResult = value;
    }, result);
    const section = page.locator(".property-neighbourhood");
    await section.scrollIntoViewIfNeeded();
    await expect(
      section.getByRole("button", { name: "Reîncarcă harta", exact: true }),
    ).toBeEnabled();
    expect(await page.evaluate(() => window.__mapsTest.maps)).toBe(0);
    expect(await page.evaluate(() => window.__mapsTest.searches.length)).toBe(
      0,
    );
    await page.evaluate(() => {
      window.__mapsTest.templateAddressResult = "match";
    });
    await section
      .getByRole("button", { name: "Reîncarcă harta", exact: true })
      .click();
    await expect(
      section.getByRole("button", { name: "Marcajul adresei demonstrative" }),
    ).toBeVisible();
    expect(await page.evaluate(() => window.__mapsTest.maps)).toBe(1);
  });
}

for (const template of ["editorial", "minimal", "panorama"] as const) {
  test(`${template}: saved website previews show the map with Schools selected`, async ({
    page,
  }) => {
    await mockGoogleMaps(page);
    await workspace(page, { template, google_place_id: "ChIJ-test-home" });
    await page.route("**/api/property-story", (route) =>
      route.fulfill({
        status: 503,
        json: { error: "Use your existing description." },
      }),
    );
    await page.goto(`/previzualizare/${id}`);
    await expect(
      page.locator(
        template === "panorama" ? ".atelier-website" : ".property-website",
      ),
    ).toBeVisible();
    const section = page.getByRole("region", {
      name: "Cunoaște zonele din apropiere",
    });
    await expect(section).toBeVisible();
    expect(await page.evaluate(() => window.__mapsTest.imports.length)).toBe(0);
    await section.scrollIntoViewIfNeeded();
    await expect(
      section.getByRole("button", { name: "Școli", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(section.locator(".neighbourhood-card")).toHaveCount(2);
    expect(await page.evaluate(() => window.__mapsTest.maps)).toBe(1);
  });
}
