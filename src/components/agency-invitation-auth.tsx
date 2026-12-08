"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Auth } from "./auth";
import { getSupabase } from "@/lib/supabase";
import {
  agencyInvitationFragment,
  agencyInvitationPath,
  type AgencyInvitationPreview,
} from "@/lib/white-label";

export function AgencyInvitationAuth() {
  const [invitation, setInvitation] = useState<AgencyInvitationPreview | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const id = fragment.get(agencyInvitationFragment);
    if (!id) {
      setLoading(false);
      return;
    }

    const supabase = getSupabase();
    if (
      !supabase ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
    ) {
      setError("Invitația nu este disponibilă. Cere agenției un link nou.");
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
        if (data) setInvitation(data as AgencyInvitationPreview);
        else
          setError(
            "Invitația a expirat sau a fost retrasă. Cere agenției un link nou.",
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
        <a href={agencyInvitationPath}>Mergi la accesul pentru agenți</a>
        <Link href="/">Înapoi la pagina principală</Link>
      </main>
    );
  return (
    <Auth
      agencyInvitation
      invitation={invitation}
      initialMode={invitation?.existing_account ? "login" : "signup"}
      redirectAuthenticated
    />
  );
}
