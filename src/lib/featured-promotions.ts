import type { Property } from "./model";
import { listingKinds, type ListingKind } from "./property-discovery";

export const FEATURED_AMOUNT = 9500;
export const FEATURED_CAPACITY = 5;
export const FEATURED_HOURS = 24;
export const FEATURED_APPLICATION = "up_featured_listing";
export type FeaturedProperty = Pick<
  Property,
  | "id"
  | "title"
  | "location"
  | "price"
  | "currency"
  | "transaction"
  | "type"
  | "images"
  | "status"
>;
export type FeaturedSegment = {
  key: string;
  city: string;
  city_slug: string;
  kind: Exclude<ListingKind, "toate">;
  offer: "sale" | "rent";
  currency: "EUR" | "RON" | "USD";
  min: number;
  max: number | null;
};
export type FeaturedOrder = {
  id: string;
  property_id: string | null;
  owner_id: string | null;
  payer_id: string | null;
  source: "paid" | "admin";
  livemode: boolean;
  amount: number;
  currency: "ron";
  state:
    | "pending"
    | "active"
    | "ended"
    | "cancelled"
    | "stopped"
    | "refunded"
    | "disputed"
    | "unfulfilled";
  segment_key: string;
  segment: FeaturedSegment;
  payment_intent_id: string | null;
  property_snapshot: FeaturedProperty;
  reserved_until: string;
  creation_until: string;
  created_at: string;
  starts_at: string | null;
  ends_at: string | null;
  last_event_created: number;
  refunded_amount: number;
};
export type FeaturedQuote = {
  serverNow: string;
  property: FeaturedProperty;
  segment: FeaturedSegment | null;
  occupied: number;
  nextAvailableAt: string | null;
  isAdmin: boolean;
  active: { id: string; endsAt: string; source: "paid" | "admin" } | null;
  pending: { id: string; reservedUntil: string } | null;
  enabled: boolean;
  mode: "live" | "test" | "off";
};
export type FeaturedPayment = {
  orderId: string;
  clientSecret: string;
  publishableKey: string;
  billingDetails: { name: string; email: string; phone: string };
  returnUrl: string;
};
export function featuredSegmentLabel(segment: FeaturedSegment) {
  const amount = new Intl.NumberFormat("ro-RO");
  const price =
    segment.max == null
      ? `${amount.format(segment.min)}+ ${segment.currency}`
      : `${amount.format(segment.min)}–${amount.format(segment.max)} ${segment.currency}`;
  return `${segment.city} · ${listingKinds[segment.kind]} ${segment.offer === "sale" ? "de vânzare" : "de închiriat"} · ${price}`;
}
export function featuredCountdown(endsAt: string, serverNow: number) {
  const seconds = Math.max(
    0,
    Math.ceil((Date.parse(endsAt) - serverNow) / 1000),
  );
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}
