import { NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase";
import {
  propertyStorySource,
  hasWebsiteDescriptions,
  propertyStory,
} from "@/lib/property-story";
import {
  approvedStoryImages,
  generatePropertyIntroduction,
  generatePropertyStory,
} from "@/lib/property-story-generator";
import type { Property } from "@/lib/model";
import { PropertyStoryError } from "@/lib/property-story-error";
import { platformAdmin } from "@/lib/platform-admin";
import { BillingError, UUID } from "@/lib/stripe-server";

export const maxDuration = 60;
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const reference = crypto.randomUUID();
  const deadline = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(55000),
  ]);
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ") || authorization.length > 10000)
    return json(
      { error: "Autentifică-te pentru a pregăti textele proprietății." },
      401,
    );
  const token = authorization.slice(7);
  const supabase = serverSupabase(token, deadline);
  if (!supabase)
    return json(
      {
        error:
          "Redactarea pe baza fotografiilor este disponibilă într-un cont de agent conectat.",
      },
      503,
    );
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token);
    if (deadline.aborted) throw new PropertyStoryError("AI_TIMEOUT", 504);
    if (authError?.name === "AuthRetryableFetchError")
      throw new PropertyStoryError("AI_UNAVAILABLE", 503);
    if (authError || !user)
      return json({ error: "Autentifică-te din nou." }, 401);
    const reader = request.body?.getReader();
    let body = "";
    if (reader) {
      const decoder = new TextDecoder();
      let size = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 1024) {
          await reader.cancel();
          return json({ error: "Invalid story request." }, 413);
        }
        body += decoder.decode(chunk.value, { stream: true });
      }
      body += decoder.decode();
    }
    let id: unknown;
    let section: unknown;
    let owner: unknown;
    try {
      const parsed = JSON.parse(body);
      id = parsed?.propertyId;
      section = parsed?.section;
      owner = parsed?.ownerId;
    } catch {
      return json({ error: "Alege o proprietate salvată." }, 400);
    }
    if (
      typeof id !== "string" ||
      !UUID.test(id) ||
      (owner !== undefined &&
        (typeof owner !== "string" || !UUID.test(owner))) ||
      (section !== undefined && section !== "introduction")
    )
      return json({ error: "Alege o proprietate salvată." }, 400);
    const listingDb = owner ? (await platformAdmin(request)).admin : supabase;
    const { data, error } = await listingDb
      .from("properties")
      .select("*")
      .eq("id", id)
      .eq("owner_id", owner ?? user.id)
      .single();
    if (deadline.aborted) throw new PropertyStoryError("AI_TIMEOUT", 504);
    if (error && !error.code)
      throw new PropertyStoryError("AI_UNAVAILABLE", 503);
    if (error || !data)
      return json(
        { error: "Proprietatea nu este disponibilă în contul tău." },
        404,
      );
    const property = data as Property;
    // Ordinary saves and repeated requests reuse reviewed copy, without spending
    // a generation reservation or depending on the AI service being configured.
    if (!section && hasWebsiteDescriptions(property)) {
      const { storyBody, ...content } = propertyStory(property);
      return json({
        draft: { description: storyBody, content },
        source: propertyStorySource(property),
      });
    }
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey)
      return json(
        {
          error:
            "Descrierile automate nu sunt încă activate. Detaliile proprietății sunt salvate. Contactează asistența.",
          code: "AI_NOT_CONFIGURED",
        },
        503,
      );
    // Facts and photo URLs always come from the saved listing for the verified account.
    const images = approvedStoryImages(
      property,
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
    );
    if (!images)
      return json(
        {
          error:
            "Încarcă și salvează fotografiile proprietății înainte de a pregăti textele.",
        },
        400,
      );
    const { data: reservation, error: reservationError } = owner
      ? await supabase.rpc("reserve_managed_property_story", {
          property_id: property.id,
          property_owner: owner,
        })
      : await supabase.rpc("reserve_property_story", {
          property_id: property.id,
        });
    if (deadline.aborted) throw new PropertyStoryError("AI_TIMEOUT", 504);
    if (reservationError)
      return json(
        {
          error:
            "Redactarea pe baza fotografiilor nu este complet configurată. Poți edita proprietatea manual.",
        },
        503,
      );
    if (reservation !== "reserved")
      return json(
        {
          error:
            reservation === "daily_limit"
              ? "Ai atins limita de 20 de generări pentru astăzi. Încearcă din nou mâine."
              : "Așteaptă un minut înainte de o nouă generare.",
        },
        429,
      );
    const options = {
      apiKey,
      model: process.env.OPENAI_PROPERTY_MODEL?.trim() || "gpt-4.1-mini",
      signal: deadline,
    };
    // Generating never writes to a listing or publishes it.
    const source = propertyStorySource(property);
    if (section === "introduction") {
      const introBody = await generatePropertyIntroduction(property, options);
      return json({ introBody, source });
    }
    const draft = await generatePropertyStory(property, images, options);
    return json({ draft, source });
  } catch (error) {
    if (error instanceof BillingError)
      return json({ error: error.message }, error.status);
    const failure =
      error instanceof PropertyStoryError
        ? error
        : new PropertyStoryError(
            deadline.aborted ? "AI_TIMEOUT" : "AI_UNAVAILABLE",
            deadline.aborted ? 504 : 502,
          );
    // Safe diagnostics for Vercel logs: never log keys, tokens, provider messages,
    // listing text, image URLs, or generated copy.
    console.warn(
      JSON.stringify({
        event: "property_story_failed",
        reference,
        code: failure.code,
        providerStatus: failure.providerStatus,
        outputDiagnostic: failure.outputDiagnostic,
      }),
    );
    return json(
      { error: failure.message, code: failure.code, reference },
      failure.status,
    );
  }
}
