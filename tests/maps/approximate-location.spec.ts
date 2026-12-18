import { test, expect } from "@playwright/test";
import { mockGoogleMaps } from "../fixtures/google-maps-browser";
import { workspace, id } from "../connected/workspace-fixture";

for (const example of [
  { query: "Berceni Ilfov", route: "", city: "Berceni", county: "Ilfov" },
  {
    query: "Str Toamnei Corbeanca",
    route: "Strada Toamnei",
    city: "Corbeanca",
    county: "Ilfov",
  },
  {
    query: "Șoseaua Kiseleff",
    route: "Șoseaua Kiseleff",
    city: "București",
    county: "București",
  },
  {
    query: "Piața Victoriei",
    route: "Piața Victoriei",
    city: "București",
    county: "București",
  },
])
  test(`${example.query} creates an approximate pin without Street View`, async ({
    page,
  }) => {
    await mockGoogleMaps(page);
    await workspace(page, {
      location: example.query,
      google_place_id: null,
      city: null,
    });
    await page.goto(`/previzualizare/${id}`);
    await page.evaluate(async (data) => {
      const library = (await window.google.maps.importLibrary(
        "places",
      )) as google.maps.PlacesLibrary;
      library.Place.searchByText = async (request) => {
        window.__mapsTest.textSearches.push(request as any);
        const component = (type: string, value: string) => ({
          types: [type],
          shortText: value,
          longText: value,
        });
        const place = {
          id: "ChIJ-approximate",
          types: [data.route ? "route" : "locality"],
          addressComponents: [
            component("country", "RO"),
            component("locality", data.city),
            component("administrative_area_level_1", data.county),
            ...(data.route ? [component("route", data.route)] : []),
          ],
          location: { toJSON: () => ({ lat: 44.5, lng: 26.1 }) },
        };
        return { places: [place as unknown as google.maps.places.Place] };
      };
    }, example);
    const section = page.locator(".property-neighbourhood");
    await section.scrollIntoViewIfNeeded();
    await expect(
      section.getByRole("button", { name: "Marcajul zonei aproximative" }),
    ).toBeVisible();
    await expect(section).toContainText("Pin-ul nu indică imobilul");
    expect(
      await page.evaluate(() => window.__mapsTest.streetViewRequests),
    ).toHaveLength(0);
    expect(await page.evaluate(() => window.__mapsTest.maps)).toBe(1);
  });

test("ambiguous areas do not choose a municipality silently", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  await workspace(page, {
    location: "Berceni",
    google_place_id: null,
    city: null,
  });
  await page.goto(`/previzualizare/${id}`);
  await page.evaluate(async () => {
    const library = (await window.google.maps.importLibrary(
      "places",
    )) as google.maps.PlacesLibrary;
    library.Place.searchByText = async () => ({
      places: ["Ilfov", "Prahova"].map(
        (county) =>
          ({
            id: "ChIJ-" + county,
            types: ["locality"],
            location: { toJSON: () => ({ lat: 44.5, lng: 26.1 }) },
            addressComponents: [
              { types: ["country"], shortText: "RO" },
              { types: ["locality"], shortText: "Berceni" },
              { types: ["administrative_area_level_1"], shortText: county },
            ],
          }) as unknown as google.maps.places.Place,
      ),
    });
  });
  await page.locator(".property-neighbourhood").scrollIntoViewIfNeeded();
  await expect(
    page.getByText("Adresa este incompletă sau ambiguă.", { exact: false }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.__mapsTest.maps)).toBe(0);
});

test("an explicitly selected Romanian locality is saved without a house number", async ({
  page,
}) => {
  await mockGoogleMaps(page);
  const state = await workspace(page);
  await page.route("**/api/property-story", (route) =>
    route.fulfill({ status: 503, json: { error: "Test without AI." } }),
  );
  await page.goto(`/panou/proprietati/${id}`);
  await page.evaluate(async () => {
    const library = (await window.google.maps.importLibrary(
      "places",
    )) as google.maps.PlacesLibrary;
    library.AutocompleteSuggestion.fetchAutocompleteSuggestions = async () => ({
      suggestions: [
        {
          placePrediction: {
            placeId: "ChIJ-berceni",
            text: { toString: () => "Berceni, Ilfov, România" },
            toPlace: () => ({
              id: "ChIJ-berceni",
              formattedAddress: "Berceni, Ilfov, România",
              types: ["locality"],
              addressComponents: [
                { types: ["country"], shortText: "RO" },
                { types: ["locality"], longText: "Berceni" },
                { types: ["administrative_area_level_1"], longText: "Ilfov" },
              ],
              fetchFields: async () => ({}),
            }),
          },
        },
      ] as unknown as google.maps.places.AutocompleteSuggestion[],
    });
  });
  const address = page.getByRole("combobox", { name: "Adresă", exact: true });
  await address.fill("Berceni Ilfov");
  await page.getByRole("option").filter({ hasText: "Berceni, Ilfov" }).click();
  await expect(address).toHaveValue("Berceni, Ilfov, România");
  await page
    .getByRole("button", { name: "Salvează modificările", exact: true })
    .click();
  await expect.poll(() => state.property.google_place_id).toBe("ChIJ-berceni");
  expect(state.property.city).toBe("Berceni");
  expect(state.property.county).toBe("Ilfov");
});
