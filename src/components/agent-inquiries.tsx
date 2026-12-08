"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Columns3, Inbox, Search } from "lucide-react";
import {
  bucharestToday,
  inquiryPropertyTitle,
  inquiryRequest,
  inquiryStages,
  type AgentInquiry,
  type InquiryStage,
} from "@/lib/inquiry-crm";
import { getSupabase } from "@/lib/supabase";
import { publicPath } from "@/lib/model";
import {
  readAgencyAgentPage,
  agencyAgentPageSize,
  type AgencyAgentProperty,
} from "@/lib/agency-agent-workspace";
import {
  changeManagedInquiry,
  readManagedInquiries,
} from "@/lib/managed-inquiry-client";
import { InquiryBoard } from "./inquiry-board";
import { InquiryCalendar } from "./inquiry-calendar";
import { InquiryDetails } from "./inquiry-details";
import { InquiryInboxList } from "./inquiry-inbox-list";
import { useWorkspace } from "./workspace-provider";

const fields =
  "id,property_id,name,email,phone,message,created_at,read_at,crm_stage,viewing_requested_on,viewing_scheduled_on,viewing_scheduled_time";
const pageSize = agencyAgentPageSize;
const tabs = [
  { id: "messages", label: "Mesaje", Icon: Inbox },
  { id: "calendar", label: "Calendar", Icon: CalendarDays },
  { id: "crm", label: "CRM", Icon: Columns3 },
] as const;

