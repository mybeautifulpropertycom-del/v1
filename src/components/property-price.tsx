import { formatPrice, type PublicProperty } from "@/lib/model";
import type { ReactNode } from "react";

type PriceProperty = Pick<PublicProperty, "price" | "currency" | "transaction">;

export function PropertyPriceDetails({ label }: { label: ReactNode }) {
  return (
    <span className="property-price-details">
      <span className="property-price-caption">{label}</span>
    </span>
  );
}

export function PropertyPrice({ property }: { property: PriceProperty }) {
  return (
    <span className="property-price-display">
      <span>{formatPrice(property)}</span>
    </span>
  );
}
