// Test-server preload only. Production does not import this file.
// Fake Supabase responses let browser tests exercise server-rendered public routes.
import { demoWorkspace } from "../../src/lib/demo";
import type { DiscoveryListing } from "../../src/lib/discover-listings";
import { DISCOVERY_PAGE_SIZE } from "../../src/lib/property-discovery";
import { readFile } from "node:fs/promises";
import sharp from "sharp";

const coverObject =
  "/storage/v1/object/public/property-images/test-owner/test-listing/camera.webp";
const detailedCoverObject = coverObject.replace("camera.webp", "detailed.webp");
const missingCoverObject = coverObject.replace("camera.webp", "missing.webp");
const detailedShareAddress = "apartament-de-vanzare-13-camere/strada-test-123";
let detailedCover: Promise<Buffer> | undefined;
const descriptiveListing = {
  slug: "descriptive-test-home",
  address_slug: "casa-de-vanzare-4-camere/strada-test-123-bucuresti",
  updated_at: "2026-11-25T08:00:00Z",
};
const originalFetch = globalThis.fetch;
const agencyContactOwners: Record<
  string,
  { id: string; phone: string | null }
> = {
  "agentia-verde": {
    id: "81818181-8181-4181-8181-818181818181",
    phone: "0712 345 678",
  },
  "alta-agentie": {
    id: "82828282-8282-4282-8282-828282828282",
    phone: "+40 733 222 111",
  },
  "agentie-goala": {
    id: "83838383-8383-4383-8383-838383838383",
    phone: "0744 222 333",
  },
  "agentie-multe": {
    id: "84848484-8484-4484-8484-848484848484",
    phone: "0755 222 333",
  },
  "agentie-fara-telefon": {
    id: "85858585-8585-4585-8585-858585858585",
    phone: null,
  },
  "agentie-telefon-invalid": {
    id: "86868686-8686-4686-8686-868686868686",
    phone: "invalid",
  },
  "agentie-in-stergere": {
    id: "87878787-8787-4787-8787-878787878787",
    phone: "0766 222 333",
  },
};
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== "https://browser-test.supabase.co")
    return originalFetch(input, init);
  if (
    [
      "/rest/v1/white_label_agencies",
      "/rest/v1/profiles",
      "/rest/v1/account_cleanup_jobs",
    ].includes(url.pathname)
  ) {
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    if (headers.get("authorization") === "Bearer browser-test-service-key") {
      if (url.pathname === "/rest/v1/white_label_agencies") {
        if (
          url.searchParams.get("select") === "owner_id,public_slug" &&
          url.searchParams.get("active") === "eq.true" &&
          url.searchParams.get("order") === "public_slug.asc"
        ) {
          const agencies = Object.entries(agencyContactOwners)
            .map(([public_slug, account]) => ({
              public_slug,
              owner_id: account.id,
            }))
            .sort((a, b) => a.public_slug.localeCompare(b.public_slug));
          const offset = Number(url.searchParams.get("offset") ?? 0);
          const limit = Number(url.searchParams.get("limit") ?? 1000);
          return Response.json(agencies.slice(offset, offset + limit), {
            headers: { "Content-Range": `*/${agencies.length}` },
          });
        }
        if (
          url.searchParams.get("select") !== "owner_id" ||
          url.searchParams.get("active") !== "eq.true"
        )
          return new Response(null, { status: 400 });
        const slug = url.searchParams.get("public_slug")?.replace(/^eq\./, "");
        const account = slug ? agencyContactOwners[slug] : undefined;
        return Response.json(account ? [{ owner_id: account.id }] : []);
      }
      if (
        url.searchParams.get("select") === "owner_id" &&
        url.searchParams.get("kind") === "eq.account"
      ) {
        const owner = agencyContactOwners["agentie-in-stergere"].id;
        return Response.json(
          url.searchParams.get("owner_id")?.includes(owner)
            ? [{ owner_id: owner }]
            : [],
        );
      }
      if (url.pathname === "/rest/v1/profiles") {
        if (url.searchParams.get("select") !== "phone")
          return new Response(null, { status: 400 });
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        const account = Object.values(agencyContactOwners).find(
          (a) => a.id === id,
        );
        return Response.json(account ? [{ phone: account.phone }] : []);
      }
      if (
        url.searchParams.get("select") !== "target_id" ||
        url.searchParams.get("kind") !== "eq.account"
      )
        return new Response(null, { status: 400 });
      return Response.json(
        url.searchParams.get("owner_id") ===
          `eq.${agencyContactOwners["agentie-in-stergere"].id}`
          ? [{ target_id: agencyContactOwners["agentie-in-stergere"].id }]
          : [],
      );
    }
  }
  if (url.pathname === coverObject) {
    const bytes = await readFile("public/images/discovery/apartament.webp");
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/webp" },
    });
  }
  if (url.pathname === detailedCoverObject) {
    detailedCover ??= sharp({
      create: {
        width: 1200,
        height: 630,
        channels: 3,
        background: "#808080",
        noise: { type: "gaussian", mean: 128, sigma: 80 },
      },
    })
      .webp({ quality: 90 })
      .toBuffer();
    return new Response(new Uint8Array(await detailedCover), {
      headers: { "Content-Type": "image/webp" },
    });
  }
  if (url.pathname === missingCoverObject)
    return new Response(null, { status: 404 });
  const body = init?.body
    ? JSON.parse(String(init.body))
    : input instanceof Request
      ? await input.clone().json()
      : {};
  if (
    [
      "/rest/v1/rpc/submit_property_inquiry_with_automatic_followup",
      "/rest/v1/rpc/submit_property_inquiry_with_viewing_reminder",
    ].includes(url.pathname)
  ) {
    if (
      ["legacy-inquiry", "confirmation-only-inquiry"].includes(
        body.property_slug,
      )
    ) {
      return Response.json({ code: "PGRST202" }, { status: 404 });
    }
    if ("wants_followup" in body)
      return Response.json(
        { message: "Unexpected follow-up flag" },
        { status: 400 },
      );
    return Response.json("received");
  }
  if (
    url.pathname === "/rest/v1/rpc/submit_property_inquiry_with_confirmation"
  ) {
    if (body.property_slug === "legacy-inquiry") {
      return Response.json({ code: "PGRST202" }, { status: 404 });
    }
    return Response.json(
      body.wants_followup === false ? "received" : "invalid",
    );
  }
  if (
    url.pathname === "/rest/v1/rpc/submit_property_inquiry" &&
    body.property_slug === "legacy-inquiry"
  ) {
    return Response.json("received");
  }
  if (url.pathname === "/rest/v1/rpc/get_unavailable_property_offer") {
    if (body.property_slug === "migration-not-installed") {
      return Response.json({ code: "PGRST202" }, { status: 404 });
    }
    if (body.property_slug === "proprietate-vanduta")
      return Response.json("sale");
    if (
      [
        "proprietate-inchiriata",
        "apartament-de-inchiriat-2-camere/proprietate-inchiriata",
      ].includes(body.property_slug)
    )
      return Response.json("rent");
    return Response.json(null);
  }
  if (url.pathname === "/rest/v1/rpc/get_public_sitemap") {
    return Response.json({
      total: 2,
      items: [
        {
          slug: "print-test-home",
          address_slug: "print-test-address",
          updated_at: "2026-11-25T08:00:00Z",
        },
        descriptiveListing,
      ],
    });
  }
  if (url.pathname === "/rest/v1/rpc/get_public_listing_categories") {
    return Response.json([
      {
        transaction: "sale",
        kind: "apartamente",
        rooms: 2,
        city_slug: "bucuresti",
      },
    ]);
  }
  if (url.pathname === "/rest/v1/rpc/find_public_agency_listings") {
    const names: Record<string, string> = {
      "agentia-verde": "Agenția Verde",
      "alta-agentie": "Altă Agenție",
      "agentie-goala": "Agenție fără anunțuri",
      "agentie-multe": "Agenția cu Multe Proprietăți",
      "agentie-fara-telefon": "Agenția fără telefon",
      "agentie-telefon-invalid": "Agenția cu telefon invalid",
      "agentie-in-stergere": "Agenția în curs de ștergere",
    };
    if (!names[body.agency_slug]) return Response.json(null);
    const template: DiscoveryListing = {
      ...demoWorkspace().properties[0],
      city: "București",
      currency: "EUR",
      kind: "case",
      image: "/images/discovery/apartament.webp",
      google_place_id: "ChIJ-search-bucharest-1",
    };
    let items: DiscoveryListing[] =
      body.agency_slug === "agentie-goala"
        ? []
        : body.agency_slug === "alta-agentie"
          ? [
              {
                ...template,
                slug: "other-agency-home",
                title: "Proprietatea altei agenții",
              },
            ]
          : [
              {
                ...template,
                slug: "print-test-home",
                address_slug: "print-test-address",
                title: "Casa managerului",
                transaction: "sale",
              },
              {
                ...template,
                slug: "share-test-home",
                address_slug: null,
                title: "Apartamentul agentului",
                transaction: "rent",
                kind: "apartamente",
                google_place_id: "ChIJ-search-bucharest-2",
              },
            ];
    if (body.agency_slug === "agentie-multe")
      items = Array.from({ length: 26 }, (_, i) => ({
        ...template,
        slug: `agency-page-${i + 1}`,
        address_slug: null,
        title: `Proprietatea agenției ${i + 1}`,
        transaction: "sale",
      }));
    if (body.offer)
      items = items.filter((item) => item.transaction === body.offer);
    if (body.kind_filter)
      items = items.filter((item) => item.kind === body.kind_filter);
    const offset = (body.result_page - 1) * 24;
    return Response.json({
      agency: {
        slug: body.agency_slug,
        name: names[body.agency_slug],
        logo_path: null,
      },
      total: items.length,
      items: items.slice(offset, offset + 24),
    });
  }
  if (url.pathname === "/rest/v1/rpc/find_public_listings") {
    if (body.city_filter === "test-serviciu-indisponibil") {
      return Response.json(
        { message: "Temporary fixture outage" },
        { status: 503 },
      );
    }
    if (body.city_filter === "bucuresti")
      await new Promise((resolve) => setTimeout(resolve, 60));
    const template = {
      ...demoWorkspace().properties[0],
      transaction: "sale",
      currency: "EUR",
      city: "București",
      city_slug: "bucuresti",
      bucharest_ilfov: true,
      kind: "apartamente",
      bedrooms: 2,
      bathrooms: 2,
      amenities: ["Terasă", "Parcare", "Lift", "Aer condiționat"],
      image: "/images/discovery/apartament.webp",
    };
    if (body.city_filter === "test-promovare")
      return Response.json({
        total: 7,
        city: "București",
        items: Array.from({ length: 7 }, (_, index) => ({
          ...template,
          slug: `promovare-test-${index}`,
          address_slug: null,
          title: `Apartament cu terasă ${index + 1}`,
          location: "Strada Test 12, București",
          price: 150000,
          verified: true,
          is_featured: index < 5,
        })),
      });
    if (body.city_filter === "test-adresa-comuna") {
      return Response.json({
        total: 2,
        city: "București",
        items: [
          {
            ...template,
            slug: "print-test-home",
            title: "Prima proprietate",
            google_place_id: "ChIJ-search-bucharest-1",
          },
          {
            ...template,
            slug: "share-test-home",
            title: "A doua proprietate",
            google_place_id: "ChIJ-search-bucharest-1",
          },
        ],
      });
    }
    const inventory = [
      {
        ...template,
        price: 75000,
        slug: "print-test-home",
        address_slug: "print-test-address",
        title: "Apartament în buget",
        amenities: [
          ...template.amenities,
          "Încălzire în pardoseală",
          "Spațiu de depozitare pentru biciclete",
        ],
        google_place_id: "ChIJ-search-bucharest-1",
      },
      {
        ...template,
        price: 110000,
        slug: "apartament-scump",
        title: "Apartament peste buget",
      },
      {
        ...template,
        price: 80000,
        slug: "apartament-trei-camere",
        title: "Apartament cu trei camere",
        bedrooms: 3,
        google_place_id: "ChIJ-search-bucharest-2",
        image: "/images/discovery/penthouse.webp",
      },
      {
        ...template,
        price: 80000,
        slug: "apartament-cluj",
        title: "Apartament în Cluj",
        city: "Cluj-Napoca",
        city_slug: "cluj-napoca",
        bucharest_ilfov: false,
      },
      {
        ...template,
        price: 82000,
        slug: "apartament-voluntari",
        title: "Apartament în Voluntari",
        location: "Strada Florilor 12, Voluntari, Ilfov",
        city: "Voluntari",
        city_slug: "voluntari",
      },
      {
        ...template,
        price: 45000,
        slug: "garsoniera-bucuresti",
        title: "Garsonieră în București",
        kind: "garsoniere",
        bedrooms: 0,
        image: "/images/discovery/garsoniera.webp",
      },
      ...[7, 8, 9].map((bedrooms) => ({
        ...template,
        price: 450000,
        slug: `casa-${bedrooms}-camere`,
        title: `Casă cu ${bedrooms} camere`,
        bedrooms,
        kind: "case",
        image: "/images/discovery/casa.webp",
        amenities: ["Grădină", "Terasă", "Garaj"],
        google_place_id: `ChIJ-search-house-${bedrooms}`,
      })),
      {
        ...template,
        price: 500,
        slug: "casa-inchiriere",
        title: "Casă de închiriat",
        bedrooms: 3,
        kind: "case",
        transaction: "rent",
      },
    ];
    if (body.city_filter === "brasov") {
      inventory.push(
        ...Array.from({ length: DISCOVERY_PAGE_SIZE + 1 }, (_, index) => ({
          ...template,
          slug: `apartament-seo-${index + 1}`,
          title: `Apartament în Brașov ${index + 1}`,
          city: "Brașov",
          city_slug: "brasov",
          bucharest_ilfov: false,
        })),
      );
    }
    const items = inventory.filter(
      (p) =>
        p.transaction === body.offer &&
        (!body.kind_filter || p.kind === body.kind_filter) &&
        (body.room_filter === -8
          ? p.bedrooms >= 8
          : !body.room_filter || p.bedrooms === body.room_filter) &&
        (body.city_filter === "bucuresti-ilfov"
          ? p.bucharest_ilfov
          : !body.city_filter || p.city_slug === body.city_filter) &&
        (!body.budget_currency || p.currency === body.budget_currency) &&
        (body.budget_min == null || p.price >= body.budget_min) &&
        (body.budget_max == null || p.price <= body.budget_max),
    );
    const offset = (body.result_page - 1) * DISCOVERY_PAGE_SIZE;
    return Response.json({
      total: items.length,
      city:
        body.city_filter === "bucuresti-ilfov"
          ? "București / Ilfov"
          : (inventory.find((p) => p.city_slug === body.city_filter)?.city ??
            null),
      items: items.slice(offset, offset + DISCOVERY_PAGE_SIZE),
    });
  }
  if (url.pathname !== "/rest/v1/rpc/get_public_property")
    throw new Error(`Unexpected test-server Supabase request: ${url.pathname}`);
  if (["share-test-home", "share-test-address"].includes(body.property_slug)) {
    const sample = demoWorkspace();
    await new Promise((resolve) => setTimeout(resolve, 60));
    return Response.json({
      property: {
        ...sample.properties[0],
        slug: "share-test-home",
        address_slug: "share-test-address",
        status: "published",
        images: [`${url.origin}${coverObject}`, ...sample.properties[0].images],
      },
      profile: sample.profile,
    });
  }
  if (
    [
      detailedShareAddress,
      "share-test-detailed",
      "share-test-missing",
    ].includes(body.property_slug)
  ) {
    const sample = demoWorkspace();
    const missing = body.property_slug === "share-test-missing";
    return Response.json({
      property: {
        ...sample.properties[0],
        slug: missing ? "share-test-missing" : "share-test-detailed",
        address_slug: missing ? "share-test-missing" : detailedShareAddress,
        status: "published",
        images: [
          url.origin + (missing ? missingCoverObject : detailedCoverObject),
        ],
      },
      profile: sample.profile,
    });
  }
  if (
    body.property_slug?.startsWith("print-test-") ||
    body.property_slug === "proprietate-inexistenta"
  )
    await new Promise((resolve) => setTimeout(resolve, 60));
  const vatCase =
    /^vat-(included|excluded|unspecified)-test-(editorial|minimal|panorama)(-rent)?$/.exec(
      body.property_slug || "",
    );
  if (vatCase) {
    const sample = demoWorkspace();
    return Response.json({
      videoIncluded: false,
      property: {
        ...sample.properties[0],
        slug: body.property_slug,
        address_slug: body.property_slug,
        template: vatCase[2],
        transaction: vatCase[3] ? "rent" : "sale",
        price: vatCase[3] ? 1500 : 75000,
        currency: "EUR",
        status: "published",
        website_copy:
          vatCase[1] === "unspecified"
            ? undefined
            : { vatIncluded: vatCase[1] === "included" },
      },
      profile: sample.profile,
    });
  }
  const priceCase =
    /^(rent|sale)-price-test-(editorial|minimal|panorama)-(apartment|house)$/.exec(
      body.property_slug || "",
    );
  if (priceCase) {
    const sample = demoWorkspace();
    return Response.json({
      videoIncluded: false,
      property: {
        ...sample.properties[0],
        slug: body.property_slug,
        address_slug: body.property_slug,
        template: priceCase[2],
        transaction: priceCase[1],
        type: priceCase[3] === "apartment" ? "Condo" : "House",
        ...(priceCase[2] === "minimal" ||
        (priceCase[2] === "editorial" && priceCase[3] === "apartment")
          ? {
              location: "Strada Test 123, București, România",
              google_place_id: "ChIJ-test-home",
            }
          : {}),
        currency: "EUR",
        price: 1500,
        status: "published",
      },
      profile: sample.profile,
    });
  }
  const photoOnly =
    /^(photos|owner-contact|white-label|white-label-dark|white-label-no-logo|dark)-test-(editorial|minimal|panorama)$/.exec(
      body.property_slug || "",
    );
  const mapTemplate =
    photoOnly?.[2] ||
    /^map-test-(editorial|minimal|panorama|unmapped|manual|incomplete)$/.exec(
      body.property_slug || "",
    )?.[1];
  if (mapTemplate) {
    const sample = demoWorkspace();
    const hasSavedPin = !["unmapped", "manual", "incomplete"].includes(
      mapTemplate,
    );
    return Response.json({
      videoIncluded: !photoOnly,
      ...(photoOnly?.[1].startsWith("white-label") && {
        brand: {
          name: "Agenția Verde",
          logo_path:
            photoOnly[1] === "white-label-no-logo"
              ? null
              : "11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp",
        },
      }),
      ...(photoOnly
        ? { film: { src: "/videos/template-property-tour.mp4" } }
        : {}),
      property: {
        ...sample.properties[0],
        template: hasSavedPin ? mapTemplate : "editorial",
        slug: body.property_slug,
        address_slug: body.property_slug,
        status: "published",
        location:
          mapTemplate === "unmapped"
            ? "București · proprietate demonstrativă"
            : mapTemplate === "manual"
              ? "Strada Traian 15, București"
              : mapTemplate === "incomplete"
                ? "Strada Traian 15"
                : "Strada Test 123, București, România",
        google_place_id: hasSavedPin ? "ChIJ-test-home" : null,
        ...((photoOnly?.[1] === "dark" ||
          photoOnly?.[1] === "white-label-dark") && {
          website_copy: { colorScheme: "dark" },
        }),
      },
      profile: photoOnly
        ? {
            ...sample.profile,
            profile_role: photoOnly[1] === "owner-contact" ? "owner" : "agent",
          }
        : sample.profile,
    });
  }
  const descriptive = [
    descriptiveListing.slug,
    descriptiveListing.address_slug,
  ].includes(body.property_slug);
  if (
    !descriptive &&
    !["print-test-home", "print-test-address"].includes(body.property_slug)
  )
    return Response.json(null);
  const sample = demoWorkspace();
  return Response.json({
    property: {
      ...sample.properties[0],
      slug: descriptive ? descriptiveListing.slug : "print-test-home",
      address_slug: descriptive
        ? descriptiveListing.address_slug
        : "print-test-address",
      title: "A home ready to share",
      location: "Strada Test 123, Cartierul Floreasca, București",
      city: "București",
      status: "published",
    },
    profile: sample.profile,
  });
};
