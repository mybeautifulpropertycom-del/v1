import { validAgencyInvitationProof } from "@/lib/agency-invitation-credentials";
import { serverSupabase } from "@/lib/supabase";
import {
  billingDatabase,
  billingJson,
  BillingError,
  readLimitedBody,
} from "@/lib/stripe-server";
import {
  agencyInvitationMetadataKey,
  isAgencyInvitationId,
  type AgencyInvitationPreview,
} from "@/lib/white-label";

export async function POST(request: Request) {
  try {
    let body;
    try {
      body = JSON.parse(await readLimitedBody(request, 2048));
    } catch (error) {
      if (error instanceof BillingError) throw error;
      throw new BillingError("Verifică datele contului.", 400);
    }

    const id = body?.invitationId;
    if (
      !isAgencyInvitationId(id) ||
      !validAgencyInvitationProof(id, body.proof)
    )
      throw new BillingError("Linkul invitației nu este valid.", 403);

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const password = body.password;
    if (name.length < 2 || name.length > 100)
      throw new BillingError("Adaugă numele și prenumele.", 400);
    if (
      typeof password !== "string" ||
      password.length < 8 ||
      password.length > 128
    )
      throw new BillingError("Alege o parolă de cel puțin 8 caractere.", 400);

    const db = serverSupabase(undefined, request.signal);
    if (!db) throw new Error();
    const { data: preview, error: previewError } = await db.rpc(
      "white_label_invitation_preview",
      { p_invitation: id },
    );
    if (previewError) throw previewError;
    const invitation = preview as AgencyInvitationPreview | null;
    if (!invitation)
      throw new BillingError("Invitația a expirat sau a fost retrasă.", 404);

    // The private credential was delivered to this mailbox. Create the new
    // account with its chosen password in one step, leaving existing users intact.
    const { data, error } = await billingDatabase().auth.admin.createUser({
      email: invitation.email,
      password,
      email_confirm: true,
      user_metadata: { name, [agencyInvitationMetadataKey]: id },
    });
    if (error?.code === "email_exists" || error?.code === "user_already_exists")
      throw new BillingError(
        "Există deja un cont cu această adresă de e-mail. Autentifică-te.",
        409,
      );
    if (error?.code === "weak_password")
      throw new BillingError("Alege o parolă mai puternică.", 400);
    if (error || !data.user) throw error ?? new Error();

    return billingJson({ created: true }, 201);
  } catch (error) {
    if (error instanceof BillingError)
      return billingJson({ error: error.message }, error.status);
    return billingJson({ error: "Contul nu a putut fi creat momentan." }, 503);
  }
}
