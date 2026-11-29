export const inquiryStages = [
  { id: "new", label: "Clienți noi" },
  { id: "scheduled", label: "Vizionare programată" },
  { id: "followup", label: "Follow-up" },
  { id: "closed", label: "Client închis" },
  { id: "lost", label: "Client pierdut" },
] as const;

export type InquiryStage = (typeof inquiryStages)[number]["id"];

export type Inquiry = {
  id: string;
  property_id: string | null;
  name: string;
  email: string;
  phone: string;
  message: string;
  created_at: string;
  read_at: string | null;
  is_demo?: boolean;
};

export type AgentInquiry = Inquiry & {
  crm_stage: InquiryStage;
  crm_removed_at?: string | null;
  viewing_requested_on: string | null;
  viewing_scheduled_on: string | null;
  viewing_scheduled_time: string | null;
};

const viewingMessage =
  /^Cerere de vizionare\r?\nData preferată: [^\r\n]+ \((\d{4}-\d{2}-\d{2})\)\r?\nOra și disponibilitatea vor fi confirmate de agent\.(?:\r?\n\r?\n|$)/;

export function inquiryRequest(lead: AgentInquiry) {
  const legacy = viewingMessage.exec(lead.message);
  const date = legacy?.[1];
  const parsed = date ? new Date(`${date}T12:00:00Z`) : null;
  const legacyDate =
    parsed &&
    Number.isFinite(parsed.valueOf()) &&
    parsed.toISOString().slice(0, 10) === date
      ? date
      : null;
  return {
    date: lead.viewing_requested_on || legacyDate || null,
    message: legacy ? lead.message.slice(legacy[0].length) : lead.message,
  };
}

export function appointmentTime(value: string | null) {
  return value?.slice(0, 5) || "";
}

export function bucharestToday(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Bucharest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function calendarMonth(dateKey: string, offset = 0) {
  const date = new Date(`${dateKey.slice(0, 7)}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

export function calendarDays(month: string) {
  const first = new Date(`${month}T12:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const next = new Date(`${calendarMonth(month, 1)}T12:00:00Z`);
  const length =
    Math.ceil((offset + (next.valueOf() - first.valueOf()) / 86_400_000) / 7) *
    7;
  return Array.from({ length }, (_, i) => {
    const day = new Date(first);
    day.setUTCDate(1 - offset + i);
    return day.toISOString().slice(0, 10);
  });
}

export function inquiryPropertyTitle(
  lead: Pick<Inquiry, "property_id">,
  titles: Map<string, string>,
) {
  return lead.property_id
    ? titles.get(lead.property_id) || "Solicitare despre proprietate"
    : "Proprietate ștearsă";
}
