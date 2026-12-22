"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { isAdvertisingLocation } from "@/lib/advertising-location";
import { syncMetaPixelLocation, trackMetaPageView } from "@/lib/meta-pixel";

export function MetaPixelTracking() {
  const pathname = usePathname();
  const query = useSearchParams().toString();

  useEffect(() => {
    const permitted = isAdvertisingLocation(new URL(window.location.href));
    syncMetaPixelLocation(permitted);
    if (permitted) trackMetaPageView();
  }, [pathname, query]);

  return null;
}
