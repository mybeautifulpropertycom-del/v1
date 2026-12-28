import type { User } from "@supabase/supabase-js";
import { getSupabase } from "./supabase";

export type AgencyBrand = { name: string; logo_path: string | null };
export type Agency = AgencyBrand & {
  id: string;
  role: "manager" | "agent";
  public_slug?: string;
};
export type AgencyInvitation = {
  id: string;
  agency_name: string;
  expires_at: string;
};
export type AgencyAccess = {
  agency: Agency | null;
  invitations: AgencyInvitation[];
};
export type AgencyTeam = {
  members: { id: string; name: string; email: string | null }[];
  invitations: { id: string; email: string; expires_at: string }[];
  properties: {
    id: string;
    title: string;
    agent_name: string;
    status: "draft" | "published";
    public_path: string | null;
  }[];
};
export type AgencyGrant = { id: string; name: string; active: boolean };
export type AgencyInvitationPreview = {
  id: string;
  email: string;
  agency_name: string;
  existing_account: boolean;
};
export const agencyPath = "/panou/agentie";
export const managedAgencyPath = (owner: string) =>
  `/panou/cont/${owner}/agentie`;
export const agencyProfilePath = "/panou/profil";
export const agencyAgentPath = (id: string) => `${agencyPath}/agenti/${id}`;
export const agencyPropertyPath = (agent: string, id: string) =>
  `${agencyAgentPath(agent)}/proprietati/${id}`;
export const agencyPropertyPreviewPath = (agent: string, id: string) =>
  `/previzualizare/agentie/${agent}/${id}`;
export const agencyInvitationPath = "/autentificare?actiune=agentie";
export const agencyInvitationFragment = "invitatie";
export const agencyInvitationProofFragment = "acces";
export const agencyInvitationMetadataKey = "white_label_invitation_id";

export function isAgencyInvitationId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
  );
}

export function savedAgencyInvitationId(user: User | null) {
  const id = user?.user_metadata?.[agencyInvitationMetadataKey];
  return isAgencyInvitationId(id) ? id : null;
}

export function confirmedAgencyInvitation(user: User | null) {
  return user?.email_confirmed_at && !user.is_anonymous
    ? savedAgencyInvitationId(user)
    : null;
}

export function agencyInvitationUrl(origin: string, id: string, proof: string) {
  const url = new URL(agencyInvitationPath, origin);
  url.hash = new URLSearchParams({
    [agencyInvitationFragment]: id,
    [agencyInvitationProofFragment]: proof,
  }).toString();
  return url.href;
}

export async function sendAgencyInvitation(
  input: { email: string } | { invitationId: string },
  managedOwnerId?: string,
) {
  const supabase = getSupabase();
  const session = (await supabase?.auth.getSession())?.data.session;
  if (!session)
    throw new Error("Autentifică-te din nou pentru a trimite invitația.");
  const response = await fetch("/api/agency/invitations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ...input,
      requestId: crypto.randomUUID(),
      ...(managedOwnerId ? { owner: managedOwnerId } : {}),
    }),
    signal: AbortSignal.timeout(60000),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "Invitația nu a putut fi procesată.");
  return result as { saved: true; emailed: boolean; error?: string };
}

export function agencyLogoUrl(logoPath: string | null) {
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (
    !origin ||
    !logoPath ||
    !/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.webp$/.test(logoPath)
  )
    return null;
  return `${origin.replace(/\/$/, "")}/storage/v1/object/public/agent-avatars/${logoPath}`;
}

export async function whiteLabelRequest<T>(
  method:
    | "white_label_access"
    | "white_label_admin_account"
    | "white_label_team"
    | "white_label_manage"
    | "white_label_manage_property"
    | "white_label_invitation_preview"
    | "white_label_signup_ready"
    | "white_label_register"
    | "white_label_accept",
  params?: Record<string, unknown>,
  signal?: AbortSignal,
  managedOwnerId?: string,
): Promise<T> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Conectează-te pentru a accesa agenția.");
  const request = managedOwnerId
    ? supabase.rpc("admin_white_label_workspace", {
        p_owner: managedOwnerId,
        p_method: method,
        p_params: params ?? {},
      })
    : supabase.rpc(method, params);
  const { data, error } = await (signal
    ? request.abortSignal(signal)
    : request);
  if (error) {
    const messages: Record<string, string> = {
      PGRST202: managedOwnerId
        ? "Aplică actualizarea Supabase pentru accesul de Administrator la White Label."
        : "Funcția White Label va fi disponibilă după actualizarea Supabase.",
      "42501": "Contul tău nu are acces la această acțiune.",
      P0404: "Contul sau invitația nu mai este disponibilă.",
      P0423: "Accesul White Label al agenției este suspendat.",
      P0409:
        "Proprietatea a fost modificată între timp. Reîncarcă pagina înainte de a salva.",
      P0410:
        "Proprietatea are o plată în curs. Poți încerca din nou după finalizarea sau expirarea ei.",
      P0402: "Proprietatea nu are acces activ la publicare.",
      "22023": "Verifică numele, adresa de e-mail sau fișierul ales.",
      "23505": "Acest cont face deja parte dintr-o agenție.",
    };
    throw new Error(
      messages[error.code] || "Acțiunea nu a putut fi finalizată.",
    );
  }
  return data as T;
}
