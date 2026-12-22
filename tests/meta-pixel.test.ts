import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ADVERTISING_CONSENT_KEY,
  isAdvertisingLocation,
  parseAdvertisingConsent,
  reloadAdvertisingConsent,
  saveAdvertisingConsent,
} from "../src/lib/advertising-consent";
import {
  META_PIXEL_ID,
  registerMetaProperty,
  syncAdvertisingPermission,
  trackMetaPageView,
  trackMetaSearch,
  trackMetaPropertyContact,
  trackMetaSignup,
  trackMetaFirstPublication,
} from "../src/lib/meta-pixel";

test("advertising is restricted to the platform and refuses secret-bearing and preview URLs", () => {
  const allowed = [
    "/",
    "/cauta/de-vanzare/case/bucuresti?min=0&max=500000&moneda=eur",
    "/cauta/agentia-verde?oferta=inchiriere",
    "/adauga-anunt?utm_source=facebook&fbclid=public-click",
    "/panou/proprietati/listing-id",
  ];
  for (const path of allowed)
    assert.equal(
      isAdvertisingLocation(new URL(path, "https://urmatoarea-proprietate.ro")),
      true,
      path,
    );
  const blocked = [
    "https://other.example/",
    "http://urmatoarea-proprietate.ro/",
    "https://v1.vercel.app/",
    "https://urmatoarea-proprietate.ro/previzualizare/test",
    "https://urmatoarea-proprietate.ro/confirma-email",
    "https://urmatoarea-proprietate.ro/panou/administrare",
    "https://urmatoarea-proprietate.ro/panou/cont/other-user",
    "https://urmatoarea-proprietate.ro/?email=private@example.com",
    "https://urmatoarea-proprietate.ro/#access_token=secret",
    "https://urmatoarea-proprietate.ro/autentificare?acces=secret",
    "https://urmatoarea-proprietate.ro/panou?payment_intent_client_secret=secret",
  ];
  for (const url of blocked)
    assert.equal(isAdvertisingLocation(new URL(url)), false, url);
});

test("consent parsing denies missing, malformed, expired or unknown versions", () => {
  const now = 1000;
  for (const value of [
    null,
    "{",
    "{}",
    "true",
    '{"version":2,"marketing":true,"expiresAt":5000}',
    '{"version":1,"marketing":"true","expiresAt":5000}',
    '{"version":1,"marketing":true,"expiresAt":500}',
  ])
    assert.equal(parseAdvertisingConsent(value, now), null);
  assert.deepEqual(
    parseAdvertisingConsent(
      '{"version":1,"marketing":false,"expiresAt":5000}',
      now,
    ),
    { version: 1, marketing: false, expiresAt: 5000 },
  );
});

function environment(consent: boolean | null, loaded = true) {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const previousDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    "document",
  );
  const storage = new Map<string, string>();
  if (consent !== null)
    storage.set(
      ADVERTISING_CONSENT_KEY,
      JSON.stringify({
        version: 1,
        marketing: consent,
        expiresAt: Date.now() + 60_000,
      }),
    );
  const calls: unknown[][] = [];
  const scripts: unknown[] = [];
  const browser: any = new EventTarget();
  browser.location = new URL("https://urmatoarea-proprietate.ro/");
  browser.crypto = globalThis.crypto;
  browser.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  };
  if (loaded) {
    const fbq: any = (...args: unknown[]) => calls.push(args);
    fbq.callMethod = fbq;
    fbq.queue = [];
    browser.fbq = fbq;
  }
  const doc: any = {
    cookie: "",
    getElementById: () => scripts[0] ?? null,
    querySelector: () => null,
    createElement: () => ({}),
    head: { appendChild: (script: unknown) => scripts.push(script) },
  };
  Object.defineProperty(globalThis, "window", {
    value: browser,
    configurable: true,
  });
  Object.defineProperty(globalThis, "document", {
    value: doc,
    configurable: true,
  });
  reloadAdvertisingConsent();
  return {
    browser,
    calls,
    scripts,
    storage,
    restore() {
      reloadAdvertisingConsent();
      if (previousWindow)
        Object.defineProperty(globalThis, "window", previousWindow);
      else delete (globalThis as any).window;
      if (previousDocument)
        Object.defineProperty(globalThis, "document", previousDocument);
      else delete (globalThis as any).document;
    },
  };
}

