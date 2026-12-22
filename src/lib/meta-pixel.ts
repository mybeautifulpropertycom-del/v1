import {
  canUseAdvertising,
  readAdvertisingConsent,
} from "./advertising-consent";
import { PLATFORM_DOMAIN } from "./platform-brand";
import type { PropertyContactAction } from "./google-ads";

export const META_PIXEL_ID = "1097658359994158";
const scriptId = "platform-meta-pixel";
const oncePrefix = "mbp:meta:completed:";
type MetaCommand = unknown[];
type MetaPixel = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: MetaCommand[];
  push?: MetaPixel;
  loaded?: boolean;
  version?: string;
};
type PropertyContent = { slug: string; type: string; transaction: string };
type MetaState = {
  initialized: boolean;
  granted: boolean;
  lastPage: string | null;
  lastContent: string | null;
  completed: Set<string>;
};
type MetaWindow = Window & {
  fbq?: MetaPixel;
  _fbq?: MetaPixel;
  mbpMeta?: MetaState;
  gtag?: (...args: unknown[]) => void;
};
let content: (PropertyContent & { path: string }) | null = null;

function state() {
  const browser = window as MetaWindow;
  return (browser.mbpMeta ??= {
    initialized: false,
    granted: false,
    lastPage: null,
    lastContent: null,
    completed: new Set(),
  });
}

function clearAdvertisingCookies() {
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0].trim();
    if (!/^_fb[pc]$|^_gcl_/.test(name)) continue;
    for (const domain of [
      "",
      `; Domain=${PLATFORM_DOMAIN}`,
      `; Domain=.${PLATFORM_DOMAIN}`,
    ])
      document.cookie = `${name}=; Path=/; Max-Age=0; Secure; SameSite=Lax${domain}`;
  }
  try {
    for (const key of Object.keys(window.localStorage))
      if (key.startsWith(oncePrefix)) window.localStorage.removeItem(key);
  } catch {
    /* Revocation must also work without storage access. */
  }
}

export function syncAdvertisingPermission(granted: boolean) {
  if (
    typeof window === "undefined" ||
    window.location.hostname !== PLATFORM_DOMAIN
  )
    return;
  const browser = window as MetaWindow;
  const runtime = state();
  if (!granted) {
    if (browser.fbq && runtime.initialized) {
      // Do not flush buffered events if consent was withdrawn before the SDK loaded.
      if (!browser.fbq.callMethod && browser.fbq.queue) {
        browser.fbq.queue = browser.fbq.queue.filter(
          (args) => !String(args[0]).startsWith("track"),
        );
      }
      browser.fbq("consent", "revoke");
    }
    if (readAdvertisingConsent()?.marketing !== true) {
      clearAdvertisingCookies();
      runtime.completed.clear();
    }
    runtime.granted = false;
    runtime.lastPage = null;
    runtime.lastContent = null;
  }
  // Reuse the site's existing Google Consent Mode configuration.
  const permission = granted ? "granted" : "denied";
  try {
    browser.gtag?.("consent", "update", {
      ad_storage: permission,
      ad_user_data: permission,
      ad_personalization: permission,
    });
  } catch {
    /* Advertising must never interrupt the website. */
  }
}

function ensureMetaPixel() {
  if (!canUseAdvertising()) return false;
  const browser = window as MetaWindow;
  const runtime = state();
  try {
    if (!browser.fbq) {
      const pixel = ((...args: unknown[]) => {
        if (pixel.callMethod) pixel.callMethod.apply(pixel, args);
        else pixel.queue.push(args);
      }) as MetaPixel;
      pixel.queue = [];
      pixel.push = pixel;
      pixel.loaded = true;
      pixel.version = "2.0";
      browser.fbq = pixel;
      browser._fbq ??= pixel;
    }
    if (!runtime.granted) {
      browser.fbq("consent", "grant");
      runtime.granted = true;
    }
    if (!runtime.initialized) {
      // Explicit events only: no automatic form scanning or advanced matching.
      browser.fbq("set", "autoConfig", false, META_PIXEL_ID);
      browser.fbq("init", META_PIXEL_ID);
      runtime.initialized = true;
    }
    if (
      !browser.fbq.callMethod &&
      !document.getElementById(scriptId) &&
      !document.querySelector(
        'script[src^="https://connect.facebook.net/"][src$="/fbevents.js"]',
      )
    ) {
      const script = document.createElement("script");
      script.id = scriptId;
      script.async = true;
      script.src = "https://connect.facebook.net/en_US/fbevents.js";
      document.head.appendChild(script);
    }
    return true;
  } catch {
    return false;
  }
}

