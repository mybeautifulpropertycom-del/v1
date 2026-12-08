import type { SupabaseClient } from "@supabase/supabase-js";

/** Upload with real browser transfer progress; storage RLS still checks the agent's JWT. */
export async function uploadPropertyPhoto(
  supabase: SupabaseClient,
  path: string,
  blob: Blob,
  onProgress?: (fraction: number) => void,
  acceptExisting = false,
): Promise<void> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session)
    throw new Error("Autentifică-te din nou pentru a încărca fotografiile.");
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const url = `${origin.replace(/\/$/, "")}/storage/v1/object/property-images/${path}`;
  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fail = () =>
      reject(
        new Error(
          "Fotografia nu a putut fi încărcată. Verifică conexiunea și încearcă din nou.",
        ),
      );
    request.open("POST", url);
    request.timeout = 180000;
    request.setRequestHeader(
      "Authorization",
      `Bearer ${data.session!.access_token}`,
    );
    request.setRequestHeader(
      "apikey",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
    request.setRequestHeader("Content-Type", "image/webp");
    request.setRequestHeader("Cache-Control", "max-age=31536000");
    request.setRequestHeader("x-upsert", "false");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable)
        onProgress?.(Math.min(0.99, event.loaded / event.total));
    };
    request.onload = () => {
      if (
        (request.status >= 200 && request.status < 300) ||
        (acceptExisting && request.status === 409)
      ) {
        onProgress?.(1);
        resolve();
      } else fail();
    };
    request.onerror = request.ontimeout = request.onabort = fail;
    request.send(blob);
  });
}

export async function optimizeImage(file: File, maxSide = 2000): Promise<Blob> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Alege o imagine JPG, PNG sau WebP.");
  if (file.size > 10 * 1024 * 1024)
    throw new Error("Fiecare imagine poate avea maximum 10 MB.");
  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Browserul nu a putut procesa imaginea.");
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const quality = 86;
  const nativeWebp = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", quality / 100),
  );
  if (nativeWebp?.type === "image/webp") return nativeWebp;

  // Browsers without native WebP encoding can return PNG for the same request.
  try {
    const { default: encodeWebp } = await import("@jsquash/webp/encode.js");
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const encoded = await encodeWebp(pixels, { quality });
    return new Blob([encoded], { type: "image/webp" });
  } catch {
    throw new Error(
      "Browserul nu a putut optimiza fotografia. Încearcă din nou sau folosește un alt browser.",
    );
  }
}
