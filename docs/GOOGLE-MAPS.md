# Romanian property maps and nearby places

The integration is opt-in and off by default. It uses **Maps JavaScript API** and
**Places API (New)** with a public, website-restricted browser key. It does not
use a service-account key, the legacy Places service, Routes API, or OpenAI.
Search Console verification does not enable these services.

## What visitors and agents see

- Address suggestions begin after four characters and a 400 ms pause, restricted
  to `ro`. Selecting a suggestion completes its autocomplete session and checks
  for a Romanian address, street, locality or neighbourhood. Non-Romanian and incomplete results are rejected. House numbers are optional.
  The agent can still enter and save an address manually when suggestions fail.
  Ineligible selections leave manual entry intact without a regional warning.
- The agent's editor saves the selection without showing a map card. The map
  section appears on public landing pages and saved website previews.
  A saved Google suggestion loads directly. A manually entered street and
  number plus a locality can also load, after a lazy Google lookup verifies
  the street, number, locality and country. The lookup uses the saved address
  and keeps the result in memory for the current page.
- The three public design samples at `/modele/editorial`, `/modele/minimal`
  and `/modele/panorama` use **Strada Sipca Numar 9, București**. When the map
  section approaches the viewport, Places Text Search requests one place ID for
  this fixed address. Place Details then checks the street number, street, city,
  and country before showing a pin. A missing or mismatched address shows
  the normal retry state. The sample pin is labelled as a demonstration address.
  These photographs illustrate the design;
  they are not verification of the real appearance of the demonstration address.
- All three property templates show **Cunoaște zonele din apropiere** before the
  contact section for selected addresses. The map loads automatically when the
  section approaches the viewport (200 px margin), with Școli preselected.
  There is no introductory card or Show map button. Visitors who never approach
  the section do not trigger its Google requests.
- The map appears on the left and categories with a compact place list on the
  right; on narrow screens they stack vertically. Selecting the property pin
  toggles the **Următoarea ta locuință** label. Școli, Grădinițe, Restaurante,
  Parcuri, Cumpărături and Cultură return up to six places within approximately
  five kilometres, ordered by distance.
  Schools are requested on initialization; other categories are requested on
  selection. Successful results are reused within the mounted view. This is
  nearby discovery, not an exhaustive list or school zoning advice.
- **Transport** adds Toate, Metrou, Tramvai and Autobuz filters. It requests
  up to six stations within 1.5 km only when selected, using Google's
  `subway_station`, `light_rail_station`, `bus_stop` and `bus_station` types.
  Results are deduplicated by place ID, sorted by straight-line distance, and checked against the radius and selected
  transport types. Rail-only and unspecified transit results are excluded; places
  marked permanently closed are excluded. Short distances use metres. Each
  successful filter is reused within the current view, without persistent storage.
  Category badges come from Google's types. Line numbers, schedules and walking
  durations are not inferred or invented. Empty results and API failures remain
  explicit, with the same retry behavior as other categories.
- Numbered pins and list entries correspond. Selecting an entry focuses its
  location within the map. No place photographs, photo metadata, or photo-media
  requests are used. Returned data providers retain their attribution links.
  Generic "Open in Google Maps" / "View place" links are omitted; Google's native
  map attribution is preserved. Transport cards have a specific **Traseu pe jos**
  link to Google Maps with origin/destination coordinates and place IDs. The link
  opens consumer walking directions; it does not call the paid Routes API.
- When Street View is enabled, the person icon opens it inside the property map. A click checks for
  nearby outdoor Google imagery whose street label matches the saved property
  street, within 40 metres of the verified pin. If the check or panorama load
  fails, the visitor stays on the map. The camera starts facing the property pin.
- Displayed distances are straight-line estimates; no walking distance or travel time is claimed by the platform.
- Editing an address clears the saved place ID in the editor and inline preview.
  A DB trigger also clears stale IDs on direct updates. Deleting/unpublishing a
  property uses the existing page-access rules.

## Activate on the existing installation

1. Run the entire `supabase/sql-editor-property-maps.sql` in the existing Supabase
   project's SQL Editor. Expect `MBP_PROPERTY_MAPS_READY`. This is an additive,
   repeatable migration: one nullable place-ID field, a validation constraint and
   a trigger. It does not change existing addresses or enable billing. **Do not
   rerun the first-installation SQL** on an existing project.
2. In the intended Google Cloud project, attach billing and enable **Maps
   JavaScript API** and **Places API (New)**. Review current pricing and available
   quotas before enabling production. No paid Google project or key was created
   by this repository change.
3. Create a **browser API key**, with application restrictions set to **Websites**.
   Allow only the production origins used by the application, for example:
   `https://urmatoarea-proprietate.ro/*` and
   `https://www.urmatoarea-proprietate.ro/*`. Keep
   `https://pucioasa-premium-beige.vercel.app/*` during the domain transition. Restrict the APIs to Maps
   JavaScript API and Places API (New). Use a separate restricted development key
   for localhost/staging. Do not allow all `*.vercel.app` deployments.
4. Create a **JavaScript Map ID** in Google Maps Management. Advanced markers need
   this ID. A map ID is not an API key. Use the production map ID rather than
   `DEMO_MAP_ID`; a map ID does not make map loads free.
