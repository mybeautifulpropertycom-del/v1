import { accountRequest } from "./admin-client";
import type { AgentInquiry } from "./inquiry-crm";
import type { Property } from "./model";
import type { AgencyTeam } from "./white-label";

export type AgencyAgentProperty = Pick<
  Property,
  | "id"
  | "slug"
  | "address_slug"
  | "title"
  | "description"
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

export async function readAgencyAgentPage<S extends "properties" | "inquiries">(
  agent: string,
  section: S,
  offset: number,
): Promise<
  { member: AgencyAgentMember } & {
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
