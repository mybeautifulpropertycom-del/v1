import {
  formatPrice,
  propertyVatLabel,
  type PublicProperty,
} from "@/lib/model";
import type { ReactNode } from "react";

type PriceProperty = Pick<
  PublicProperty,
  "price" | "currency" | "transaction" | "website_copy"
>;

export function PropertyVatNote({
  property,
}: {
  property: Pick<PublicProperty, "website_copy">;
}) {
  const label = propertyVatLabel(property);
  return label ? <small className="property-price-vat">{label}</small> : null;
}

export function PropertyPriceDetails({
  property,
  label,
}: {
  property: Pick<PublicProperty, "website_copy">;
  label: ReactNode;
}) {
  return (
    <span className="property-price-details">
      <PropertyVatNote property={property} />
      <span className="property-price-caption">{label}</span>
    </span>
  );
}

export function PropertyPrice({ property }: { property: PriceProperty }) {
  return (
    <span className="property-price-display">
      <span>{formatPrice(property)}</span>
      <PropertyVatNote property={property} />
    </span>
  );
}