export function AgentInquiries({
  onUnavailable,
  agencyAgent,
}: {
  onUnavailable?: () => void;
  agencyAgent?: { id: string; properties: AgencyAgentProperty[] };
}) {
  const { profile, properties, notify, refreshUnread, managedOwnerId } =
    useWorkspace();
  const [leads, setLeads] = useState<AgentInquiry[]>([]);
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("messages");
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
  const agencyAgentId = agencyAgent?.id;

  useEffect(() => {
    const db = getSupabase();
    if (!db) return;
    let active = true;
    async function load() {
      if (!db || writing.current || document.visibilityState !== "visible")
        return;
      const request = ++version.current;
      const items: AgentInquiry[] = [];
      let selection = `${fields},is_demo,crm_removed_at`;
      for (let offset = 0; ; offset += pageSize) {
        const readPage = () =>
          agencyAgentId
            ? readAgencyAgentPage(agencyAgentId, "inquiries", offset)
                .then(({ inquiries }) => ({ data: inquiries, error: null }))
                .catch(() => ({
                  data: null,
                  error: { code: "AGENCY_INQUIRIES_FAILED" },
                }))
            : managedOwnerId
              ? readManagedInquiries(managedOwnerId, offset, pageSize)
              : db
                  .from("inquiries")
                  .select(selection)
                  .eq("owner_id", profile.id)
                  .order("created_at", { ascending: false })
                  .order("id", { ascending: false })
                  .range(offset, offset + pageSize - 1)
                  .overrideTypes<AgentInquiry[], { merge: false }>();
        let result = await readPage();
        if (
          selection !== fields &&
          result.error &&
          ["42703", "PGRST204"].includes(result.error.code)
        ) {
          selection = fields;
          result = await readPage();
        }
        const { data, error } = result;
        if (!active || request !== version.current || writing.current) return;
        if (error) {
          if (["42703", "PGRST204"].includes(error.code)) onUnavailable?.();
          else setError("Mesajele nu au putut fi încărcate. Reîncearcă.");
          if (agencyAgentId) {
            setLeads([]);
            setOpened(null);
          }
          setLoading(false);
          return;
        }
        const page = data || [];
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
        if (
          id &&
          items.some((lead) => lead.id === id && !lead.crm_removed_at)
        ) {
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
  }, [agencyAgentId, managedOwnerId, profile.id, onUnavailable]);

  const listings = agencyAgent?.properties ?? properties;
  const titles = new Map(
    listings.map((property) => [property.id, property.title]),
  );
  const propertyHref = agencyAgent
    ? (id: string) => {
        const property = listings.find((item) => item.id === id);
        return property?.status === "published" ? publicPath(property) : null;
      }
    : undefined;
  const normalized = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("ro-RO");
  const term = normalized(query.trim());
  const activeLeads = leads.filter((lead) => !lead.crm_removed_at);
  const filtered = term
    ? activeLeads.filter((lead) =>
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
    : activeLeads;
  const current = activeLeads.find((lead) => lead.id === opened?.id);
  function open(lead: AgentInquiry, scheduling = false) {
    setScheduleError("");
    setOpened({ id: lead.id, scheduling });
  }

  async function updateLead(id: string, action: () => Promise<void>) {
    if (agencyAgentId || writing.current) return;
    writing.current = true;
    version.current++;
    setBusy(id);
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
      await updateLead(lead.id, async () => {
        const { data, error } = managedOwnerId
          ? {
              data: await changeManagedInquiry(
                managedOwnerId,
                lead.id,
                "scheduled_day" in change
                  ? {
                      action: "schedule",
                      day: change.scheduled_day,
                      time: change.scheduled_time,
                    }
                  : { action: "move", stage: change.new_stage },
              ),
              error: null,
            }
          : await db.rpc("update_agent_inquiry", {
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

  async function markRead(id: string) {
    const db = getSupabase();
    if (!db) return;
    try {
      await updateLead(id, async () => {
        if (managedOwnerId) {
          await changeManagedInquiry(managedOwnerId, id, { action: "read" });
        } else {
          const { error } = await db.rpc("mark_inquiries_read", {
            inquiry_ids: [id],
          });
          if (error) throw error;
        }
        setLeads((items) =>
          items.map((item) =>
            item.id === id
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

  async function remove(id: string) {
    const db = getSupabase();
    if (!db) return;
    await updateLead(id, async () => {
      if (managedOwnerId) {
        await changeManagedInquiry(managedOwnerId, id, { action: "delete" });
      } else {
        const { data, error } = await db
          .from("inquiries")
          .delete()
          .eq("id", id)
          .eq("owner_id", profile.id)
          .select("id")
          .single();
        if (error || !data)
          throw new Error("Mesajul nu a putut fi șters. Încearcă din nou.");
      }
      setLeads((items) => items.filter((item) => item.id !== id));
      setOpened(null);
      await refreshUnread();
      notify("Mesajul a fost șters.");
    });
  }

  async function removeFromCrm(id: string) {
    const db = getSupabase();
    if (!db) return;
    await updateLead(id, async () => {
      if (managedOwnerId) {
        await changeManagedInquiry(managedOwnerId, id, {
          action: "remove_crm",
        });
      } else {
        const { data, error } = await db.rpc("remove_lost_crm_inquiry", {
          inquiry_id: id,
        });
        if (error || data !== true)
          throw new Error(
            "Solicitarea nu a putut fi ștearsă din CRM. Verifică dacă este încă în «Client pierdut».",
          );
      }
      setLeads((items) =>
        items.map((item) =>
          item.id === id
            ? { ...item, crm_removed_at: new Date().toISOString() }
            : item,
        ),
      );
      notify("Solicitarea a fost ștearsă din CRM.");
    });
  }

  return (
    <div className="agent-inquiries">
      <div className="page-heading compact workspace-tab-heading">
        <div>
          <h1 data-guide-messages>Mesaje și vizionări</h1>
          <p>
            {agencyAgentId
              ? "Consultă solicitările și vizionările agentului."
              : "Planifică vizionările și urmărește fiecare solicitare."}
          </p>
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
            const index = tabs.findIndex(({ id }) => id === tab);
            const nextIndex =
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? tabs.length - 1
                  : (index + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) %
                    tabs.length;
            const next = tabs[nextIndex].id;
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
        ) : tab === "messages" ? (
          <InquiryInboxList
            inquiries={leads}
            titles={titles}
            busy={busy}
            agent
            onRead={agencyAgentId ? undefined : markRead}
            onDelete={agencyAgentId ? undefined : remove}
            propertyHref={propertyHref}
            renderAction={
              agencyAgentId
                ? undefined
                : (lead) =>
                    !lead.crm_removed_at &&
                    !lead.viewing_scheduled_on &&
                    !inquiryRequest(lead).date && (
                      <button
                        type="button"
                        className="lead-schedule-action"
                        disabled={busy !== null}
                        onClick={() => open(lead, true)}
                        aria-label={`Adaugă în calendar solicitarea de la ${lead.name}`}
                      >
                        <CalendarDays size={14} aria-hidden="true" />
                        Adaugă în calendar
                      </button>
                    )
            }
          />
        ) : tab === "calendar" ? (
          <InquiryCalendar
            leads={activeLeads}
            titles={titles}
            selected={selectedDay}
            onSelect={setSelectedDay}
            onOpen={(lead) =>
              open(lead, !agencyAgentId && !lead.viewing_scheduled_on)
            }
          />
        ) : (
          <InquiryBoard
            leads={filtered}
            titles={titles}
            busy={busy}
            onOpen={open}
            onMove={agencyAgentId ? undefined : move}
            onRemove={agencyAgentId ? undefined : removeFromCrm}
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
          propertyHref={
            propertyHref &&
            (current.property_id ? propertyHref(current.property_id) : null)
          }
          onSave={
            agencyAgentId
              ? undefined
              : (day, time) =>
                  void save(current, {
                    scheduled_day: day,
                    scheduled_time: time,
                  })
          }
          onRead={agencyAgentId ? undefined : () => void markRead(current.id)}
        />
      )}
    </div>
  );
}
