"use client";

import { createContext, useContext, type ReactNode } from "react";
import {
  trackPropertyContact,
  type PropertyContactAction,
} from "@/lib/google-ads";

const PropertyContactConversions = createContext<
  (action: PropertyContactAction) => void
>(() => {});

export function PublicPropertyContactConversions({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <PropertyContactConversions.Provider value={trackPropertyContact}>
      {children}
    </PropertyContactConversions.Provider>
  );
}

export function usePropertyContactConversion() {
  return useContext(PropertyContactConversions);
}
