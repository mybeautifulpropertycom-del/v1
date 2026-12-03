"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import type { Inquiry } from "@/lib/inquiry-crm";
import { AgentInquiries } from "./agent-inquiries";
import { InquiryInboxList } from "./inquiry-inbox-list";
import { useWorkspace } from "./workspace-provider";
import {
  changeManagedInquiry,
  readManagedInquiries,
} from "@/lib/managed-inquiry-client";
export function Inquiries() {
  const { demo, profile } = useWorkspace();
  const [unavailable, setUnavailable] = useState(false);
  const onUnavailable = useCallback(() => setUnavailable(true), []);
  if (profile.profile_role === "agent" && !demo) {
    if (!unavailable) return <AgentInquiries onUnavailable={onUnavailable} />;
    return (
      <>
        <p className="inline-notice">
          Calendarul și CRM-ul devin disponibile după actualizarea bazei de
          date.
        </p>
        <InquiryInbox />
      </>
    );
  }
  return <InquiryInbox />;
}

function InquiryInbox() {
  const { demo, profile, properties, notify, refreshUnread, managedOwnerId } =
    useWorkspace();
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [loading, setLoading] = useState(!demo);
  const [error, setError] = useState("");
  const [marking, setMarking] = useState<string | null>(null);
  const requestVersion = useRef(0);
  useEffect(() => {
    let active = true;
    const supabase = getSupabase();
    async function load() {
      if (!supabase || document.visibilityState !== "visible") return;
      const version = ++requestVersion.current;
      const { data, error } = managedOwnerId
        ? await readManagedInquiries(managedOwnerId, 0, 100)
        : await supabase
            .from("inquiries")
            .select("*")
            .eq("owner_id", profile.id)
            .order("created_at", { ascending: false })
            .limit(100);
      if (!active || version !== requestVersion.current) return;
      if (error)
        setError(
          "Mesajele nu au putut fi încărcate. Reîncarcă pagina și încearcă din nou.",
        );
      else {
        setInquiries(data as Inquiry[]);
        setError("");
      }
      setLoading(false);
    }
    const refresh = () => {
      void load();
    };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [managedOwnerId, profile.id]);
  async function markRead(id: string) {
    const db = getSupabase();
    if (!db || marking) return;
    setMarking(id);
    try {
      if (managedOwnerId) {
        await changeManagedInquiry(managedOwnerId, id, { action: "read" });
      } else {
        const { error } = await db.rpc("mark_inquiries_read", {
          inquiry_ids: [id],
        });
        if (error) throw error;
      }
      requestVersion.current++;
      setInquiries((current) =>
        current.map((item) =>
          item.id === id
            ? { ...item, read_at: new Date().toISOString() }
            : item,
        ),
      );
      await refreshUnread();
    } catch {
      notify("Mesajul nu a putut fi marcat ca citit. Încearcă din nou.");
    } finally {
      setMarking(null);
    }
  }
  async function deleteInquiry(id: string) {
    const supabase = getSupabase();
    if (!supabase) return;
    if (managedOwnerId) {
      await changeManagedInquiry(managedOwnerId, id, { action: "delete" });
    } else {
      const { data, error } = await supabase
        .from("inquiries")
        .delete()
        .eq("id", id)
        .eq("owner_id", profile.id)
        .select("id")
        .single();
      if (error || !data)
        throw new Error(
          "Mesajul nu a putut fi șters. Verifică conexiunea și încearcă din nou.",
        );
    }
    requestVersion.current++;
    setInquiries((current) => current.filter((item) => item.id !== id));
    await refreshUnread();
    notify("Mesajul a fost șters.");
  }
  return (
    <>
      <div className="page-heading compact workspace-tab-heading">
        <div>
          <span className="eyebrow">CONVERSAȚIILE BUNE ÎNCEP AICI</span>
          <h1 data-guide-messages>
            Un mesaj nou.
            <br />
            <em>O nouă posibilitate.</em>
          </h1>
          <p>Mesaje primite prin formularele proprietăților.</p>
        </div>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : loading ? (
        <p className="inline-notice">Se încarcă mesajele…</p>
      ) : (
        <InquiryInboxList
          inquiries={inquiries}
          titles={new Map(properties.map(({ id, title }) => [id, title]))}
          busy={marking}
          demo={demo}
          onRead={markRead}
          onDelete={deleteInquiry}
        />
      )}
    </>
  );
}
