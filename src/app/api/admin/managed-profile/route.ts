import {
  adminFailure,
  managedBody,
  managedOwner,
  platformAdmin,
  requireManagedResult,
} from "@/lib/platform-admin";
import { MAX_PROFILE_BIO_LENGTH, profileErrors } from "@/lib/model";
import { isProfileBioRole } from "@/lib/profile-bio";
import { BillingError, billingJson } from "@/lib/stripe-server";

export const runtime = "nodejs";

function contact(value: unknown) {
  if (!value || typeof value !== "object")
    throw new BillingError("Datele profilului sunt invalide.", 400);
  const { name, email, phone, agency, bio, profile_role, avatar_url } =
    value as Record<string, unknown>;
  if (
    typeof name !== "string" ||
    name.length > 100 ||
    typeof email !== "string" ||
    email.length > 254 ||
    typeof phone !== "string" ||
    phone.length > 30 ||
    typeof agency !== "string" ||
    agency.length > 120 ||
    typeof bio !== "string" ||
    bio.length > 1000 ||
    (profile_role != null && !isProfileBioRole(profile_role)) ||
    (avatar_url !== undefined &&
      (typeof avatar_url !== "string" || avatar_url.length > 2048))
  )
    throw new BillingError("Datele profilului sunt invalide.", 400);
  return { name, email, phone, agency, bio, profile_role, avatar_url };
}

export async function POST(request: Request) {
  try {
    const { user, admin } = await platformAdmin(request);
    const body = await managedBody(request);
    const owner = managedOwner(body?.owner, user.id);
    const fields = contact(body?.profile);
    const expected = contact(body?.expected);
    const errors = profileErrors({ ...fields, id: owner });
    if (
      fields.bio !== expected.bio &&
      fields.bio.length > MAX_PROFILE_BIO_LENGTH
    )
      errors.push(
        `Prezentarea poate avea maximum ${MAX_PROFILE_BIO_LENGTH} de caractere.`,
      );
    if (errors.length) throw new BillingError(errors.join(" "), 400);
    if (fields.avatar_url && fields.avatar_url !== expected.avatar_url) {
      const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "")}/storage/v1/object/public/agent-avatars/${owner}/`;
      if (
        !fields.avatar_url.startsWith(base) ||
        !/^[\da-f-]{36}\.webp$/i.test(fields.avatar_url.slice(base.length))
      )
        throw new BillingError("Alege o fotografie din contul selectat.", 400);
    }
    const { data: profile, error } = await admin.rpc(
      "admin_save_managed_profile",
      {
        p_actor: user.id,
        p_owner: owner,
        p_fields: fields,
        p_expected: expected,
      },
    );
    requireManagedResult(error);
    return billingJson({ profile });
  } catch (error) {
    return adminFailure(error);
  }
}
