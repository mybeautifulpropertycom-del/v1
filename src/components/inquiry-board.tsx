import { useId, useState, type ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  ArrowUpRight,
  ChevronDown,
  GripVertical,
  Mail,
  Phone,
} from "lucide-react";
import {
  appointmentTime,
  inquiryPropertyTitle,
  inquiryRequest,
  inquiryStages,
  type AgentInquiry,
  type InquiryStage,
} from "@/lib/inquiry-crm";
import { safePhone } from "@/lib/model";
import { viewingDateLabel } from "@/lib/viewing-date";
import { DeleteAction } from "./delete-action";

export function InquiryBoard({
  leads,
  titles,
  busy,
  onOpen,
  onMove,
  onRemove,
}: {
  leads: AgentInquiry[];
  titles: Map<string, string>;
  busy: string | null;
  onOpen: (lead: AgentInquiry) => void;
  onMove?: (lead: AgentInquiry, stage: InquiryStage) => void;
  onRemove?: (id: string) => Promise<void>;
}) {
  const context = useId();
  const [dragId, setDragId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );
  const active = leads.find((lead) => lead.id === dragId);

  return (
    <DndContext
      id={context}
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) => setDragId(String(active.id))}
      onDragCancel={() => setDragId(null)}
      onDragEnd={({ active, over }) => {
        setDragId(null);
        const lead = leads.find((item) => item.id === active.id);
        const stage = inquiryStages.find((step) => step.id === over?.id);
        if (lead && stage && lead.crm_stage !== stage.id)
          onMove?.(lead, stage.id);
      }}
    >
      <div className="agent-board" aria-label="Coloanele CRM" tabIndex={0}>
        {inquiryStages.map(({ id, label }) => {
          const column = leads.filter((lead) => lead.crm_stage === id);
          return (
            <InquiryColumn
              key={id}
              stage={id}
              label={label}
              count={column.length}
            >
              {column.map((lead) => (
                <InquiryBoardCard
                  key={lead.id}
                  lead={lead}
                  title={inquiryPropertyTitle(lead, titles)}
                  busy={busy !== null}
                  onOpen={() => onOpen(lead)}
                  onMove={onMove && ((stage) => onMove(lead, stage))}
                  onRemove={
                    onRemove &&
                    lead.crm_stage === "lost" &&
                    lead.crm_removed_at === null
                      ? () => onRemove(lead.id)
                      : undefined
                  }
                />
              ))}
            </InquiryColumn>
          );
        })}
      </div>
      <DragOverlay dropAnimation={null}>
        {active && (
          <div className="agent-crm-card agent-crm-drag-preview">
            <strong>{active.name}</strong>
            <small>{inquiryPropertyTitle(active, titles)}</small>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

function InquiryColumn({
  stage,
  label,
  count,
  children,
}: {
  stage: InquiryStage;
  label: string;
  count: number;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <section
      ref={setNodeRef}
      className="agent-crm-column"
      data-stage={stage}
      data-over={isOver || undefined}
      aria-label={label}
    >
      <header>
        <span aria-hidden="true" />
        <h2>{label}</h2>
        <small aria-label={`${count} solicitări`}>{count}</small>
      </header>
      <div className="agent-crm-column-cards">
        {count ? children : <p className="agent-crm-empty">Nicio solicitare</p>}
      </div>
    </section>
  );
}

function InquiryBoardCard({
  lead,
  title,
  busy,
  onOpen,
  onMove,
  onRemove,
}: {
  lead: AgentInquiry;
  title: string;
  busy: boolean;
  onOpen: () => void;
  onMove?: (stage: InquiryStage) => void;
  onRemove?: () => Promise<void>;
}) {
  const drag = useDraggable({ id: lead.id, disabled: busy || !onMove });
  const request = inquiryRequest(lead);
  const scheduled = lead.viewing_scheduled_on;
  return (
    <article
      className="agent-crm-card"
      ref={drag.setNodeRef}
      data-dragging={drag.isDragging || undefined}
    >
      <div className="agent-crm-card-top">
        <button
          type="button"
          className="agent-crm-card-name"
          onClick={onOpen}
          aria-label={`Deschide solicitarea de la ${lead.name}`}
        >
          <strong>{lead.name}</strong>
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
        {onMove && (
          <button
            type="button"
            className="agent-crm-drag-handle"
            ref={drag.setActivatorNodeRef}
            {...drag.attributes}
            {...drag.listeners}
            tabIndex={-1}
            disabled={busy}
            aria-label={`Trage solicitarea de la ${lead.name}`}
          >
            <GripVertical size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      <small className="agent-crm-listing">{title}</small>
      {(!lead.read_at || scheduled || request.date || lead.is_demo) && (
        <div className="agent-crm-tags">
          {!lead.read_at && <span className="agent-crm-new">Nou</span>}
          {lead.is_demo && (
            <span className="inquiry-demo-label">Demonstrativ</span>
          )}
          {scheduled ? (
            <span className="confirmed">
              {scheduled.split("-").reverse().join(".")} ·{" "}
              {appointmentTime(lead.viewing_scheduled_time)}
            </span>
          ) : (
            request.date && (
              <span className="request">
                {viewingDateLabel(request.date).split(", ").at(-1)}
              </span>
            )
          )}
        </div>
      )}
      {request.message && (
        <p className="agent-crm-message">{request.message}</p>
      )}
      <div className="agent-crm-contact">
        <a
          href={lead.is_demo ? undefined : `mailto:${lead.email}`}
          title={lead.email}
        >
          <Mail size={14} /> <span>{lead.email}</span>
        </a>
        {lead.phone && (
          <a href={lead.is_demo ? undefined : `tel:${safePhone(lead.phone)}`}>
            <Phone size={14} /> <span>{lead.phone}</span>
          </a>
        )}
      </div>
      {onMove && (
        <div className="agent-crm-move">
          <select
            aria-label={`Mută solicitarea de la ${lead.name}`}
            value={lead.crm_stage}
            disabled={busy}
            onChange={(e) => onMove(e.target.value as InquiryStage)}
          >
            {inquiryStages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.label}
              </option>
            ))}
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </div>
      )}
      {onRemove && (
        <DeleteAction
          label={`Șterge din CRM solicitarea de la ${lead.name}`}
          confirmation={`Ștergi din CRM solicitarea de la ${lead.name}? Mesajul rămâne în inbox.`}
          onDelete={onRemove}
          disabled={busy}
        />
      )}
    </article>
  );
}
