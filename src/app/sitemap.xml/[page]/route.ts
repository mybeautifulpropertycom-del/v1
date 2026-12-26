import { publicIndexing } from "@/lib/seo";
import { listingCategoryPaths } from "@/lib/discover-listings";
import {
  readSitemapPage,
  readAgencySitemapPage,
  discoverySitemapUrls,
  sitemapUrls,
  sitemapUnavailable,
  SITEMAP_PAGE_SIZE,
  xmlResponse,
} from "@/lib/sitemap";
import { agencyPublicPath } from "@/lib/agency-public-page";

export const dynamic = "force-dynamic";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ page: string }> },
) {
  const { page } = await params;
  if (!publicIndexing()) return new Response("Not found", { status: 404 });
  if (page === "main.xml") return xmlResponse(sitemapUrls());
  if (page === "cautari.xml") {
    try {
      return xmlResponse(discoverySitemapUrls(await listingCategoryPaths()));
    } catch {
      return sitemapUnavailable();
    }
  }
  const agencyMatch = /^agencies-([1-9][0-9]{0,4})\.xml$/.exec(page);
  if (agencyMatch && Number(agencyMatch[1]) <= 49999) {
    try {
      const index = Number(agencyMatch[1]) - 1;
      const result = await readAgencySitemapPage(index);
      if (index * SITEMAP_PAGE_SIZE >= result.total)
        return new Response("Not found", { status: 404 });
      return xmlResponse(
        discoverySitemapUrls(
          result.items.map((slug) => agencyPublicPath(slug)),
        ),
      );
    } catch {
      return sitemapUnavailable();
    }
  }
  const match = /^properties-([1-9][0-9]{0,4})\.xml$/.exec(page);
  if (!match || Number(match[1]) > 49999)
    return new Response("Not found", { status: 404 });
  try {
    const index = Number(match[1]) - 1;
    const result = await readSitemapPage(index);
    if (index * SITEMAP_PAGE_SIZE >= result.total)
      return new Response("Not found", { status: 404 });
    return xmlResponse(sitemapUrls(result.items));
  } catch {
    return sitemapUnavailable();
  }
}
