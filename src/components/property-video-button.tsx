"use client";

import { useEffect, useState } from "react";
import {
  readAgencyProperty,
  type AgencyAgentProperty,
} from "@/lib/agency-agent-workspace";
import { Film } from "lucide-react";
import type { Property } from "@/lib/model";
import { usePropertyPublication } from "./property-publication";
import { useWorkspace } from "./workspace-provider";

export function PropertyVideoButton({
  property,
  editorHref,
  ownerId,
}: {
  property: Property | AgencyAgentProperty;
  editorHref: string;
  ownerId?: string;
}) {
  const { demo, isAdmin } = useWorkspace();
  const [loaded, setLoaded] = useState<Property | undefined>(
    "owner_id" in property ? property : undefined,
  );
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const publication = usePropertyPublication({
    property: loaded,
    demo,
    isAdmin,
    lazyStatus: true,
    disabled: false,
    managedOwnerId: isAdmin ? loaded?.owner_id : undefined,
    agencyOwnerId: ownerId,
    returnUrl: `${editorHref}?checkout=return`,
    prepare: async () => loaded ?? null,
    onPublished: async () => {},
  });
  useEffect(() => {
    if (requested && loaded) {
      setRequested(false);
      void publication.offerVideo();
    }
  }, [requested, loaded, publication.offerVideo]);
  return (
    <>
      <button
        type="button"
        className="button secondary video-generation-button"
        disabled={property.status !== "published" || loading}
        title={
          property.status !== "published"
            ? "Publică mai întâi prezentarea gratuită"
            : undefined
        }
        onClick={async () => {
          setError("");
          setLoading(true);
          try {
            if (!loaded && ownerId)
              setLoaded(
                (await readAgencyProperty(ownerId, property.id)).property,
              );
            setRequested(true);
          } catch (reason) {
            setError(
              reason instanceof Error
                ? reason.message
                : "Proprietatea nu a putut fi încărcată.",
            );
          } finally {
            setLoading(false);
          }
        }}
      >
        <Film size={15} /> Generează video
      </button>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {publication.dialog}
    </>
  );
}
