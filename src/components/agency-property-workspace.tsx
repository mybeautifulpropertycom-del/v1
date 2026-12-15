"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  readAgencyProperty,
  type AgencyProperty,
} from "@/lib/agency-agent-workspace";
import {
  agencyAgentPath,
  agencyPropertyPath,
  isAgencyInvitationId,
} from "@/lib/white-label";
import { PropertyEditor } from "./property-editor";
import { PropertyWebsite } from "./property-website";
import { usePropertyPublication } from "./property-publication";
import { propertyVideoUpgradePath } from "@/lib/property-video-upgrade";

export function AgencyPropertyWorkspace({
  agentId,
  id,
  preview = false,
}: {
  agentId: string;
  id: string;
  preview?: boolean;
}) {
  const [listing, setListing] = useState<AgencyProperty | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isAgencyInvitationId(agentId) || !isAgencyInvitationId(id)) {
      setError("Proprietatea nu este disponibilă.");
      return;
    }
    const controller = new AbortController();
    void readAgencyProperty(agentId, id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setListing(result);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [agentId, id]);

  if (error)
    return (
      <div className="state-screen">
        <p role="alert">{error}</p>
        <Link href={agencyAgentPath(agentId)}>
          Înapoi la proprietățile agentului
        </Link>
      </div>
    );
  if (!listing) return <p role="status">Se încarcă proprietatea…</p>;
  if (preview)
    return (
      <AgencyPropertyPresentation listing={listing} agentId={agentId} id={id} />
    );
  return <PropertyEditor id={id} agencyProperty={listing} />;
}

function AgencyPropertyPresentation({
  listing,
  agentId,
  id,
}: {
  listing: AgencyProperty;
  agentId: string;
  id: string;
}) {
  const publication = usePropertyPublication({
    property: listing.property,
    demo: false,
    agencyOwnerId: agentId,
    disabled: true,
    prepare: async () => null,
    onPublished: async () => {},
  });
  return (
    <PropertyWebsite
      {...listing}
      preview
      film={publication.film}
      videoIncluded={publication.videoIncluded}
      videoPanel={publication.videoStatus ? publication.videoPanel : undefined}
      videoUpgradeHref={
        publication.canUpgradeVideo
          ? propertyVideoUpgradePath(agencyPropertyPath(agentId, id))
          : undefined
      }
      previewBackLink={{
        href: agencyPropertyPath(agentId, id),
        label: "Înapoi la editor",
      }}
    />
  );
}
