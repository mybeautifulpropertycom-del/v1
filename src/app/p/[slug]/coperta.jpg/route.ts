import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { getPublished } from "@/lib/published-property";
import {
  propertyShareSource,
  shareImageVersion,
} from "@/lib/property-share-image";
import {
  HOME_SHARE_IMAGE,
  SHARE_IMAGE_WIDTH,
  SHARE_IMAGE_HEIGHT,
} from "@/lib/seo";

export const runtime = "nodejs";

const maxCoverBytes = 10 * 1024 * 1024;
const maxShareJpegBytes = 250 * 1024;

async function readStoragePhoto(url: URL) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  if (
    !response.ok ||
    !/^image\/(?:jpeg|png|webp)(?:;|$)/i.test(
      response.headers.get("content-type") || "",
    ) ||
    Number(response.headers.get("content-length")) > maxCoverBytes
  ) {
    await response.body?.cancel();
    throw new Error("Share photo is unavailable.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Share photo is empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxCoverBytes) {
      await reader.cancel();
      throw new Error("Share photo is too large.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function jpegResponse(image: Buffer, cacheControl: string) {
  return new Response(new Uint8Array(image), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(image.length),
      "Cache-Control": cacheControl,
    },
  });
}

export async function GET(
  request: Request,
  { params }: RouteContext<"/p/[slug]/coperta.jpg">,
) {
  const { slug } = await params;
  const data = await getPublished(slug);
  if (data?.property.status !== "published")
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });

  const source = propertyShareSource(data.property.images[0]);
  if (source) {
    try {
      const original =
        typeof source === "string"
          ? await readFile(path.join(process.cwd(), "public", source.slice(1)))
          : await readStoragePhoto(source);
      const cover = sharp(original, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(SHARE_IMAGE_WIDTH, SHARE_IMAGE_HEIGHT, { fit: "cover" })
        .flatten({ background: "#fff" });
      const cacheControl =
        new URL(request.url).searchParams.get("v") === shareImageVersion(source)
          ? "public, max-age=300, s-maxage=900"
          : "no-store";
      // Keep detailed covers within a conservative size for chat previews.
      for (const quality of [82, 64, 46, 28]) {
        const image = await cover
          .clone()
          .jpeg({ quality, mozjpeg: true })
          .toBuffer();
        if (image.length <= maxShareJpegBytes)
          return jpegResponse(image, cacheControl);
      }
    } catch {
      // A missing or corrupt cover is temporary and shouldn't cache the fallback.
    }
  }
  const fallback = await readFile(
    path.join(process.cwd(), "public", HOME_SHARE_IMAGE.slice(1)),
  );
  return jpegResponse(fallback, "no-store");
}
