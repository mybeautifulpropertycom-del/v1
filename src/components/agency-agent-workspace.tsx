"use client";

import Link from "next/link";
import { ArrowLeft, Building2, Inbox } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  agencyAgentPageSize,
  deleteAgencyProperty,
  readAgencyAgentPage,
  type AgencyAgentMember,
  type AgencyAgentProperty,
} from "@/lib/agency-agent-workspace";
import { agencyPath } from "@/lib/white-label";
import { useAgencyWorkspace } from "./agency-workspace-provider";
import { AgentInquiries } from "./agent-inquiries";
import { PropertyCard } from "./dashboard";

export function AgencyAgentWorkspace({ agentId }: { agentId: string }) {
  const { access, loading } = useAgencyWorkspace();
  if (!access && loading)
    return <p role="status">Se verifică accesul la echipă…</p>;
  if (access?.agency?.role !== "manager")
    return (
      <div className="state-screen">
        <h1>Este necesar accesul de administrator al agenției.</h1>
        <Link href="/panou">Înapoi la spațiul de lucru</Link>
      </div>
    );
  return <AgentWorkspaceContent agentId={agentId} />;
}

function AgentWorkspaceContent({ agentId }: { agentId: string }) {
  const [section, setSection] = useState<"properties" | "inquiries">(
    "properties",
  );
  const [workspace, setWorkspace] = useState<{
    member: AgencyAgentMember;
    properties: AgencyAgentProperty[];
    canManageProperties?: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const deleted = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    let loading = false;
    async function refresh() {
      if (loading || document.visibilityState !== "visible") return;
      loading = true;
      try {
        const { member, properties, canManageProperties } =
          await readAgencyAgentPage(agentId, "properties", 0);
        const all = [...properties];
        let count = properties.length;
        for (
          let offset = agencyAgentPageSize;
          active && count === agencyAgentPageSize;
          offset += agencyAgentPageSize
        ) {
          const next = await readAgencyAgentPage(agentId, "properties", offset);
          all.push(...next.properties);
          count = next.properties.length;
        }
        if (active) {
          setWorkspace({
            member,
            canManageProperties,
            properties: [
              ...new Map(
                all
                  .filter(({ id }) => !deleted.current.has(id))
                  .map((property) => [property.id, property]),
              ).values(),
            ],
          });
          setError("");
        }
      } catch (cause) {
        if (active) {
          setWorkspace(null);
          setError(
            cause instanceof Error
              ? cause.message
              : "Datele agentului nu au putut fi încărcate.",
          );
        }
      } finally {
        loading = false;
      }
    }

    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [agentId]);

  async function removeProperty(id: string) {
    await deleteAgencyProperty(agentId, id);
    deleted.current.add(id);
    setWorkspace(
      (current) =>
        current && {
          ...current,
          properties: current.properties.filter(
            (property) => property.id !== id,
          ),
        },
    );
  }

  return (
    <section className="agency-page">
      <Link href={agencyPath} className="text-button">
        <ArrowLeft size={16} /> Înapoi la echipă
      </Link>
      {error ? (
        <p role="alert">{error}</p>
      ) : !workspace ? (
        <p role="status">Se încarcă spațiul de lucru al agentului…</p>
      ) : (
        <>
          <header className="page-heading compact">
            <div>
              <h1>
                {workspace.member.name ||
                  workspace.member.email ||
                  "Agent imobiliar"}
              </h1>
            </div>
          </header>
          <nav
            className="agency-tabs"
            aria-label="Spațiul de lucru al agentului"
          >
            <button
              type="button"
              aria-pressed={section === "properties"}
              onClick={() => setSection("properties")}
            >
              <Building2 size={18} aria-hidden="true" /> Proprietăți
            </button>
            <button
              type="button"
              aria-pressed={section === "inquiries"}
              onClick={() => setSection("inquiries")}
            >
              <Inbox size={18} aria-hidden="true" /> Mesaje, Calendar și CRM
            </button>
          </nav>
          {section === "inquiries" ? (
            <AgentInquiries
              agencyAgent={{ id: agentId, properties: workspace.properties }}
            />
          ) : workspace.properties.length ? (
            <div className="property-grid">
              {workspace.properties.map((property) => (
                <PropertyCard
                  key={property.id}
                  property={property}
                  agency={{
                    agentId,
                    onDelete: workspace.canManageProperties
                      ? () => removeProperty(property.id)
                      : undefined,
                  }}
                />
              ))}
            </div>
          ) : (
            <p>Agentul nu are încă proprietăți.</p>
          )}
        </>
      )}
    </section>
  );
}
