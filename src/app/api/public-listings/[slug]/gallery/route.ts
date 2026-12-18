import { NextResponse } from "next/server";
import { legacyPropertySlug } from "@/lib/property-url";
import { serverSupabase } from "@/lib/supabase";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Reuse the public-page RPC: drafts, withdrawn listings and private account data
// must never be exposed by the map. Only return the published photo URLs.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  if (!legacyPropertySlug.test(slug)) return json({ images: [] }, 404);
  const db = serverSupabase(
    undefined,
    AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
  );
  if (!db) return json({ images: [] }, 503);
  try {
    const { data, error } = await db.rpc("get_public_property", {
      property_slug: slug,
    });
    if (error) return json({ images: [] }, 503);
    if (!data?.property) return json({ images: [] }, 404);
    const images = Array.isArray(data.property.images)
      ? [
          ...new Set(
            data.property.images.filter(
              (url: unknown) => typeof url === "string" && url.length > 0,
            ),
          ),
        ].slice(0, 40)
      : [];
    return json({ images });
  } catch {
    return json({ images: [] }, 503);
  }
}
