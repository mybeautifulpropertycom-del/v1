import type { Page } from "@playwright/test";

type MapsTestState = {
  imports: string[];
  autocomplete: Array<{
    input: string;
    includedRegionCodes: string[];
    token: number;
  }>;
  details: Array<{ id: string; fields: string[] }>;
  textSearches: Array<{
    textQuery: string;
    fields: string[];
    maxResultCount: number;
    region: string;
    locationBias?: {
      center: { lat: number; lng: number };
      radius: number;
    };
  }>;
  templateAddressResult: "match" | "wrong-address" | "empty";
  searches: Array<{
    fields: string[];
    includedTypes: string[];
    maxResultCount: number;
    rankPreference: string;
    locationRestriction: {
      center: { lat: number; lng: number };
      radius: number;
    };
  }>;
  photos: number;
  maps: number;
  colorSchemes: Array<string | null>;
  streetViewRequests: Array<google.maps.StreetViewLocationRequest>;
  streetViewResult:
    "same-street" | "wrong-street" | "too-far" | "no-coverage" | "denied";
  streetViewRenderError: boolean;
  streetViewLookupDelay: number;
  streetViewPov: google.maps.StreetViewPov | null;
  radii: number[];
  delay: number;
  failSearch: boolean;
  emptyTransport: boolean;
  hasParks: boolean;
  hospitalCount: number;
  hospitalsByName: boolean;
};
declare global {
  interface Window {
    __mapsTest: MapsTestState;
  }
}

export async function blockGoogle(page: Page) {
  await page.route(
    /https:\/\/[^/]*(googleapis\.com|gstatic\.com|google\.com|googleusercontent\.com)\//,
    (route) => route.abort(),
  );
}

