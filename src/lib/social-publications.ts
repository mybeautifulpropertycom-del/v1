// Server workers only. A successful webhook acknowledgement is not proof of a social post.
import { createClient } from "@supabase/supabase-js";
import {
  propertyGroupPost,
  propertyShareLinks,
  type PropertyPostContact,
} from "./property-sharing";
import { type PublicProperty } from "./model";

export type SocialPublicationPayload = {
  event_id: string;
  event_type: "property.published";
  is_test: false;
  property_id: string;
  property_url: string;
  post_text: string;
  post_text_json: string;
  image_count: number;
  images: { url: string; position: number; caption: string }[];
};

function inspectSocialPublicationConfiguration(
  env: Partial<NodeJS.ProcessEnv>,
) {
  // Only names leave this function on failure, never values or URL parse errors.
  const issues: string[] = [];
  if (env.SOCIAL_AUTOPUBLISH_ENABLED !== "true")
    issues.push("SOCIAL_AUTOPUBLISH_ENABLED");
  const apiKey = env.MAKE_SOCIAL_WEBHOOK_API_KEY?.trim();
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiKey || !/^[\x21-\x7e]{1,512}$/.test(apiKey))
    issues.push("MAKE_SOCIAL_WEBHOOK_API_KEY");
  if (!serviceKey) issues.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl?.trim()) issues.push("NEXT_PUBLIC_SUPABASE_URL");
  const hook = URL.parse(env.MAKE_SOCIAL_WEBHOOK_URL || "");
  if (
    !hook ||
    hook.protocol !== "https:" ||
    !/^hook\.[a-z0-9-]+\.make\.com$/.test(hook.hostname) ||
    hook.port ||
    hook.username ||
    hook.password ||
    hook.search ||
    hook.hash ||
    !/^\/[A-Za-z0-9_-]{16,128}$/.test(hook.pathname)
  )
    issues.push("MAKE_SOCIAL_WEBHOOK_URL");
  const site = URL.parse(env.NEXT_PUBLIC_SITE_URL || "");
  if (
    !site ||
    site.origin !== "https://urmatoarea-proprietate.ro" ||
    site.pathname !== "/" ||
    site.username ||
    site.password ||
    site.search ||
    site.hash
  )
    issues.push("NEXT_PUBLIC_SITE_URL");
  if (issues.length || !apiKey || !serviceKey || !supabaseUrl || !hook || !site)
    return { config: null, issues };
  return {
    config: {
      apiKey,
      serviceKey,
      supabaseUrl,
      webhookUrl: hook.href,
      siteOrigin: site.origin,
    },
    issues,
  };
}

export function socialPublicationConfiguration(
  env: Partial<NodeJS.ProcessEnv> = process.env,
) {
  return inspectSocialPublicationConfiguration(env).config;
}

export function socialPublicationPayload(
  eventId: string,
  property: PublicProperty,
  contact: PropertyPostContact,
): SocialPublicationPayload {
  const links = propertyShareLinks(property);
  if (!links || property.images.length < 1 || property.images.length > 40)
    throw new Error("Property is not ready for social publication.");
  const images = property.images.map((value, index) => {
    const image = new URL(value);
    if (
      image.protocol !== "https:" ||
      image.username ||
      image.password ||
      image.port
    )
      throw new Error("Property image is not public HTTPS.");
    return { url: image.href, position: index + 1, caption: "" };
  });
  const introduction = property.website_copy?.description?.trim() || "";
  const text = propertyGroupPost(property, introduction, contact);
  return {
    event_id: eventId,
    event_type: "property.published",
    is_test: false,
    property_id: property.id,
    property_url: links.url,
    post_text: text,
    post_text_json: JSON.stringify(text),
    image_count: images.length,
    // Facebook receives every photo. The verified Make branch limits LinkedIn to 20.
    images,
  };
}