test("no Meta SDK or events before consent; navigation and content are deduplicated after consent", () => {
  const env = environment(null);
  let unregister: undefined | (() => void);
  try {
    trackMetaPageView();
    trackMetaSearch("case", "sale");
    trackMetaSignup("private-account");
    assert.deepEqual(env.calls, []);
    assert.deepEqual(env.scripts, []);
    saveAdvertisingConsent(true);
    unregister = registerMetaProperty({
      slug: "public-listing",
      type: "House",
      transaction: "sale",
    });
    trackMetaPageView();
    trackMetaPageView();
    const events = () =>
      env.calls.filter((args) => String(args[0]).startsWith("track"));
    assert.deepEqual(
      events().map((args) => args[2]),
      ["PageView", "ViewContent"],
    );
    assert.equal(env.calls.filter((args) => args[0] === "init").length, 1);
    assert.equal(
      env.calls.some(
        (args) =>
          args[0] === "set" && args[1] === "autoConfig" && args[2] === false,
      ),
      true,
    );
    env.browser.location.pathname = "/cauta/de-vanzare/case";
    trackMetaPageView();
    assert.deepEqual(
      events().map((args) => args[2]),
      ["PageView", "ViewContent", "PageView"],
    );
    env.browser.location.pathname = "/";
    trackMetaPageView();
    assert.equal(
      events().filter((args) => args[2] === "ViewContent").length,
      2,
    );
    assert.ok(events().every((args) => args[1] === META_PIXEL_ID));
  } finally {
    unregister?.();
    env.restore();
  }
});

test("contact and publisher conversions have distinct events, no personal fields, and publisher actions count once", () => {
  const env = environment(true);
  try {
    trackMetaPropertyContact("phone");
    trackMetaPropertyContact("whatsapp");
    trackMetaPropertyContact("inquiry");
    trackMetaPropertyContact("viewing");
    trackMetaSignup("private-account-id", "agency");
    trackMetaSignup("private-account-id", "agency");
    trackMetaFirstPublication("private-account-id");
    trackMetaFirstPublication("private-account-id");
    const events = env.calls.filter((args) =>
      String(args[0]).startsWith("track"),
    );
    assert.deepEqual(
      events.map((args) => args[2]),
      [
        "Contact",
        "Contact",
        "Lead",
        "Lead",
        "CompleteRegistration",
        "FirstListingPublished",
      ],
    );
    assert.deepEqual(
      events.map((args) => (args[3] as any).audience),
      [
        "property_seeker",
        "property_seeker",
        "property_seeker",
        "property_seeker",
        "publisher",
        "publisher",
      ],
    );
    assert.equal((events[4][3] as any).registration_type, "agency");
    assert.equal(events[5][0], "trackSingleCustom");
    assert.equal(
      JSON.stringify(env.calls).includes("private-account-id"),
      false,
    );
    saveAdvertisingConsent(false);
    syncAdvertisingPermission(false);
    const count = events.length;
    trackMetaPropertyContact("phone");
    trackMetaSignup("new-account");
    trackMetaPageView();
    assert.equal(
      env.calls.filter((args) => String(args[0]).startsWith("track")).length,
      count,
    );
    assert.equal(env.calls.at(-1)?.[1], "revoke");
  } finally {
    env.restore();
  }
});

test("withdrawal removes buffered events before a delayed SDK can send them", () => {
  const env = environment(true, false);
  try {
    trackMetaPageView();
    trackMetaPropertyContact("phone");
    assert.equal(env.scripts.length, 1);
    assert.ok(
      env.browser.fbq.queue.some((args: any[]) =>
        String(args[0]).startsWith("track"),
      ),
    );
    saveAdvertisingConsent(false);
    syncAdvertisingPermission(false);
    assert.equal(
      env.browser.fbq.queue.some((args: any[]) =>
        String(args[0]).startsWith("track"),
      ),
      false,
    );
    assert.deepEqual(env.browser.fbq.queue.at(-1), ["consent", "revoke"]);
  } finally {
    env.restore();
  }
});
