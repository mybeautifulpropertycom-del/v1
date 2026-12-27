"use client";

import { useId } from "react";
import type { Property } from "@/lib/model";
import { PriceInput } from "./price-input";

export function PropertyPriceField({
  property,
  onPriceChange,
  guideIssue,
}: {
  property: Pick<Property, "price" | "currency" | "transaction">;
  onPriceChange: (value: number) => void;
  guideIssue?: string | null;
}) {
  const id = useId();
  return (
    <div className="property-price-field">
      <label htmlFor={id}>
        Preț cu TVA inclus{property.transaction === "rent" ? " / lună" : ""}
      </label>
      <div
        className="property-price-input-group"
        data-guide-issue={guideIssue || undefined}
      >
        <PriceInput
          id={id}
          guideField="price"
          guideIssue={guideIssue}
          value={property.price}
          currency={property.currency}
          transaction={property.transaction}
          onChange={onPriceChange}
        />
      </div>
    </div>
  );
}
