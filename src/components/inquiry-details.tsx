import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Clock3,
  Mail,
  Phone,
  X,
} from "lucide-react";
import {
  appointmentTime,
  bucharestToday,
  inquiryRequest,
  inquiryStages,
  type AgentInquiry,
} from "@/lib/inquiry-crm";
import { safePhone } from "@/lib/model";
import { viewingDateLabel } from "@/lib/viewing-date";
import { trapDialogFocus } from "./website-dialog-focus";

function openSchedulePicker(input: HTMLInputElement) {
  if (input.disabled || typeof input.showPicker !== "function") return false;
  try {
    input.showPicker();
    return true;
  } catch {
    // Some browsers restrict this method. Leave the native click behavior available.
    return false;
  }
}

export function InquiryDetails({
  lead,
  title,
  scheduling,
  scheduleError,
  busy,
  onClose,
  onSave,
  onRead,
  propertyHref = lead.property_id
    ? `/panou/proprietati/${lead.property_id}`
    : null,
}: {
  lead: AgentInquiry;
  title: string;
  scheduling: boolean;
  scheduleError: string;
  busy: boolean;
  onClose: () => void;
  onSave?: (day: string, time: string) => void;
  onRead?: () => void;
  propertyHref?: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dateInputId = useId();
  const request = inquiryRequest(lead);
  const today = bucharestToday();
  const [day, setDay] = useState(
    () =>
      lead.viewing_scheduled_on ||
      (request.date && request.date >= today ? request.date : today),
  );
  const [time, setTime] = useState(() =>
    appointmentTime(lead.viewing_scheduled_time),
  );
  const Schedule = onSave ? "form" : "section";

  useEffect(() => {
    const modal = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    modal?.showModal();
    if (scheduling)
      modal?.querySelector<HTMLInputElement>('input[type="time"]')?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      modal?.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [scheduling]);

  return (
    <dialog
      ref={dialog}
      className="agent-lead-dialog"
      aria-labelledby="agent-inquiry-title"
      onKeyDown={trapDialogFocus}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="agent-lead-dialog-heading">
        <div>
          <p>
            {inquiryStages.find((stage) => stage.id === lead.crm_stage)?.label}
            {!lead.read_at && " · Necitit"}
            {lead.is_demo && " · Demonstrativ"}
          </p>
          <h2 id="agent-inquiry-title">{lead.name}</h2>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Închide detaliile solicitării"
        >
          <X size={20} />
        </button>
      </header>
      <div className="agent-lead-dialog-body">
        <div className="agent-lead-property">
          <div>
            <strong>{title}</strong>
            <small>
              Primit la{" "}
              {new Date(lead.created_at).toLocaleString("ro-RO", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "Europe/Bucharest",
              })}
            </small>
          </div>
          {propertyHref && (
            <Link href={propertyHref}>
              Vezi proprietatea <ArrowUpRight size={14} />
            </Link>
          )}
        </div>
        <div className="agent-lead-contacts">
          <a href={lead.is_demo ? undefined : `mailto:${lead.email}`}>
            <Mail size={16} />
            {lead.email}
          </a>
          {lead.phone && (
            <a href={lead.is_demo ? undefined : `tel:${safePhone(lead.phone)}`}>
              <Phone size={16} />
              {lead.phone}
            </a>
          )}
        </div>
        <section className="agent-lead-message" aria-label="Mesajul clientului">
          <h3>Mesajul clientului</h3>
          <p>{request.message || "Clientul a trimis cererea de vizionare."}</p>
        </section>
        {(onSave || request.date || lead.viewing_scheduled_on) && (
          <Schedule
            className="agent-lead-schedule"
            onSubmit={
              onSave &&
              ((e) => {
                e.preventDefault();
                if (!busy) onSave(day, time);
              })
            }
          >
            <h3>
              <CalendarDays size={17} />{" "}
              {!onSave
                ? "Vizionare"
                : lead.viewing_scheduled_on
                  ? "Editează vizionarea"
                  : "Programează vizionarea"}
            </h3>
            {request.date && (
              <p>
                Data preferată de client ·{" "}
                <strong>{viewingDateLabel(request.date)}</strong>
              </p>
            )}
            {lead.viewing_scheduled_on && (
              <p>
                Programare salvată ·{" "}
                <strong>
                  {viewingDateLabel(lead.viewing_scheduled_on)},{" "}
                  {appointmentTime(lead.viewing_scheduled_time)}
                </strong>
              </p>
            )}
            {onSave && (
              <>
                <div className="agent-lead-schedule-fields">
                  <div className="agent-lead-date-field">
                    <label htmlFor={dateInputId}>Data</label>
                    <span className="agent-lead-date">
                      <span aria-hidden="true">
                        {day
                          ? day.split("-").reverse().join("/")
                          : "ZZ/LL/AAAA"}
                      </span>
                      <CalendarDays size={15} aria-hidden="true" />
                      <input
                        id={dateInputId}
                        type="date"
                        required
                        min={today}
                        value={day}
                        onChange={(e) => setDay(e.target.value)}
                        onClick={(e) => openSchedulePicker(e.currentTarget)}
                        onKeyDown={(e) => {
                          if (
                            (e.key === "Enter" || e.key === " ") &&
                            openSchedulePicker(e.currentTarget)
                          )
                            e.preventDefault();
                        }}
                        disabled={busy}
                      />
                    </span>
                  </div>
                  <label>
                    Ora
                    <input
                      type="time"
                      onClick={(e) => openSchedulePicker(e.currentTarget)}
                      required
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                </div>
                <small>
                  <Clock3 size={14} /> Folosește datele de contact ale
                  clientului pentru a confirma ora.
                </small>
                {scheduleError && (
                  <p className="form-error" role="alert">
                    {scheduleError}
                  </p>
                )}
                <button
                  className="button primary"
                  type="submit"
                  disabled={busy}
                >
                  Salvează programarea <Check size={16} />
                </button>
              </>
            )}
          </Schedule>
        )}
      </div>
      {onRead && !lead.read_at && (
        <footer className="agent-lead-dialog-footer">
          <button
            type="button"
            className="lead-mark-read"
            disabled={busy}
            onClick={onRead}
          >
            <Check size={15} /> Marchează ca citit
          </button>
        </footer>
      )}
    </dialog>
  );
}
