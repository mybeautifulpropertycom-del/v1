"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { BrandSymbol } from "./brand-symbol";
import {
  confirmationCredentials,
  confirmationRedirect,
  legacySignupRedirect,
} from "@/lib/account-confirmation";
import { getSupabase } from "@/lib/supabase";
import {
  finishAgencyRegistration,
  hasSavedAgencyRegistration,
} from "@/lib/agency-registration";
import {
  agencyPath,
  agencyProfilePath,
  confirmedAgencyInvitation,
  whiteLabelRequest,
  type AgencyAccess,
} from "@/lib/white-label";
import type { User } from "@supabase/supabase-js";

async function confirmedWorkspace(user: User) {
  if (confirmedAgencyInvitation(user)) return agencyProfilePath;
  // Accounts created before the invitation was saved still have an inbox.
  try {
    if (hasSavedAgencyRegistration(user)) {
      await finishAgencyRegistration();
      return agencyPath;
    }
    const access = await whiteLabelRequest<AgencyAccess>(
      "white_label_access",
      undefined,
      AbortSignal.timeout(4000),
    );
    if (access?.agency?.role === "manager" || access?.invitations?.length)
      return agencyPath;
  } catch {
    // A White Label lookup should not prevent access to the workspace.
  }
  return "/panou";
}

export function ConfirmEmail() {
  const router = useRouter();
  const started = useRef(false);
  const submitting = useRef(false);
  const [checking, setChecking] = useState(true);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [email, setEmail] = useState("");
  const [emailChange, setEmailChange] = useState(false);
  const [canRetry, setCanRetry] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const supabase = getSupabase();
    if (!supabase) {
      setMessage("Verificarea prin e-mail nu este disponibilă momentan.");
      setChecking(false);
      return;
    }
    async function confirm() {
      const url = new URL(window.location.href);
      const credentials = confirmationCredentials(url);
      const fragment = new URLSearchParams(url.hash.slice(1));
      const legacySession = fragment.has("access_token");
      setEmailChange(
        (fragment.get("type") ?? url.searchParams.get("type")) ===
          "email_change",
      );
      try {
        if (credentials) {
          const { data, error } = await supabase!.auth.verifyOtp(credentials);
          if (
            error?.name === "AuthRetryableFetchError" ||
            (error?.status ?? 0) >= 500
          ) {
            setMessage("Verificarea prin e-mail nu răspunde momentan.");
            setCanRetry(true);
            setChecking(false);
            return;
          }
          window.history.replaceState(window.history.state, "", url.pathname);
          if (!error && data.session) {
            router.replace(await confirmedWorkspace(data.session.user));
            return;
          }
          setMessage("Linkul a expirat sau a fost deja folosit.");
        }
        // Supabase also supports older links that deliver a session in the URL.
        const {
          data: { user },
        } = await supabase!.auth.getUser();
        if (
          legacySession &&
          user &&
          !user.is_anonymous &&
          user.email_confirmed_at
        ) {
          router.replace(await confirmedWorkspace(user));
          return;
        }
        if (user?.is_anonymous && user.new_email)
          setPendingEmail(user.new_email);
        if (!credentials && (url.hash || url.search))
          setMessage("Linkul de confirmare nu mai este disponibil.");
      } catch {
        setMessage("Nu am putut verifica linkul momentan.");
        setCanRetry(Boolean(credentials));
      }
      setChecking(false);
    }
    void confirm();
  }, [router]);

  async function resend(event: React.FormEvent) {
    event.preventDefault();
    const supabase = getSupabase();
    if (!supabase || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setMessage("");
    setSent("");
    const emailRedirectTo = confirmationRedirect(window.location.origin);
    try {
      const { error } = pendingEmail
        ? await supabase.auth.updateUser(
            { email: pendingEmail },
            { emailRedirectTo },
          )
        : await supabase.auth.resend({
            type: "signup",
            email: email.trim().toLowerCase(),
            options: {
              emailRedirectTo: legacySignupRedirect(window.location.origin),
            },
          });
      if (error) throw error;
      setSent(
        pendingEmail
          ? "Am solicitat un link nou. Verifică e-mailul și folderul Spam."
          : "Dacă există o înregistrare în așteptare pentru această adresă, vei primi un link nou.",
      );
    } catch (error) {
      const status =
        error && typeof error === "object" && "status" in error
          ? error.status
          : null;
      setMessage(
        status === 429
          ? "Au fost solicitate prea multe linkuri. Așteaptă puțin și încearcă din nou."
          : "Linkul nu a putut fi solicitat. Încearcă din nou în câteva momente.",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (checking)
    return (
      <main className="state-screen" aria-busy="true">
        <BrandSymbol />
        <LoaderCircle className="spin" aria-hidden="true" />
        <p role="status">Se verifică linkul…</p>
      </main>
    );
  return (
    <main className="state-screen">
      <BrandSymbol />
      <h1>Acces la cont</h1>
      {message && <p role="alert">{message}</p>}
      {sent && <p role="status">{sent}</p>}
      {canRetry ? (
        <button
          className="button primary"
          onClick={() => window.location.reload()}
        >
          Încearcă din nou
        </button>
      ) : emailChange && !pendingEmail ? (
        <p>
          Poți cere un link nou din browserul în care ai început înregistrarea.
        </p>
      ) : (
        <form className="form-card confirmation-resend" onSubmit={resend}>
          {!pendingEmail && (
            <label>
              Adresă de e-mail
              <input
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
          )}
          <button className="button primary" disabled={busy}>
            {busy ? "Se trimite…" : "Trimite un link nou"}
          </button>
        </form>
      )}
      <Link href={pendingEmail ? "/panou" : "/autentificare"}>
        {pendingEmail ? "Înapoi la panou" : "Autentificare"}
      </Link>
    </main>
  );
}
