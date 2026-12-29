import {
  emailAddressPattern,
  leadEmailConfiguration,
  sendLeadEmail,
} from "@/lib/lead-notifications";
import { agencyInvitationEmailPayload } from "@/lib/agency-invitation-emails";
import { agencyInvitationProof } from "@/lib/agency-invitation-credentials";
import {
  billingJson,
  billingUser,
  BillingError,
  readLimitedBody,
  UUID,
} from "@/lib/stripe-server";
import {
  agencyInvitationUrl,
  type AgencyAccess,
  type AgencyTeam,
} from "@/lib/white-label";
import { managedOwner } from "@/lib/platform-admin";

export async function POST(request: Request) {
  try {
    const { db, user } = await billingUser(request);
    const raw = await readLimitedBody(request, 1024);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new BillingError("Verifică datele invitației.", 400);
    }

    const email =
      typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const invitationId = body?.invitationId;
    const requestId = body?.requestId;
    const owner =
      body?.owner === undefined ? undefined : managedOwner(body.owner, user.id);
    const agencyRequest = (
      method: "white_label_access" | "white_label_manage" | "white_label_team",
      params?: Record<string, unknown>,
    ) =>
      owner
        ? db.rpc("admin_white_label_workspace", {
            p_owner: owner,
            p_method: method,
            p_params: params ?? {},
          })
        : db.rpc(method, params);
    if (
      typeof requestId !== "string" ||
      !UUID.test(requestId) ||
      (invitationId
        ? email || typeof invitationId !== "string" || !UUID.test(invitationId)
        : email.length > 254 || !emailAddressPattern.test(email))
    )
      throw new BillingError("Verifică datele invitației.", 400);

    const { data: access, error: accessError } =
      await agencyRequest("white_label_access");
    if (accessError?.code === "42501")
      throw new BillingError("Este necesar accesul de administrator.", 403);
    if (accessError)
      throw new BillingError("Accesul la agenție nu a putut fi verificat.");
    const agency = (access as AgencyAccess | null)?.agency;
    if (agency?.role !== "manager")
      throw new BillingError(
        "Doar administratorul agenției poate trimite invitații.",
        403,
      );
    if (user.is_anonymous || !user.email_confirmed_at)
      throw new BillingError(
        "Confirmă adresa de e-mail a contului înainte de a trimite invitații.",
        403,
      );

    if (!invitationId) {
      const { error } = await agencyRequest("white_label_manage", {
        p_action: "invite",
        p_email: email,
      });
      if (error?.code === "23505")
        throw new BillingError(
          "Agentul face deja parte din această echipă.",
          409,
        );
      if (error?.code === "22023")
        throw new BillingError("Alege o adresă validă pentru agent.", 400);
      if (error?.code === "42501")
        throw new BillingError(
          "Accesul White Label al agenției nu mai este activ.",
          403,
        );
      if (error)
        throw new BillingError("Invitația nu a putut fi înregistrată.");
    }

    const { data: team, error: teamError } =
      await agencyRequest("white_label_team");
    if (teamError && invitationId)
      throw new BillingError("Invitația nu a putut fi verificată.");
    if (teamError)
      return billingJson({
        saved: true,
        emailed: false,
        error:
          "Invitația este salvată. Reîncarcă lista și încearcă din nou trimiterea.",
      });
    const invitation = (team as AgencyTeam | null)?.invitations.find((item) =>
      invitationId ? item.id === invitationId : item.email === email,
    );
    if (!invitation || !(Date.parse(invitation.expires_at) > Date.now()))
      throw new BillingError(
        "Invitația nu mai este activă. Creează o invitație nouă.",
        404,
      );

    const config = leadEmailConfiguration();
    if (!config)
      return billingJson({
        saved: true,
        emailed: false,
        error:
          "Invitația este salvată. Trimiterea prin e-mail este momentan indisponibilă. Poți reîncerca trimiterea din listă.",
      });

    const agencyName = agency.name.replace(/[\r\n]/g, " ");
    const link = agencyInvitationUrl(
      config.siteOrigin,
      invitation.id,
      agencyInvitationProof(invitation.id),
    );
    const delivery = await sendLeadEmail(
      config.apiKey,
      `agency-invite-${invitation.id}-${requestId}`,
      agencyInvitationEmailPayload({
        agencyName,
        link,
        siteOrigin: config.siteOrigin,
        recipient: invitation.email,
        senderEmail: config.senderEmail,
      }),
      fetch,
    );
    if (!delivery.providerId) {
      console.warn(
        JSON.stringify({
          event: "agency_invitation_email_failed",
          reason: delivery.failure,
        }),
      );
      return billingJson({
        saved: true,
        emailed: false,
        error:
          "Invitația este salvată. Trimiterea e-mailului a eșuat. Poți reîncerca din listă.",
      });
    }
    return billingJson({ saved: true, emailed: true });
  } catch (error) {
    if (error instanceof BillingError)
      return billingJson({ error: error.message }, error.status);
    return billingJson(
      { error: "Invitația nu a putut fi procesată momentan." },
      503,
    );
  }
}
