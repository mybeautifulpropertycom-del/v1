"use client";

import { useId } from "react";
import type { Property } from "@/lib/model";
import { PriceInput } from "./price-input";

export function PropertyPriceField({
  property,
  vatIncluded,
  onPriceChange,
  onVatChange,
  guideIssue,
}: {
  property: Pick<Property, "price" | "currency" | "transaction">;
  vatIncluded: boolean | null;
  onPriceChange: (value: number) => void;
  onVatChange: (value: boolean | null) => void;
  guideIssue?: string | null;
}) {
  const id = useId();
  return (
    <div className="property-price-field">
      <label htmlFor={id}>
        Preț{property.transaction === "rent" ? " / lună" : ""}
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
        <div
          className="property-vat-control"
          role="group"
          aria-label="Prețul include TVA?"
          aria-describedby={`${id}-vat-help`}
          title="Opțional. Dacă TVA nu se aplică, lasă ambele căsuțe nebifate."
        >
          <span>Include TVA?</span>
          <span id={`${id}-vat-help`} className="property-vat-help">
            Dacă TVA nu se aplică, lasă ambele căsuțe nebifate. Poți debifa
            opțiunea selectată pentru a afișa doar prețul.
          </span>
          <div>
            <label>
              <input
                type="checkbox"
                checked={vatIncluded === true}
                onChange={() => onVatChange(vatIncluded === true ? null : true)}
              />
              Da
            </label>
            <label>
              <input
                type="checkbox"
                checked={vatIncluded === false}
                onChange={() =>
                  onVatChange(vatIncluded === false ? null : false)
                }
              />
              Nu
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
