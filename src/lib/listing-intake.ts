import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  confirmationRedirect,
  legacySignupRedirect,
} from "./account-confirmation";
import { trackAccountSignup } from "./ad-conversions";
import {
  hasLandArea,
  hasUnitFloor,
  publicationErrors,
  slugify,
  type Profile,
  type Property,
} from "./model";
import { uploadPropertyPhoto } from "./photo-upload";
import {
  applyFallbackPropertyStory,
  hasWebsiteDescriptions,
} from "./property-story";
import { preparePropertyWebsite } from "./request-property-story";

export type IntakePhoto = {
  blob: Blob;
  id: string;
  uploaded?: { owner: string; url: string };
};

export function accountEmail(user: User) {
  return (user.is_anonymous ? user.new_email : user.email) ?? "";
}

export async function registerListingAccount(
  supabase: SupabaseClient,
  name: string,
  email: string,
  password: string,
) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const current = session?.user;

  if (current && accountEmail(current)) {
    if (accountEmail(current).toLowerCase() !== email)
      throw new Error(
        "În acest browser este conectat un alt cont. Reîncarcă pagina pentru a verifica sesiunea.",
      );
    return current;
  }

  if (!current) {
    const { error } = await supabase.auth.signInAnonymously({
      options: { data: { name } },
    });
    if (error?.code === "anonymous_provider_disabled") {
      const signup = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { name },
          emailRedirectTo: legacySignupRedirect(window.location.origin),
        },
      });
      if (signup.error) throw signup.error;
      if (signup.data.session || signup.data.user?.identities?.length)
        trackAccountSignup(signup.data.user!.id);
      return signup.data.session?.user ?? null;
    }
    if (error) throw error;
  }

  const { data, error } = await supabase.auth.updateUser(
    { email, password, data: { name } },
    { emailRedirectTo: confirmationRedirect(window.location.origin) },
  );
  if (error) throw error;
  trackAccountSignup(data.user.id);
  return data.user;
}

export async function readListingProfile(supabase: SupabaseClient, user: User) {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  if (error)
    throw new Error("Profilul nu a putut fi încărcat. Încearcă din nou.");
  return data as Profile;
}

export async function readIntakeListing(
  supabase: SupabaseClient,
  owner: string,
  id: string,
) {
  const { data, error } = await supabase
    .from("properties")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (error)
    throw new Error("Anunțul nu a putut fi verificat. Încearcă din nou.");
  return data as Property | null;
}

export async function saveListingProfile(
  supabase: SupabaseClient,
  profile: Profile,
  avatar?: IntakePhoto,
) {
  if (avatar && avatar.uploaded?.owner !== profile.id) {
    const path = `${profile.id}/${avatar.id}.webp`;
    const bucket = supabase.storage.from("agent-avatars");
    const { error } = await bucket.upload(path, avatar.blob, {
      contentType: "image/webp",
    });
    if (error && error.statusCode !== "409")
      throw new Error(
        "Fotografia de profil nu a putut fi încărcată. Încearcă din nou sau elimin-o.",
      );
    avatar.uploaded = {
      owner: profile.id,
      url: bucket.getPublicUrl(path).data.publicUrl,
    };
  }
  const { error } = await supabase
    .from("profiles")
    .update({
      name: profile.name,
      email: profile.email,
      phone: profile.phone,
      profile_role: profile.profile_role,
      ...(avatar?.uploaded && { avatar_url: avatar.uploaded.url }),
    })
    .eq("id", profile.id);
  if (error)
    throw new Error(
      "Datele de contact nu au putut fi salvate. Încearcă din nou.",
    );
}

export async function saveListingDraft(
  supabase: SupabaseClient,
  property: Property,
  current: Property | null,
  profile: Profile,
  photos: Map<string, IntakePhoto>,
  setProgress: (message: string) => void,
) {
  const owner = profile.id;
  const images: string[] = [];
  for (const preview of property.images) {
    const photo = photos.get(preview);
    if (!photo) throw new Error("Adaugă din nou fotografiile proprietății.");
    if (photo.uploaded?.owner !== owner) {
      setProgress(
        `Încărcăm fotografiile (${images.length + 1}/${property.images.length})…`,
      );
      const path = `${owner}/${property.id}/${photo.id}.webp`;
      await uploadPropertyPhoto(supabase, path, photo.blob, undefined, true);
      photo.uploaded = {
        owner,
        url: supabase.storage.from("property-images").getPublicUrl(path).data
          .publicUrl,
      };
    }
    images.push(photo.uploaded.url);
  }

  setProgress("Pregătim prezentarea…");
  const values = {
    ...property,
    owner_id: owner,
    // A retry starts from the intake form, whose description is still empty.
    // Keep the text already prepared on the saved draft.
    description: property.description.trim()
      ? property.description
      : current?.description || property.description,
    slug: current?.slug ?? `${slugify(property.title)}-${property.id}`,
    city: property.city?.trim() || null,
    land_area: hasLandArea(property.type) ? property.land_area : null,
    floor: hasUnitFloor(property.type) ? property.floor : null,
    total_floors: hasUnitFloor(property.type) ? property.total_floors : null,
    images,
    website_copy:
      property.website_copy || current?.website_copy
        ? { ...current?.website_copy, ...property.website_copy }
        : undefined,
    updated_at: new Date().toISOString(),
  };
  const draft = current
    ? supabase
        .from("properties")
        .update(values)
        .eq("id", property.id)
        .eq("owner_id", owner)
        .eq("status", "draft")
    : supabase.from("properties").insert(values);
  const { data, error } = await draft.select("*").single();
  if (error) throw new Error("Anunțul nu a putut fi salvat. Încearcă din nou.");

  const saved = data as Property;
  const prepared = hasWebsiteDescriptions(saved)
    ? saved
    : await preparePropertyWebsite(saved).catch(() =>
        applyFallbackPropertyStory(saved),
      );
  const errors = publicationErrors(prepared, profile);
  if (errors.length) throw new Error(errors.join(" "));
  if (prepared === saved) return saved;

  const result = await supabase
    .from("properties")
    .update({
      description: prepared.description,
      website_copy: prepared.website_copy,
      updated_at: new Date().toISOString(),
    })
    .eq("id", saved.id)
    .eq("owner_id", owner)
    .eq("status", "draft")
    .select("*")
    .single();
  if (result.error)
    throw new Error("Prezentarea nu a putut fi salvată. Încearcă din nou.");
  return result.data as Property;
}
