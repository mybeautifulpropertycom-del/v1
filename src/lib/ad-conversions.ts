import {
  trackAccountSignup as googleSignup,
  trackFirstPublication as googlePublication,
  trackPropertyContact as googleContact,
  type PropertyContactAction,
} from "./google-ads";
import {
  trackMetaSignup,
  trackMetaFirstPublication,
  trackMetaPropertyContact,
} from "./meta-pixel";
export type { PropertyContactAction } from "./google-ads";

export function trackAccountSignup(
  accountId: string,
  registrationType: "individual" | "agency" | "agency_agent" = "individual",
) {
  googleSignup(accountId);
  trackMetaSignup(accountId, registrationType);
}
export function trackFirstPublication(accountId: string) {
  googlePublication(accountId);
  trackMetaFirstPublication(accountId);
}
export function trackPropertyContact(action: PropertyContactAction) {
  googleContact(action);
  trackMetaPropertyContact(action);
}
