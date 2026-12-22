import { PropertyWebsite } from "./property-website";
import { PublicPropertyContactConversions } from "./property-contact-conversions";
import { propertyJsonLd, serializeJsonLd } from "@/lib/seo";
import type { ComponentProps } from "react";

export function PublicPropertyPage(
  props: ComponentProps<typeof PropertyWebsite>,
) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(propertyJsonLd(props.property)),
        }}
      />
      <PublicPropertyContactConversions
        property={{
          slug: props.property.slug,
          type: props.property.type,
          transaction: props.property.transaction,
        }}
      >
        <PropertyWebsite {...props} />
      </PublicPropertyContactConversions>
    </>
  );
}
