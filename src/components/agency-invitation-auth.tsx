"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Auth } from "./auth";
import { getSupabase } from "@/lib/supabase";
import {
  agencyInvitationFragment,
  agencyInvitationProofFragment,
  isAgencyInvitationId,
  type AgencyInvitationPreview,
} from "@/lib/white-label";

export function AgencyInvitationAuth() {
  const [invitation, setInvitation] = useState<AgencyInvitationPreview | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [invitationProof, setInvitationProof] = useState<string | null>(null);

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const id = fragment.get(agencyInvitationFragment);
    if (!id) {
      setLoading(false);
      return;
    }
    setInvitationProof(fragment.get(agencyInvitationProofFragment));

    const supabase = getSupabase();
    if (!supabase || !isAgencyInvitationId(id)) {
      setError("Invitația nu este disponibilă.");
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const { data, error: failure } = await supabase
          .rpc("white_label_invitation_preview", { p_invitation: id })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (failure?.code === "PGRST202") return;
        if (failure) throw failure;
        if (data)
          setInvitation({
            ...(data as Omit<AgencyInvitationPreview, "id">),
            id,
          });
        else
          setError(
            "Acest link de invitație nu mai este activ. Dacă ai acceptat invitația, poți intra în contul tău.",
          );
      } catch {
        if (!controller.signal.aborted)
          setError(
            "Invitația nu a putut fi deschisă. Reîncarcă pagina și încearcă din nou.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  if (loading)
    return (
      <main className="state-screen">
        <p role="status">Se verifică invitația…</p>
      </main>
    );
  if (error)
    return (
      <main className="state-screen">
        <h1>Invitație agenție</h1>
        <p role="alert">{error}</p>
        <Link href="/autentificare">Intră în cont</Link>
        <Link href="/">Înapoi la pagina principală</Link>
      </main>
    );
  return (
    <Auth
      agencyInvitation
      invitation={invitation}
      invitationProof={invitationProof}
      initialMode={invitation?.existing_account ? "login" : "signup"}
      redirectAuthenticated
    />
  );
}
