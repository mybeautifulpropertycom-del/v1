import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ArrowUpRight,
} from "lucide-react";
import {
  appointmentTime,
  bucharestToday,
  calendarDays,
  calendarMonth,
  inquiryPropertyTitle,
  inquiryRequest,
  type AgentInquiry,
} from "@/lib/inquiry-crm";
import { viewingDateLabel } from "@/lib/viewing-date";

const weekdays = ["Lu", "Ma", "Mi", "Jo", "Vi", "Sâ", "Du"];
const monthLabel = new Intl.DateTimeFormat("ro-RO", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

export function InquiryCalendar({
  leads,
  titles,
  selected,
  onSelect,
  onOpen,
}: {
  leads: AgentInquiry[];
  titles: Map<string, string>;
  selected: string;
  onSelect: (day: string) => void;
  onOpen: (lead: AgentInquiry) => void;
}) {
  const today = bucharestToday();
  const month = calendarMonth(selected);
  const days = calendarDays(month);
  const agenda = new Map<string, AgentInquiry[]>();
  const pending: { lead: AgentInquiry; day: string }[] = [];
  for (const lead of leads) {
    if (lead.crm_stage === "closed" || lead.crm_stage === "lost") continue;
    const day = lead.viewing_scheduled_on || inquiryRequest(lead).date;
    if (!day) continue;
    const entries = agenda.get(day) || [];
    entries.push(lead);
    agenda.set(day, entries);
    if (!lead.viewing_scheduled_on && day !== selected)
      pending.push({ lead, day });
  }
  const entries = (agenda.get(selected) || []).sort((a, b) =>
    (a.viewing_scheduled_time || "24:00").localeCompare(
      b.viewing_scheduled_time || "24:00",
    ),
  );
  pending.sort(
    (a, b) =>
      Number(a.day < today) - Number(b.day < today) ||
      a.day.localeCompare(b.day),
  );

  return (
    <div className="agent-calendar">
      <section
        className="agent-calendar-panel"
        aria-label="Calendarul vizionărilor"
      >
        <div className="agent-calendar-heading">
          <div>
            <p className="agent-calendar-zone">
              <Clock3 size={13} /> Ora României
            </p>
            <h2>{monthLabel.format(new Date(`${month}T12:00:00Z`))}</h2>
          </div>
          <div className="agent-calendar-navigation">
            <button
              type="button"
              className="agent-calendar-today"
              onClick={() => onSelect(today)}
            >
              Astăzi
            </button>
            <button
              type="button"
              aria-label="Luna anterioară"
              onClick={() => onSelect(calendarMonth(month, -1))}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              type="button"
              aria-label="Luna următoare"
              onClick={() => onSelect(calendarMonth(month, 1))}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
        <div className="agent-calendar-weekdays" aria-hidden="true">
          {weekdays.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="agent-calendar-days">
          {days.map((day) => {
            const appointments = agenda.get(day) || [];
            const confirmed = appointments.filter(
              (item) => item.viewing_scheduled_on,
            ).length;
            const requests = appointments.length - confirmed;
            return (
              <button
                type="button"
                key={day}
                className="agent-calendar-day"
                data-neighbour={
                  day.slice(0, 7) !== month.slice(0, 7) || undefined
                }
                aria-current={day === today ? "date" : undefined}
                aria-pressed={day === selected}
                aria-label={`${viewingDateLabel(day)}${appointments.length ? `, solicitări: ${requests}, programări: ${confirmed}` : ""}`}
                onClick={() => onSelect(day)}
              >
                <span className="agent-calendar-day-number">
                  {Number(day.slice(-2))}
                </span>
                {appointments.length > 0 && (
                  <span className="agent-calendar-markers" aria-hidden="true">
                    {requests > 0 && (
                      <span className="agent-calendar-marker request">
                        {requests}
                      </span>
                    )}
                    {confirmed > 0 && (
                      <span className="agent-calendar-marker confirmed">
                        {confirmed}
                      </span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="agent-calendar-legend">
          <span>
            <i className="request" /> Cerere de vizionare
          </span>
          <span>
            <i className="confirmed" /> Vizionare programată
          </span>
        </div>
      </section>
      <section className="agent-calendar-agenda" aria-label="Agenda zilei">
        <div className="agent-agenda-heading">
          <CalendarDays size={19} aria-hidden="true" />
          <h2>{viewingDateLabel(selected)}</h2>
        </div>
        {entries.length ? (
          <div className="agent-agenda-list">
            {entries.map((lead) => (
              <button
                type="button"
                className="agent-agenda-item"
                key={lead.id}
                onClick={() => onOpen(lead)}
              >
                <span
                  className={`agent-agenda-time ${lead.viewing_scheduled_time ? "confirmed" : "request"}`}
                >
                  {appointmentTime(lead.viewing_scheduled_time) || "Alege ora"}
                </span>
                <span className="agent-agenda-person">
                  <strong>{lead.name}</strong>
                  <small>{inquiryPropertyTitle(lead, titles)}</small>
                </span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : (
          <p className="agent-agenda-empty">
            Nicio cerere sau vizionare în această zi.
          </p>
        )}
        {pending.length > 0 && (
          <div className="agent-agenda-pending">
            <h3>
              Cereri fără oră stabilită <span>{pending.length}</span>
            </h3>
            <div className="agent-agenda-list">
              {pending.map(({ lead, day }) => (
                <button
                  type="button"
                  key={lead.id}
                  className="agent-agenda-item"
                  onClick={() => {
                    onSelect(day);
                    onOpen(lead);
                  }}
                >
                  <span className="agent-agenda-person">
                    <strong>{lead.name}</strong>
                    <small>{viewingDateLabel(day)}</small>
                  </span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
