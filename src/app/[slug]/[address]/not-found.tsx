import { headers } from "next/headers";
import { UnavailablePage } from "@/components/unavailable-page";
import { isDescriptivePropertyKey } from "@/lib/property-url";
import { unavailablePropertyTitle } from "@/lib/published-property";

export default async function NotFound() {
  const key = (await headers()).get("x-property-404-slug") ?? "";
  const title = isDescriptivePropertyKey(key)
    ? await unavailablePropertyTitle(key)
    : undefined;
  return <UnavailablePage title={title} />;
}