function sendMetaEvent(
  name: string,
  parameters: Record<string, string | boolean> = {},
  custom = false,
) {
  if (!ensureMetaPixel()) return false;
  try {
    const id =
      window.crypto?.randomUUID?.() ??
      `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    (window as MetaWindow).fbq?.(
      custom ? "trackSingleCustom" : "trackSingle",
      META_PIXEL_ID,
      name,
      parameters,
      { eventID: id },
    );
    return true;
  } catch {
    return false;
  }
}

function pageKey() {
  return window.location.pathname + window.location.search;
}
function trackCurrentProperty() {
  if (
    !content ||
    content.path !== window.location.pathname ||
    !canUseAdvertising()
  )
    return;
  const runtime = state();
  const key = `${pageKey()}:${content.slug}`;
  if (runtime.lastPage !== pageKey() || runtime.lastContent === key) return;
  if (
    sendMetaEvent("ViewContent", {
      audience: "property_seeker",
      property_id: content.slug,
      property_type: content.type,
      transaction: content.transaction,
    })
  )
    runtime.lastContent = key;
}

export function trackMetaPageView() {
  if (!canUseAdvertising()) return;
  const runtime = state();
  if (runtime.lastPage !== pageKey()) {
    const audience =
      /^\/(?:inregistrare|adauga-anunt|agentie-imobiliara|panou)(?:\/|$)/.test(
        window.location.pathname,
      )
        ? "publisher"
        : "visitor";
    if (!sendMetaEvent("PageView", { audience })) return;
    runtime.lastPage = pageKey();
    runtime.lastContent = null;
  }
  trackCurrentProperty();
}

export function registerMetaProperty(property: PropertyContent) {
  const current = { ...property, path: window.location.pathname };
  content = current;
  trackCurrentProperty();
  return () => {
    if (content === current) content = null;
  };
}

export function trackMetaSearch(propertyType: string, transaction: string) {
  sendMetaEvent("Search", {
    audience: "property_seeker",
    property_type: propertyType,
    transaction,
  });
}

export function trackMetaPropertyContact(action: PropertyContactAction) {
  const lead = action === "inquiry" || action === "viewing";
  sendMetaEvent(lead ? "Lead" : "Contact", {
    audience: "property_seeker",
    contact_method: action,
  });
}

function trackOnce(
  name: string,
  accountId: string,
  parameters: Record<string, string>,
  custom = false,
) {
  if (!canUseAdvertising()) return;
  const key = oncePrefix + name + ":" + accountId;
  const runtime = state();
  if (runtime.completed.has(key)) return;
  try {
    if (window.localStorage.getItem(key)) return;
  } catch {
    /* Use in-memory deduplication. */
  }
  if (sendMetaEvent(name, parameters, custom)) {
    runtime.completed.add(key);
    // The account ID stays in first-party storage; it is never an event parameter.
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      /* Best effort. */
    }
  }
}

export function trackMetaSignup(
  accountId: string,
  registrationType: "individual" | "agency" | "agency_agent" = "individual",
) {
  trackOnce("CompleteRegistration", accountId, {
    audience: "publisher",
    registration_type: registrationType,
  });
}
export function trackMetaFirstPublication(accountId: string) {
  trackOnce(
    "FirstListingPublished",
    accountId,
    { audience: "publisher" },
    true,
  );
}
