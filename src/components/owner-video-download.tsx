"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
export function OwnerVideoDownload({
  propertyId,
  ownerId,
}: {
  propertyId: string;
  ownerId?: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function download() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const client = getSupabase();
      const session = client
        ? (await client.auth.getSession()).data.session
        : null;
      if (!session) throw new Error("Autentifică-te pentru a descărca filmul.");
      const query = ownerId
        ? `?${new URLSearchParams({ owner: ownerId })}`
        : "";
      const response = await fetch(`/api/video/download${query}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ propertyId }),
        signal: AbortSignal.timeout(30000),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Descărcare indisponibilă.");
      const link = document.createElement("a");
      link.href = result.url;
      link.download = "my-beautiful-property.mp4";
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Descărcare indisponibilă. Încearcă din nou.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="delete-action-wrap">
      <button className="button secondary" onClick={download} disabled={busy}>
        <Download size={15} />
        {busy ? "Se pregătește descărcarea…" : "Descarcă filmul"}
      </button>
      {error && <small role="alert">{error}</small>}
    </span>
  );
}