5. Configure Vercel **Production**, then rebuild/deploy:

   ```text
   NEXT_PUBLIC_GOOGLE_MAPS_ENABLED=true
   NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=<restricted browser key>
   NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID=<JavaScript map ID>
   NEXT_PUBLIC_GOOGLE_STREET_VIEW_ENABLED=false
   ```

   These are browser-visible configuration values by design. Never put a Google
   service-account credential or a server-only key in a `NEXT_PUBLIC_` variable.
   Keep the switch false until the migration, key restrictions and quotas are ready.
   After confirming billing for Dynamic Street View, set
   `NEXT_PUBLIC_GOOGLE_STREET_VIEW_ENABLED=true` and redeploy to show the Street View button.

6. Review the site's privacy notice and Google Maps attribution/terms requirements
   for the production integration, including automatic map loading near the
   viewport. This implementation does not read visitor geolocation.
7. Select a real Romanian address in a test listing and save it. Once published, verify
   its pin on the public page and check all three templates. Test the automatic
   Schools results and Restaurants filter using the configured key, then inspect
   Cloud usage/billing. Mocked tests cannot establish that the live key, enabled
   APIs or quotas are correct.
   For Street View, test a listing on the production domain with known imagery.
   If Google reports an authorization error or displays its development notice,
   check the browser console for the Google Maps error code and verify billing,
   the Maps JavaScript API and the browser key's allowed website origins.

## Cost control and data handling

- Search results reuse this configuration after running
  `supabase/sql-editor-discovery-card-details.sql` in Supabase. The result map
  loads near the viewport and requests only the location of each distinct saved
  place ID on the current page. It keeps those coordinates in memory and shows
  listings without a saved place in the results list.

- Billable operations depend on Google's current SKU rules: autocomplete and its
  terminating Place Details request, place details when the map section is
  approached, dynamic map loads and Nearby Search. No dollar cost or free allowance is
  assumed here. Field masks are explicit and never `*`; we omit reviews, ratings,
  opening hours, contact information and route calculations.
- Configure low API request quotas where the chosen API exposes them, plus billing
  alerts. **Budget alerts are not hard spending caps.** Per-minute quotas also do
  not impose a monthly dollar ceiling. Quotas apply to the Google project, so
  account for other applications sharing it. Browser throttling is a UX measure,
  not a tamper-proof billing limit.
- Each public visit or saved-preview visit that reaches the map section can incur one map load, one home Place
  Details request and one Schools Nearby Search. Scrolling away and back does
  not repeat these requests. There are no automatic retries, panning-triggered
  searches or photo requests. Other categories load on selection.
  Design samples add one Text Search request with only the `id` field to resolve
  their demonstration address. They use the same configured Maps/Places key and
  project quotas, including the Text Search quota. No extra API needs enabling.
  Category results stay only in the current component's memory and are discarded
  on navigation/address changes. A reload/new visitor can incur new requests.
  Street View is checked only after a click. Displaying an interactive panorama
  is subject to Google's Dynamic Street View pricing.
- Persist only the agent-confirmed listing address and a Google place ID. Do not
  persist Google coordinates, place descriptions, photo URLs, or third-party
  photos in Supabase, IndexedDB, localStorage, a CDN, or the website's AI text.
- If Google fails or a quota is exhausted, show a useful message and allow an
  in-page retry. Property text, photos, forms, publication and payment
  flows do not depend on Google being available.
- To disable new in-app requests, set the enabled flag to `false` and redeploy.
  For an immediate provider-side cutoff, disable/restrict the API key in Cloud;
  already-open pages may retain the configuration from their original build.

Official configuration/pricing references (verify current terms before activation):

- https://developers.google.com/maps/documentation/javascript/get-api-key
- https://developers.google.com/maps/documentation/javascript/place-autocomplete-data
- https://developers.google.com/maps/documentation/javascript/nearby-search
- https://developers.google.com/maps/documentation/javascript/streetview
- https://developers.google.com/maps/documentation/places/web-service/policies
- https://mapsplatform.google.com/pricing/

## Validation

`npm run typecheck`; `node --import tsx --test tests/property-location.test.ts
tests/property-maps-database.test.ts`; `npx playwright test --config
playwright.maps.config.ts`; production build and existing relevant regression
tests. Browser tests use a separate dev server with fake public credentials,
stub the Google JS SDK, and block Google hosts. They make no billable API calls.


## Approximate locations

Agents may publish only a street or area to protect the house number. Romanian suggestions for streets, localities and neighbourhoods are accepted. Manual entries such as `Berceni Ilfov` and `Str Toamnei Corbeanca` use a lazy Text Search with at most five candidates and explicit `id`, `location`, `addressComponents` and `types` fields. This is a billable Places operation according to the project’s current Google tariff. No pricing or free allowance is assumed.

Every supplied location word must match the returned Romanian address components. Automatic street resolution requires a complete street name, and automatic area resolution requires county context. Only one matching candidate may create a pin. Ambiguous entries ask the agent to complete the locality and county or explicitly select a suggestion. The app never defaults to Bucharest. Standard abbreviations are expanded on blur.

Street and area pins are explicitly marked approximate, use a wider zoom and a different icon, and never show Street View. Nearby distances and directions originate at that indicative point. Exact addresses retain their verified house number and existing Street View behavior. No exact house location is invented from an area. Coordinates are used only in the current page, without adding database fields or persisting Places results.

Google quota failures, unavailable API access and missing coverage remain separate limitations. Tests stub Google and block its hosts so validation makes no real paid Google requests.
