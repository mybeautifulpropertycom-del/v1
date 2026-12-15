import { accountRequest } from "./admin-client";
import type { AgentInquiry } from "./inquiry-crm";
import type { Profile, Property } from "./model";
import {
  whiteLabelRequest,
  type AgencyBrand,
  type AgencyTeam,
} from "./white-label";

export type AgencyAgentProperty = Pick<
  Property,
  | "id"
  | "slug"
  | "address_slug"
  | "title"
  | "location"
  | "price"
  | "currency"
  | "transaction"
  | "type"
  | "area"
  | "area_unit"
  | "bedrooms"
  | "bathrooms"
  | "images"
  | "template"
  | "status"
>;
export type AgencyAgentMember = AgencyTeam["members"][number];
export const agencyAgentPageSize = 200;
export type AgencyProperty = {
  profile: Profile;
  property: Property;
  brand: AgencyBrand;
};

export function readAgencyProperty(
  agent: string,
  id: string,
  signal?: AbortSignal,
) {
  return whiteLabelRequest<AgencyProperty>(
    "white_label_manage_property",
    { p_agent: agent, p_id: id, p_action: "read" },
    signal,
  );
}

export function saveAgencyProperty(
  agent: string,
  property: Property,
  revision: string,
) {
  return whiteLabelRequest<Property>("white_label_manage_property", {
    p_agent: agent,
    p_id: property.id,
    p_action: "save",
    p_fields: property,
    p_revision: revision,
  });
}

export async function deleteAgencyProperty(agent: string, id: string) {
  const deleted = await whiteLabelRequest<boolean>(
    "white_label_manage_property",
    {
      p_agent: agent,
      p_id: id,
      p_action: "delete",
    },
  );
  if (!deleted) throw new Error("Proprietatea nu a putut fi ștearsă.");
}

export async function readAgencyAgentPage<S extends "properties" | "inquiries">(
  agent: string,
  section: S,
  offset: number,
): Promise<
  { member: AgencyAgentMember; canManageProperties?: boolean } & {
    [K in S]: K extends "properties" ? AgencyAgentProperty[] : AgentInquiry[];
  }
> {
  const params = new URLSearchParams({
    agent,
    section,
    offset: String(offset),
  });
  return accountRequest(`/api/agency/agent-workspace?${params}`);
}
