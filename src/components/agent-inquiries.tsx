"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Columns3, Search } from "lucide-react";
import {
  bucharestToday,
  inquiryPropertyTitle,
  inquiryStages,
  type AgentInquiry,
  type InquiryStage,
} from "@/lib/inquiry-crm";
import { getSupabase } from "@/lib/supabase";
import { InquiryBoard } from "./inquiry-board";
import { InquiryCalendar } from "./inquiry-calendar";
import { InquiryDetails } from "./inquiry-details";
import { useWorkspace } from "./workspace-provider";

const fields =
  "id,property_id,name,email,phone,message,created_at,read_at,crm_stage,viewing_requested_on,viewing_scheduled_on,viewing_scheduled_time";
const pageSize = 200;
const tabs = [
  { id: "calendar", label: "Calendar", Icon: CalendarDays },
  { id: "crm", label: "CRM", Icon: Columns3 },
] as const;

export function AgentInquiries({
  onUnavailable,
}: {
  onUnavailable: () => void;
}) {
  const { profile, properties, notify, refreshUnread } = useWorkspace();
  const [leads, setLeads] = useState<AgentInquiry[]>([]);
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("calendar");
  const [selectedDay, setSelectedDay] = useState(bucharestToday);
  const [opened, setOpened] = useState<{
    id: string;
    scheduling: boolean;
  } | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [scheduleError, setScheduleError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const version = useRef(0);
  const writing = useRef(false);
  const deepLinkLoaded = useRef(false);

  useEffect(() => {
    const db = getSupabase();
    if (!db) return;
    let active = true;
    async function load() {
      if (!db || writing.current || document.visibilityState !== "visible")
        return;
      const request = ++version.current;
      const items: AgentInquiry[] = [];
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await db
          .from("inquiries")
          .select(fields)
          .eq("owner_id", profile.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (!active || request !== version.current || writing.current) return;
        if (error) {
          if (["42703", "PGRST204"].includes(error.code)) onUnavailable();
          else setError("Mesajele nu au putut fi încărcate. Reîncearcă.");
          setLoading(false);
          return;
        }
        const page = data as AgentInquiry[];
        items.push(...page);
        if (page.length < pageSize) break;
      }
      setLeads([...new Map(items.map((lead) => [lead.id, lead])).values()]);
      setLoading(false);
      setError("");
      if (!deepLinkLoaded.current) {
        deepLinkLoaded.current = true;
        const id = new URLSearchParams(window.location.search).get(
          "solicitare",
        );
        if (id && items.some((lead) => lead.id === id)) {
          setTab("crm");
          setOpened({ id, scheduling: false });
        }
      }
    }
    const refresh = () => void load();
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [profile.id, onUnavailable]);

  const titles = new Map(
    properties.map((property) => [property.id, property.title]),
  );
  const normalized = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("ro-RO");
  const term = normalized(query.trim());
  const filtered = term
    ? leads.filter((lead) =>
        normalized(
          [
            lead.name,
            lead.email,
            lead.phone,
            lead.message,
            inquiryPropertyTitle(lead, titles),
          ].join(" "),
        ).includes(term),
      )
    : leads;
  const current = leads.find((lead) => lead.id === opened?.id);
  function open(lead: AgentInquiry, scheduling = false) {
    setScheduleError("");
    setOpened({ id: lead.id, scheduling });
  }

  async function updateLead(lead: AgentInquiry, action: () => Promise<void>) {
    if (writing.current) return;
    writing.current = true;
    version.current++;
    setBusy(lead.id);
    try {
      await action();
    } finally {
      writing.current = false;
      setBusy(null);
    }
  }

  async function save(
    lead: AgentInquiry,
    change:
      | { new_stage: InquiryStage }
      | { scheduled_day: string; scheduled_time: string },
  ) {
    const db = getSupabase();
    if (!db) return;
    if ("scheduled_day" in change) setScheduleError("");
    try {
      await updateLead(lead, async () => {
        const { data, error } = await db.rpc("update_agent_inquiry", {
          inquiry_id: lead.id,
          ...change,
        });
        if (error || !data) throw new Error("Nu am putut salva schimbarea.");
        const saved = data as Pick<
          AgentInquiry,
          "id" | "crm_stage" | "viewing_scheduled_on" | "viewing_scheduled_time"
        >;
        setLeads((items) =>
          items.map((item) =>
            item.id === saved.id ? { ...item, ...saved } : item,
          ),
        );
        if ("scheduled_day" in change) {
          setSelectedDay(change.scheduled_day);
          setOpened(null);
          notify("Vizionarea a fost salvată în calendar.");
        } else {
          notify(
            `Solicitarea a fost mutată în „${inquiryStages.find((stage) => stage.id === saved.crm_stage)?.label}”.`,
          );
        }
      });
    } catch {
      if ("scheduled_day" in change)
        setScheduleError(
          "Programarea nu a putut fi salvată. Verifică data și ora, apoi încearcă din nou.",
        );
      else notify("Schimbarea nu a putut fi salvată. Încearcă din nou.");
    }
  }

  function move(lead: AgentInquiry, stage: InquiryStage) {
    if (lead.crm_stage === stage || writing.current) return;
    if (stage === "scheduled" && !lead.viewing_scheduled_on) open(lead, true);
    else void save(lead, { new_stage: stage });
  }

  async function markRead(lead: AgentInquiry) {
    const db = getSupabase();
    if (!db) return;
    try {
      await updateLead(lead, async () => {
        const { error } = await db.rpc("mark_inquiries_read", {
          inquiry_ids: [lead.id],
        });
        if (error) throw error;
        setLeads((items) =>
          items.map((item) =>
            item.id === lead.id
              ? { ...item, read_at: new Date().toISOString() }
              : item,
          ),
        );
        await refreshUnread();
      });
    } catch {
      notify("Mesajul nu a putut fi marcat ca citit. Încearcă din nou.");
    }
  }

  async function remove(lead: AgentInquiry) {
    const db = getSupabase();
    if (!db) return;
    await updateLead(lead, async () => {
      const { data, error } = await db
        .from("inquiries")
        .delete()
        .eq("id", lead.id)
        .eq("owner_id", profile.id)
        .select("id")
        .single();
      if (error || !data)
        throw new Error("Mesajul nu a putut fi șters. Încearcă din nou.");
      setLeads((items) => items.filter((item) => item.id !== lead.id));
      setOpened(null);
      await refreshUnread();
      notify("Mesajul a fost șters.");
    });
  }

  return (
    <div className="agent-inquiries">
      <div className="page-heading compact workspace-tab-heading">
        <div>
          <h1 data-guide-messages>Mesaje și vizionări</h1>
          <p>Planifică vizionările și urmărește fiecare solicitare.</p>
        </div>
      </div>
      <div className="agent-inquiries-toolbar">
        <div
          className="agent-inquiries-tabs"
          role="tablist"
          aria-label="Mesaje și vizionări"
          onKeyDown={(e) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
              return;
            e.preventDefault();
            const next =
              e.key === "Home"
                ? "calendar"
                : e.key === "End"
                  ? "crm"
                  : tab === "calendar"
                    ? "crm"
                    : "calendar";
            setTab(next);
            e.currentTarget
              .querySelector<HTMLButtonElement>(`#agent-inquiry-${next}`)
              ?.focus();
          }}
        >
          {tabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`agent-inquiry-${id}`}
              aria-selected={tab === id}
              aria-controls="agent-inquiry-panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
            >
              <Icon size={17} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        {tab === "crm" && (
          <div className="agent-inquiries-search">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              aria-label="Caută solicitări"
              placeholder="Caută client, proprietate…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        )}
      </div>
      <div
        role="tabpanel"
        id="agent-inquiry-panel"
        aria-labelledby={`agent-inquiry-${tab}`}
      >
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {loading ? (
          <p className="inline-notice" role="status">
            Se încarcă solicitările…
          </p>
        ) : tab === "calendar" ? (
          <InquiryCalendar
            leads={leads}
            titles={titles}
            selected={selectedDay}
            onSelect={setSelectedDay}
            onOpen={(lead) => open(lead, !lead.viewing_scheduled_on)}
          />
        ) : (
          <InquiryBoard
            leads={filtered}
            titles={titles}
            busy={busy}
            onOpen={open}
            onMove={move}
          />
        )}
      </div>
      {current && opened && (
        <InquiryDetails
          key={current.id}
          lead={current}
          title={inquiryPropertyTitle(current, titles)}
          scheduling={opened.scheduling}
          scheduleError={scheduleError}
          busy={busy !== null}
          onClose={() => setOpened(null)}
          onSave={(day, time) =>
            void save(current, { scheduled_day: day, scheduled_time: time })
          }
          onRead={() => void markRead(current)}
          onDelete={() => remove(current)}
        />
      )}
    </div>
  );
}
