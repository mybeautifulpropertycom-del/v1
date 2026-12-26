import {
  readSitemapPage,
  readAgencySitemapPage,
  sitemapIndex,
  sitemapUnavailable,
  xmlResponse,
} from "@/lib/sitemap";
import { publicIndexing } from "@/lib/seo";

export const dynamic = "force-dynamic";
export async function GET() {
  if (!publicIndexing()) return new Response("Not found", { status: 404 });
  try {
    const [{ total }, agencies] = await Promise.all([
      readSitemapPage(0),
      readAgencySitemapPage(0),
    ]);
    return xmlResponse(sitemapIndex(total, total > 0, agencies.total));
  } catch {
    // Never tell crawlers that all published URLs disappeared during an outage.
    return sitemapUnavailable();
  }
}
