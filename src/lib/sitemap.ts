import { serverSupabase } from "./supabase";
import { publicPath } from "./model";
import { isPropertyUrlKey, legacyPropertySlug } from "./property-url";
import { publicIndexing, siteUrl } from "./seo";
import { createClient } from "@supabase/supabase-js";
import { isAgencyPublicSlug } from "./agency-public-page";

export const SITEMAP_PAGE_SIZE = 1000;
type SitemapItem = {
  slug: string;
  address_slug: string | null;
  updated_at: string;
};
export type SitemapPage = { total: number; items: SitemapItem[] };

// Used only by the server sitemap routes. The private client and owner IDs are
// never returned in XML. Uses the same restricted grant as the WhatsApp lookup.
export async function readAgencySitemapPage(
  page: number,
): Promise<{ total: number; items: string[] }> {
  if (!Number.isSafeInteger(page) || page < 0 || page > 49998)
    throw new Error("Invalid agency sitemap page");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!publicIndexing() || !url || !key) return { total: 0, items: [] };
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        }),
    },
  });
  const { data, count, error } = await db
    .from("white_label_agencies")
    .select("owner_id,public_slug", { count: "exact" })
    .eq("active", true)
    .order("public_slug", { ascending: true })
    .range(page * SITEMAP_PAGE_SIZE, (page + 1) * SITEMAP_PAGE_SIZE - 1);
  if (
    error ||
    !Array.isArray(data) ||
    !Number.isSafeInteger(count) ||
    count! < 0 ||
    data.length > SITEMAP_PAGE_SIZE
  )
    throw new Error("Public agency sitemap unavailable");
  for (const agency of data) {
    if (
      !isAgencyPublicSlug(agency.public_slug) ||
      typeof agency.owner_id !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(agency.owner_id)
    )
      throw new Error("Invalid agency sitemap data");
  }
  // Keep URLs bounded instead of putting 1,000 UUIDs in a single REST query.
  const removed = new Set<string>();
  const batches = Array.from(
    { length: Math.ceil(data.length / 100) },
    (_, index) => data.slice(index * 100, (index + 1) * 100),
  );
  await Promise.all(
    batches.map(async (batch) => {
      const cleanup = await db
        .from("account_cleanup_jobs")
        .select("owner_id")
        .eq("kind", "account")
        .in(
          "owner_id",
          batch.map((agency) => agency.owner_id),
        );
      if (cleanup.error || !Array.isArray(cleanup.data))
        throw new Error("Agency sitemap cleanup check unavailable");
      for (const account of cleanup.data) removed.add(account.owner_id);
    }),
  );
  return {
    // Count candidate pages before tombstone filtering. Empty final pages are
    // valid XML; no deleted account URL is ever published in them.
    total: count!,
    items: data
      .filter((agency) => !removed.has(agency.owner_id))
      .map((agency) => agency.public_slug),
  };
}

export async function readSitemapPage(page: number): Promise<SitemapPage> {
  if (!Number.isSafeInteger(page) || page < 0 || page > 49998)
    throw new Error("Invalid sitemap page");
  const client = serverSupabase(undefined, AbortSignal.timeout(10000));
  if (!client || !publicIndexing()) return { total: 0, items: [] };
  const { data, error } = await client.rpc("get_public_sitemap", {
    sitemap_page: page,
  });
  if (
    error ||
    !data ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    !Array.isArray(data.items)
  ) {
    throw new Error(
      "Public sitemap unavailable. Check the public sitemap migration and database connection.",
    );
  }
  if (data.items.length > SITEMAP_PAGE_SIZE)
    throw new Error("Invalid sitemap page size");
  for (const item of data.items) {
    if (
      !legacyPropertySlug.test(item.slug) ||
      (item.address_slug != null && !isPropertyUrlKey(item.address_slug)) ||
      !Number.isFinite(Date.parse(item.updated_at))
    )
      throw new Error("Invalid public sitemap data");
  }
  return data;
}

export function xmlEscape(value: string): string {
  return value.replace(
    /[<>&"']/g,
    (char) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[char]!,
  );
}

const header = '<?xml version="1.0" encoding="UTF-8"?>';
const namespace = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

export function sitemapIndex(
  total: number,
  includesDiscovery = false,
  agencyTotal = 0,
): string {
  const pages = Math.ceil(total / SITEMAP_PAGE_SIZE);
  const agencyPages = Math.ceil(agencyTotal / SITEMAP_PAGE_SIZE);
  if (pages + agencyPages + (includesDiscovery ? 2 : 1) > 50000)
    throw new Error("Sitemap index limit exceeded");
  const paths = [
    "/sitemap.xml/main.xml",
    ...(includesDiscovery ? ["/sitemap.xml/cautari.xml"] : []),
    ...Array.from(
      { length: pages },
      (_, index) => `/sitemap.xml/properties-${index + 1}.xml`,
    ),
    ...Array.from(
      { length: agencyPages },
      (_, index) => `/sitemap.xml/agencies-${index + 1}.xml`,
    ),
  ];
  return `${header}<sitemapindex ${namespace}>${paths.map((path) => `<sitemap><loc>${xmlEscape(siteUrl(path))}</loc></sitemap>`).join("")}</sitemapindex>`;
}

export function sitemapUrls(items?: SitemapItem[]): string {
  const urls = items
    ? items.map(
        (item) =>
          `<url><loc>${xmlEscape(siteUrl(publicPath(item)))}</loc><lastmod>${new Date(item.updated_at).toISOString()}</lastmod></url>`,
      )
    : [`<url><loc>${xmlEscape(siteUrl("/"))}</loc></url>`];
  return `${header}<urlset ${namespace}>${urls.join("")}</urlset>`;
}

export function discoverySitemapUrls(
  paths: string[],
  images?: ReadonlyMap<string, string>,
): string {
  const imageNamespace = images?.size
    ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'
    : "";
  return `${header}<urlset ${namespace}${imageNamespace}>${[...new Set(paths)]
    .map((path) => {
      const image = images?.get(path);
      const imageEntry = image
        ? `<image:image><image:loc>${xmlEscape(siteUrl(image))}</image:loc></image:image>`
        : "";
      return `<url><loc>${xmlEscape(siteUrl(path))}</loc>${imageEntry}</url>`;
    })
    .join("")}</urlset>`;
}

export function xmlResponse(xml: string): Response {
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function sitemapUnavailable(): Response {
  return new Response("Sitemap temporarily unavailable", {
    status: 503,
    headers: { "Retry-After": "300", "Cache-Control": "no-store" },
  });
}
