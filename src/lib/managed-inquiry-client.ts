import { adminRequest } from "./admin-client";
import type { AgentInquiry, InquiryStage } from "./inquiry-crm";

export async function readManagedInquiries(
  owner: string,
  offset: number,
  limit: number,
) {
  const params = new URLSearchParams({
    owner,
    offset: String(offset),
    limit: String(limit),
  });
  try {
    const result = await adminRequest(`managed-inquiries?${params}`);
    return { data: result.inquiries as AgentInquiry[], error: null };
  } catch {
    return { data: null, error: { code: "MANAGED_INQUIRIES_FAILED" } };
  }
}

export async function changeManagedInquiry(
  owner: string,
  id: string,
  change:
    | { action: "read" | "delete" | "remove_crm" }
    | { action: "move"; stage: InquiryStage }
    | { action: "schedule"; day: string; time: string },
): Promise<AgentInquiry> {
  const { inquiry } = await adminRequest("managed-inquiries", {
    owner,
    id,
    ...change,
  });
  return inquiry;
}
