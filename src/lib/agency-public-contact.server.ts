import "server-only";
import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import { isAgencyPublicSlug } from "./agency-public-page";
import { whatsappPhoneNumber } from "./whatsapp";

// The public agency RPC intentionally omits private account identifiers. Resolve
// only its owner's contact phone here; never serialize the service client or profile.
export const publicAgencyWhatsAppNumber = cache(async (slug: string) => {
  if (!isAgencyPublicSlug(slug)) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          cache: "no-store",
          signal: AbortSignal.any([
            AbortSignal.timeout(5000),
            ...(init?.signal ? [init.signal] : []),
          ]),
        }),
    },
  });
  try {
    const agency = await db
      .from("white_label_agencies")
      .select("owner_id")
      .eq("public_slug", slug)
      .eq("active", true)
      .maybeSingle();
    if (agency.error || !agency.data) return null;
    const [profile, cleanup] = await Promise.all([
      db
        .from("profiles")
        .select("phone")
        .eq("id", agency.data.owner_id)
        .maybeSingle(),
      db
        .from("account_cleanup_jobs")
        .select("target_id")
        .eq("kind", "account")
        .eq("owner_id", agency.data.owner_id)
        .limit(1)
        .maybeSingle(),
    ]);
    if (profile.error || cleanup.error || cleanup.data) return null;
    return typeof profile.data?.phone === "string"
      ? whatsappPhoneNumber(profile.data.phone)
      : null;
  } catch {
    // Missing contact details must not prevent visitors from browsing properties.
    return null;
  }
});
