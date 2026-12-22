"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import {
  trackPropertyContact,
  type PropertyContactAction,
} from "@/lib/ad-conversions";

import { registerMetaProperty } from "@/lib/meta-pixel";

const PropertyContactConversions = createContext<
  (action: PropertyContactAction) => void
>(() => {});

export function PublicPropertyContactConversions({
  children,
  property,
}: {
  children: ReactNode;
  property: { slug: string; type: string; transaction: string };
}) {
  useEffect(
    () => registerMetaProperty(property),
    [property.slug, property.type, property.transaction],
  );
  return (
    <PropertyContactConversions.Provider value={trackPropertyContact}>
      {children}
    </PropertyContactConversions.Provider>
  );
}

export function usePropertyContactConversion() {
  return useContext(PropertyContactConversions);
}
