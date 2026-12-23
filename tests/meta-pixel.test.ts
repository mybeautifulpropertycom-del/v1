import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isAdvertisingLocation,
  isPublicationAdvertisingLocation,
} from "../src/lib/advertising-location";
import {
  META_PIXEL_ID,
  registerMetaProperty,
  syncMetaPixelLocation,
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

function environment(permitted = true, loaded = true) {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const previousDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    "document",
  );
  const storage = new Map<string, string>();
  const calls: unknown[][] = [];
  const scripts: unknown[] = [];
  const browser: any = new EventTarget();
  browser.location = new URL(
    permitted ? "https://urmatoarea-proprietate.ro/" : "http://localhost:3002/",
  );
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
  return {
    browser,
    calls,
    scripts,
    storage,
    restore() {
      if (previousWindow)
        Object.defineProperty(globalThis, "window", previousWindow);
      else delete (globalThis as any).window;
      if (previousDocument)
        Object.defineProperty(globalThis, "document", previousDocument);
      else delete (globalThis as any).document;
    },
  };
}

test("Meta starts automatically only on the main domain and deduplicates navigation and content", () => {
  const env = environment(false);
  let unregister: undefined | (() => void);
  try {
    trackMetaPageView();
    trackMetaSearch("case", "sale");
    trackMetaSignup("private-account");
    assert.deepEqual(env.calls, []);
    assert.deepEqual(env.scripts, []);
    env.browser.location = new URL("https://urmatoarea-proprietate.ro/");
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
    env.browser.location.pathname = "/previzualizare/private";
    syncMetaPixelLocation(false);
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

test("protected navigation removes buffered events before a delayed SDK can send them", () => {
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
    env.browser.location.pathname = "/previzualizare/private";
    syncMetaPixelLocation(false);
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

test("only confirmed first-publication tracking can run in an owner's preview", () => {
  const env = environment(true);
  const preview =
    "https://urmatoarea-proprietate.ro/previzualizare/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  try {
    env.browser.location = new URL(preview + "?from=intake");
    assert.equal(isAdvertisingLocation(env.browser.location), false);
    assert.equal(isPublicationAdvertisingLocation(env.browser.location), true);
    trackMetaPageView();
    trackMetaPropertyContact("inquiry");
    trackMetaSignup("preview-account");
    assert.deepEqual(env.calls, []);

    trackMetaFirstPublication("preview-account");
    trackMetaFirstPublication("preview-account");
    const sent = env.calls.filter((args) =>
      String(args[0]).startsWith("track"),
    );
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], "trackSingleCustom");
    assert.equal(sent[0][2], "FirstListingPublished");
    assert.deepEqual(sent[0][3], { audience: "publisher" });
    assert.equal(JSON.stringify(sent).includes("preview-account"), false);

    for (const url of [
      preview.replace("https:", "http:"),
      preview.replace("urmatoarea-proprietate.ro", "other.example"),
      preview + "?from=unknown",
      preview + "?email=private@example.com",
      preview + "#access_token=secret",
      preview.replace("/previzualizare/", "/previzualizare/cont/other-owner/"),
    ]) {
      env.browser.location = new URL(url);
      assert.equal(
        isPublicationAdvertisingLocation(env.browser.location),
        false,
      );
      trackMetaFirstPublication("another-account");
    }
    assert.equal(
      env.calls.filter((args) => String(args[0]).startsWith("track")).length,
      1,
    );
  } finally {
    env.restore();
  }
});