type Job = {
  id: string;
  property_id: string;
  lease_token: string;
  payload: SocialPublicationPayload | null;
};
type Options = { env?: Partial<NodeJS.ProcessEnv>; fetcher?: typeof fetch };
export async function runSocialPublicationWorker(options: Options = {}) {
  const { config, issues } = inspectSocialPublicationConfiguration(
    options.env || process.env,
  );
  if (!config)
    return {
      configured: false,
      processed: 0,
      accepted: 0,
      configuration_issues: issues,
    };
  const fetcher = options.fetcher || fetch;
  const db = createClient(config.supabaseUrl, config.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) =>
        fetcher(input, { ...init, signal: AbortSignal.timeout(8000) }),
    },
  });
  const { data, error } = await db.rpc("claim_social_publications", {
    batch_size: 2,
  });
  if (error) throw new Error("Social publication queue unavailable.");
  const jobs = (data || []) as Job[];
  const results = await Promise.all(
    jobs.map(async (job) => {
      const finish = async (outcome: string, failure: string | null = null) => {
        const saved = await db.rpc("finish_social_publication_delivery", {
          job_id: job.id,
          job_lease: job.lease_token,
          outcome,
          failure_code: failure,
        });
        if (saved.error || saved.data !== true)
          console.warn(
            JSON.stringify({
              event: "social_publication_acknowledgement_failed",
            }),
          );
        return !saved.error && saved.data === true;
      };
      let payload = job.payload;
      try {
        const { data: property, error: propertyError } = await db
          .from("properties")
          .select(
            "id,slug,address_slug,title,description,location,type,transaction,price,currency,area,area_unit,bedrooms,bathrooms,amenities,images,status,template,website_copy,owner_id",
          )
          .eq("id", job.property_id)
          .maybeSingle();
        if (propertyError) {
          await finish("queued", "property_read_failed");
          return false;
        }
        if (!property || property.status !== "published") {
          await finish("skipped", "property_unavailable");
          return false;
        }
        if (!payload) {
          const { data: profile, error: profileError } = await db
            .from("profiles")
            .select("name,agency,phone")
            .eq("id", property.owner_id)
            .maybeSingle();
          if (profileError) {
            await finish("queued", "contact_read_failed");
            return false;
          }
          if (!profile) {
            await finish("skipped", "contact_unavailable");
            return false;
          }
          payload = socialPublicationPayload(
            job.id,
            property as PublicProperty,
            profile,
          );
        }
        if (new URL(payload.property_url).origin !== config.siteOrigin) {
          await finish("skipped", "site_origin_mismatch");
          return false;
        }
      } catch {
        await finish("skipped", "invalid_publication_content");
        return false;
      }
      const started = await db.rpc("begin_social_publication_delivery", {
        job_id: job.id,
        job_lease: job.lease_token,
        delivery_payload: payload,
      });
      // Never call Make without the durable, exclusive sending marker.
      if (started.error || !started.data) return false;
      const frozen = started.data as SocialPublicationPayload;
      try {
        const response = await fetcher(config.webhookUrl, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(8000),
          headers: {
            "Content-Type": "application/json",
            "x-make-apikey": config.apiKey,
          },
          body: JSON.stringify(frozen),
        });
        // The configured Make custom webhook responds with the literal Accepted.
        if (
          response.status === 200 &&
          (await response.text()).trim() === "Accepted"
        )
          return await finish("accepted");
        const rejected =
          response.status >= 400 &&
          response.status < 500 &&
          response.status !== 408;
        await finish(
          rejected ? "rejected" : "uncertain",
          `make_http_${response.status}`,
        );
      } catch {
        // A timeout can follow a successful enqueue. Do not retry and duplicate posts.
        await finish("uncertain", "make_delivery_uncertain");
      }
      return false;
    }),
  );
  return {
    configured: true,
    processed: jobs.length,
    accepted: results.filter(Boolean).length,
  };
}

export async function wakeSocialPublicationWorker() {
  try {
    return await runSocialPublicationWorker();
  } catch {
    console.warn(JSON.stringify({ event: "social_publication_worker_failed" }));
  }
}