export async function mockGoogleMaps(page: Page) {
  await blockGoogle(page);
  await page.addInitScript(() => {
    const state: MapsTestState = (window.__mapsTest = {
      imports: [],
      autocomplete: [],
      details: [],
      textSearches: [],
      templateAddressResult: "match",
      searches: [],
      photos: 0,
      maps: 0,
      colorSchemes: [],
      streetViewRequests: [],
      streetViewResult: "same-street",
      streetViewRenderError: false,
      streetViewLookupDelay: 0,
      streetViewPov: null,
      radii: [],
      delay: 0,
      failSearch: false,
      emptyTransport: false,
      hasParks: false,
      hospitalCount: 2,
      hospitalsByName: false,
    });
    let sessionCounter = 0;
    const point = (lat = 44.4268, lng = 26.1025) => ({
      toJSON: () => ({ lat, lng }),
      lat: () => lat,
      lng: () => lng,
    });
    class Place {
      id: string;
      location = point();
      formattedAddress = "Strada Test 123, București, România";
      addressComponents = [
        { types: ["country"], shortText: "RO" },
        { types: ["street_number"], shortText: "123" },
        { types: ["route"], shortText: "Strada Test" },
        { types: ["locality"], shortText: "București" },
        { types: ["administrative_area_level_1"], shortText: "București" },
      ];
      types = ["street_address"];
      constructor({ id }: { id: string }) {
        this.id = id;
        if (id.startsWith("ChIJ-search-")) {
          const position = Number(id.split("-").at(-1));
          this.location = point(
            44.38 + position * 0.01,
            26.05 + position * 0.017,
          );
        }
      }
      async fetchFields({ fields }: { fields: string[] }) {
        state.details.push({ id: this.id, fields });
        if (state.delay)
          await new Promise((resolve) => setTimeout(resolve, state.delay));
        if (this.id === "ChIJ-canada")
          this.addressComponents[0].shortText = "CA";
        if (this.id === "ChIJ-city") {
          this.addressComponents = [{ types: ["country"], shortText: "RO" }];
          this.types = ["locality"];
        }
        if (this.id === "ChIJ-template-home") {
          this.addressComponents = [
            { types: ["country"], shortText: "RO" },
            {
              types: ["street_number"],
              shortText:
                state.templateAddressResult === "wrong-address" ? "10" : "9",
            },
            { types: ["route"], shortText: "Strada Șipca" },
            { types: ["locality"], shortText: "București" },
            { types: ["administrative_area_level_1"], shortText: "București" },
          ];
        }
        if (this.id === "ChIJ-traian") {
          this.addressComponents = [
            { types: ["country"], shortText: "RO" },
            { types: ["street_number"], shortText: "15" },
            { types: ["route"], shortText: "Strada Traian" },
            {
              types: ["locality"],
              shortText:
                state.templateAddressResult === "wrong-address"
                  ? "Constanța"
                  : "București",
            },
          ];
        }
        return { place: this };
      }
      static async searchByText(
        request: MapsTestState["textSearches"][number],
      ) {
        state.textSearches.push(request);
        if (request.textQuery === "spital") {
          return {
            places: state.hospitalsByName
              ? [
                  {
                    id: "ChIJ-hospital-distant",
                    displayName: "Spitalul din altă zonă",
                    location: point(44.49, 26.1025),
                    types: ["hospital"],
                  },
                  {
                    id: "ChIJ-hospital-renamed",
                    displayName: "Spitalul Clinic Test",
                    location: point(44.432, 26.1025),
                    types: ["health", "point_of_interest"],
                  },
                  {
                    id: "ChIJ-pharmacy",
                    displayName: "Farmacie lângă Spitalul Clinic Test",
                    location: point(44.429, 26.1025),
                    types: ["pharmacy"],
                  },
                  {
                    id: "ChIJ-hospital-closed",
                    displayName: "Spitalul închis Test",
                    location: point(44.43, 26.1025),
                    types: ["hospital"],
                    businessStatus: "CLOSED_PERMANENTLY",
                  },
                ]
              : [],
          };
        }
        return {
          places:
            state.templateAddressResult === "empty"
              ? []
              : [
                  new Place({
                    id: request.textQuery.startsWith("Strada Traian ")
                      ? "ChIJ-traian"
                      : "ChIJ-template-home",
                  }),
                ],
        };
      }
      static async searchNearby(request: MapsTestState["searches"][number]) {
        state.searches.push(request);
        if (state.failSearch) throw new Error("Quota exhausted");
        const transportTypes = [
          "subway_station",
          "light_rail_station",
          "bus_stop",
          "bus_station",
          "train_station",
          "transit_station",
        ];
        if (
          request.includedTypes.some((type) => transportTypes.includes(type))
        ) {
          if (state.emptyTransport) return { places: [] };
          const bus = {
            id: "ChIJ-bus-near",
            displayName: "Stația de autobuz Test",
            types: ["bus_stop", "transit_station"],
            location: point(44.428, 26.1025),
            businessStatus: "OPERATIONAL",
          };
          return {
            places: [
              {
                id: "ChIJ-metro",
                displayName: "Stația de metrou Test",
                types: ["subway_station", "transit_station"],
                location: point(44.4328, 26.1025),
                businessStatus: "OPERATIONAL",
              },
              bus,
              { ...bus },
              {
                id: "ChIJ-tram",
                displayName: "Stația de tramvai Test",
                types: ["light_rail_station", "transit_station"],
                location: point(44.4298, 26.1025),
                businessStatus: "OPERATIONAL",
              },
              {
                id: "ChIJ-train",
                displayName: "Gara Test",
                types: ["train_station", "transit_station"],
                location: point(44.4368, 26.1025),
                businessStatus: "OPERATIONAL",
              },
              {
                id: "ChIJ-transit-unspecified",
                displayName: "Stație de transport",
                types: ["transit_station"],
                location: point(44.427, 26.1025),
                businessStatus: "OPERATIONAL",
              },
              {
                id: "ChIJ-bus-far",
                displayName: "Stație îndepărtată",
                types: ["bus_stop"],
                location: point(44.46, 26.1025),
                businessStatus: "OPERATIONAL",
              },
              {
                id: "ChIJ-metro-closed",
                displayName: "Stație închisă definitiv",
                types: ["subway_station"],
                location: point(44.427, 26.1025),
                businessStatus: "CLOSED_PERMANENTLY",
              },
            ].filter(
              (place) =>
                // Include a rail-only outlier to verify the UI rejects it even
                // if a provider response contains an unexpected station type.
                place.id === "ChIJ-train" ||
                place.id === "ChIJ-transit-unspecified" ||
                place.types.some((type) =>
                  request.includedTypes.includes(type),
                ),
            ),
          };
        }
        if (request.includedTypes.includes("park")) {
          return {
            places: state.hasParks
              ? [
                  {
                    id: "ChIJ-park",
                    displayName: "Parcul Test",
                    location: point(44.43, 26.1),
                  },
                ]
              : [],
          };
        }
        const hospital = {
          id: "ChIJ-hospital-near",
          displayName: "Spitalul Municipal Test",
          location: point(44.43, 26.1),
        };
        if (request.includedTypes.includes("hospital")) {
          return {
            places: Array.from({ length: state.hospitalCount }, (_, index) =>
              index === 0
                ? hospital
                : {
                    id: `ChIJ-hospital-${index}`,
                    displayName: `Spitalul Județean Test ${index}`,
                    location: point(44.43 + index * 0.001, 26.1),
                  },
            ),
          };
        }
        if (request.includedTypes.includes("dentist")) {
          return {
            places: [
              {
                id: "ChIJ-dentist",
                displayName: "Cabinet Stomatologic Test",
                location: point(44.428, 26.1025),
              },
            ],
          };
        }
        if (request.includedTypes.includes("doctor")) {
          return {
            places: [
              {
                id: "ChIJ-clinic",
                displayName: "Cabinet Medical Test",
                location: point(44.427, 26.1025),
              },
              ...(state.hospitalCount ? [hospital] : []),
            ],
          };
        }
        return {
          places: [0, 1].map((n) => ({
            id: `ChIJ-nearby-${n}`,
            displayName: request.includedTypes.includes("restaurant")
              ? n === 0
                ? "Nearby Restaurant"
                : "Neighborhood Bistro"
              : n === 0
                ? "Nearby Elementary School"
                : "Nearby Learning Centre",
            location: point(44.43 + n * 0.005, 26.1),
            googleMapsURI: "https://www.google.com/maps",
            attributions: [
              {
                provider: "Local data provider",
                providerURI: "https://example.com/attribution",
              },
            ],
          })),
        };
      }
    }
    class MockPanorama extends EventTarget {
      private pano = "";
      private status = "OK";
      private visible = false;
      constructor(private node: HTMLElement) {
        super();
      }
      addListener(event: string, handler: () => void) {
        this.addEventListener(event, handler);
        return { remove: () => this.removeEventListener(event, handler) };
      }
      getVisible() {
        return this.visible;
      }
      setVisible(value: boolean) {
        this.visible = value;
        if (value) this.node.dataset.streetView = this.pano;
        else delete this.node.dataset.streetView;
        this.dispatchEvent(new Event("visible_changed"));
        // Maps can start loading the panorama only after the viewer is visible.
        if (value && state.streetViewRenderError) {
          this.status = "UNKNOWN_ERROR";
          queueMicrotask(() => this.dispatchEvent(new Event("status_changed")));
        }
      }
      setOptions() {}
      getPano() {
        return this.pano;
      }
      getStatus() {
        return this.status;
      }
      setPano(pano: string) {
        this.pano = pano;
        this.status = "OK";
      }
      setPov(pov: google.maps.StreetViewPov) {
        state.streetViewPov = pov;
      }
    }
    class MockMap {
      node: HTMLElement;
      private panorama: MockPanorama;
      constructor(
        node: HTMLElement,
        options?: { styles?: unknown; colorScheme?: string },
      ) {
        state.maps++;
        state.colorSchemes.push(options?.colorScheme ?? null);
        this.node = node;
        this.panorama = new MockPanorama(node);
        node.textContent = "Google Maps · test map";
        if (options?.styles) node.dataset.styledMap = "true";
      }
      panTo() {}
      addListener(event: string, callback: () => void) {
        this.node.addEventListener(event, callback);
        return { remove: () => this.node.removeEventListener(event, callback) };
      }
      setZoom() {}
      fitBounds() {}
      setCenter() {}
      getStreetView() {
        return this.panorama;
      }
    }
    class Marker {
      content: HTMLElement;
      current: MockMap | null = null;
      constructor({
        map,
        content,
        title,
        gmpClickable,
      }: {
        map: MockMap;
        content: HTMLElement;
        title?: string;
        gmpClickable?: boolean;
      }) {
        this.content = content;
        if (title) content.title = title;
        if (gmpClickable) {
          content.setAttribute("role", "button");
          content.tabIndex = 0;
          content.addEventListener("click", () => {
            content.dispatchEvent(new Event("gmp-click"));
          });
        }
        this.map = map;
      }
      set map(value: MockMap | null) {
        this.content.remove();
        this.current = value;
        value?.node.append(this.content);
      }
      addListener(event: string, callback: () => void) {
        this.content.addEventListener(event, callback);
      }
      addEventListener(event: string, callback: () => void) {
        this.content.addEventListener(event, callback);
      }
      setAttribute(name: string, value: string) {
        this.content.setAttribute(name, value);
      }
    }
    class Bounds {
      extend() {
        return this;
      }
    }
    class LatLng {
      constructor(public position: { lat: number; lng: number }) {}
    }
    class Overlay {
      private map: MockMap | null = null;
      onAdd = () => {};
      draw = () => {};
      onRemove = () => {};
      static preventMapHitsAndGesturesFrom(element: HTMLElement) {
        element.addEventListener("click", (event) => event.stopPropagation());
      }
      setMap(map: MockMap | null) {
        if (this.map) this.onRemove();
        this.map = map;
        if (this.map) {
          this.onAdd();
          this.draw();
        }
      }
      getPanes() {
        return { overlayMouseTarget: this.map?.node };
      }
      getProjection() {
        const width = this.map?.node.clientWidth ?? 0;
        const height = this.map?.node.clientHeight ?? 0;
        return {
          fromLatLngToDivPixel: ({ position }: LatLng) => ({
            x: width * (0.23 + ((position.lng * 10) % 0.54)),
            y: height * (0.24 + ((position.lat * 20) % 0.52)),
          }),
        };
      }
    }
    class Session {
      id = ++sessionCounter;
    }
    const libraries = {
      core: { LatLng, LatLngBounds: Bounds },
      maps: {
        Map: MockMap,
        OverlayView: Overlay,
        RenderingType: { RASTER: "RASTER" },
        Circle: class {
          setRadius(radius: number) {
            state.radii.push(radius);
          }
          setMap() {}
          getBounds() {
            return {};
          }
        },
      },
      marker: { AdvancedMarkerElement: Marker },
      streetView: {
        StreetViewService: class {
          async getPanorama(request: google.maps.StreetViewLocationRequest) {
            state.streetViewRequests.push(request);
            if (state.streetViewLookupDelay) {
              await new Promise((resolve) =>
                setTimeout(resolve, state.streetViewLookupDelay),
              );
            }
            if (state.streetViewResult === "denied") {
              window.dispatchEvent(new Event("mbp-maps-error"));
              throw new Error("REQUEST_DENIED");
            }
            if (state.streetViewResult === "no-coverage") {
              throw Object.assign(new Error("No panoramas"), {
                code: "ZERO_RESULTS",
              });
            }
            return {
              data: {
                location: {
                  pano: "test-street-panorama",
                  latLng: point(
                    state.streetViewResult === "too-far" ? 44.4298 : 44.4268,
                    26.1023,
                  ),
                  shortDescription:
                    state.streetViewResult === "wrong-street"
                      ? "Strada Greșită"
                      : "Str. Test",
                },
              },
            };
          }
        },
      },
      places: {
        Place,
        AutocompleteSessionToken: Session,
        AutocompleteSuggestion: {
          async fetchAutocompleteSuggestions(request: {
            input: string;
            includedRegionCodes: string[];
            sessionToken: Session;
          }) {
            state.autocomplete.push({
              input: request.input,
              includedRegionCodes: request.includedRegionCodes,
              token: request.sessionToken.id,
            });
            const id = request.input.includes("Canada")
              ? "ChIJ-canada"
              : request.input.includes("City")
                ? "ChIJ-city"
                : "ChIJ-test-home";
            return {
              suggestions: [
                {
                  placePrediction: {
                    placeId: id,
                    text: {
                      toString: () => "Strada Test 123, București, România",
                    },
                    toPlace: () => new Place({ id }),
                  },
                },
              ],
            };
          },
        },
      },
    };
    (window as unknown as { google: unknown }).google = {
      maps: {
        LatLngBounds: Bounds,
        async importLibrary(name: keyof typeof libraries) {
          state.imports.push(name);
          return libraries[name];
        },
      },
    };
  });
}
