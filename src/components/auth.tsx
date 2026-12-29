"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Brand } from "./brand";
import { photos } from "@/lib/demo";
import { trackAccountSignup } from "@/lib/ad-conversions";
import {
  agencyInvitationMetadataKey,
  agencyPath,
  agencyProfilePath,
  savedAgencyInvitationId,
  whiteLabelRequest,
  type AgencyInvitationPreview,
} from "@/lib/white-label";
import { getSupabase } from "@/lib/supabase";
import {
  AgencyRegistrationError,
  registerAgency,
} from "@/lib/agency-registration";
import {
  confirmationPath,
  confirmationRedirect,
  legacySignupRedirect,
} from "@/lib/account-confirmation";

class InvitationRegistrationError extends Error {}

export function Auth({
  resetPassword = false,
  initialMode = "login",
  redirectAuthenticated = false,
  publishListing = false,
  agencyInvitation = false,
  invitation = null,
  invitationProof = null,
  registration,
}: {
  resetPassword?: boolean;
  initialMode?: "login" | "signup";
  redirectAuthenticated?: boolean;
  publishListing?: boolean;
  agencyInvitation?: boolean;
  invitation?: AgencyInvitationPreview | null;
  invitationProof?: string | null;
  registration?: "choice" | "agency";
}) {
  const [mode, setMode] = useState<"login" | "signup" | "forgot">(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState(invitation?.email || "");
  const [password, setPassword] = useState("");
  const [signupType, setSignupType] = useState(
    registration === "agency" ? "agency" : "individual",
  );
  const [agencyName, setAgencyName] = useState("");
  const [agencyLogo, setAgencyLogo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [canResend, setCanResend] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [otherAccount, setOtherAccount] = useState(false);
  const submitting = useRef(false);
  const router = useRouter();
  const supabase = getSupabase();
  const showRegistrationChoice = registration === "choice";
  const agencySignup = Boolean(
    registration && mode === "signup" && signupType === "agency",
  );
  const destination = agencyInvitation
    ? invitation
      ? agencyProfilePath
      : agencyPath
    : publishListing
      ? "/panou/proprietati/noua"
      : "/panou";
  const joinAgency = useCallback(
    async (id: string) => {
      await whiteLabelRequest(
        "white_label_accept",
        { p_invitation: id },
        AbortSignal.timeout(6000),
      );
      router.replace(agencyProfilePath);
    },
    [router],
  );

  async function registerInvitedAccount(
    invitation: AgencyInvitationPreview,
    proof: string,
    fullName: string,
  ) {
    const response = await fetch("/api/agency/invitations/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        invitationId: invitation.id,
        proof,
        name: fullName,
        password,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok && response.status !== 409) {
      const { error } = await response.json();
      throw new InvitationRegistrationError(error);
    }
    // A previous attempt can create the account before the browser signs in.
    const { data, error } = await supabase!.auth.signInWithPassword({
      email: invitation.email,
      password,
    });
    if (error || !data.session || !data.user) throw error ?? new Error();
    if (response.ok) trackAccountSignup(data.user.id, "agency_agent");
    await joinAgency(invitation.id);
  }
  useEffect(() => {
    if (!redirectAuthenticated || resetPassword || !supabase) return;
    let active = true;
    void supabase.auth
      .getUser()
      .then(async ({ data: { user } }) => {
        if (!active || !user || (user.is_anonymous && !user.new_email)) return;
        const accountEmail = user.is_anonymous ? user.new_email : user.email;
        if (invitation && accountEmail?.toLowerCase() !== invitation.email) {
          setOtherAccount(true);
          return;
        }
        if (invitation && !user.is_anonymous && user.email_confirmed_at) {
          setBusy(true);
          await joinAgency(invitation.id);
          return;
        }
        router.replace(
          destination === "/panou" &&
            user.is_anonymous &&
            savedAgencyInvitationId(user)
            ? agencyProfilePath
            : destination,
        );
      })
      .catch(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [
    destination,
    invitation,
    joinAgency,
    redirectAuthenticated,
    resetPassword,
    router,
    supabase,
  ]);
  useEffect(() => {
    if (!resetPassword || !supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        (event === "PASSWORD_RECOVERY" || event === "INITIAL_SESSION") &&
        session
      )
        setRecoveryReady(true);
    });
    return () => subscription.unsubscribe();
  }, [resetPassword, supabase]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setCanResend(false);
    setMessage("");
    try {
      if (resetPassword) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        router.replace("/panou");
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          // Keep the existing Supabase allow-list entry; Next redirects it to Romanian.
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setMessage(
          "Dacă există un cont cu acest e-mail, vei primi un link de resetare. Verifică mesajele primite.",
        );
      } else if (mode === "signup") {
        if (agencySignup) {
          const result = await registerAgency(
            supabase,
            { name, agency: agencyName, email, password, logo: agencyLogo },
            window.location.origin,
            (accountId) => trackAccountSignup(accountId, "agency"),
          );
          if (result === "registered") router.replace(agencyPath);
          else {
            setMessage(
              "Verifică e-mailul pentru a confirma adresa și a deschide panoul agenției.",
            );
            setCanResend(true);
          }
          return;
        }
        const address = email.trim().toLowerCase();
        const fullName = name.trim();
        if (fullName.length < 2) {
          setError("Adaugă numele și prenumele.");
          return;
        }
        const emailRedirectTo = confirmationRedirect(window.location.origin);
        const registrationData = {
          name: fullName,
          ...(invitation && { [agencyInvitationMetadataKey]: invitation.id }),
        };
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const account = session?.user;
        const accountEmail = account?.is_anonymous
          ? account.new_email
          : account?.email;
        if (
          invitation &&
          accountEmail &&
          accountEmail.toLowerCase() !== invitation.email
        ) {
          setOtherAccount(true);
          return;
        }
        if (session?.user && !session.user.is_anonymous) {
          if (invitation) await joinAgency(invitation.id);
          else router.replace(destination);
          return;
        }
        if (invitation && invitationProof && !account?.new_email) {
          await registerInvitedAccount(invitation, invitationProof, fullName);
          return;
        }
        if (!session) {
          const { error } = await supabase.auth.signInAnonymously({
            options: { data: { name: fullName } },
          });
          if (error?.code === "anonymous_provider_disabled") {
            const signup = await supabase.auth.signUp({
              email: address,
              password,
              options: {
                data: registrationData,
                emailRedirectTo: legacySignupRedirect(window.location.origin),
              },
            });
            if (signup.error) throw signup.error;
            const { user, session: signupSession } = signup.data;
            // Supabase may return an obfuscated user with no identities for
            // an existing account when email confirmation is enabled.
            if (user && (signupSession || user.identities?.length))
              trackAccountSignup(user.id);
            if (signupSession) router.replace(destination);
            else {
              setMessage(
                "Ți-am trimis un e-mail pentru a finaliza înregistrarea.",
              );
              setCanResend(true);
            }
            return;
          }
          if (error) throw error;
        }
        const {
          data: { user },
          error,
        } = await supabase.auth.updateUser(
          { email: address, password, data: registrationData },
          { emailRedirectTo },
        );
        if (
          error &&
          !(
            error.code === "same_password" &&
            session?.user.new_email === address
          )
        )
          throw error;
        if (!error && user && !session?.user.new_email)
          trackAccountSignup(user.id);
        router.replace(destination);
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        if (invitation) await joinAgency(invitation.id);
        else router.replace(destination);
      }
    } catch (e) {
      const code =
        e && typeof e === "object" && "code" in e ? String(e.code) : "";
      const errors: Record<string, string> = {
        invalid_credentials: "Adresa de e-mail sau parola este incorectă.",
        email_not_confirmed:
          "Confirmă adresa de e-mail înainte de autentificare.",
        weak_password: "Alege o parolă mai sigură, de cel puțin 8 caractere.",
        user_already_exists: "Există deja un cont cu această adresă de e-mail.",
        email_exists: "Există deja un cont cu această adresă de e-mail.",
        over_email_send_rate_limit:
          "Au fost trimise prea multe e-mailuri. Așteaptă puțin și încearcă din nou.",
        over_request_rate_limit:
          "Prea multe încercări. Așteaptă puțin și încearcă din nou.",
        same_password: "Parola nouă trebuie să fie diferită de cea actuală.",
        otp_expired:
          "Linkul a expirat. Solicită un nou e-mail de confirmare sau resetare.",
      };
      setError(
        errors[code] ||
          (e instanceof InvitationRegistrationError ||
          e instanceof AgencyRegistrationError
            ? e.message
            : "") ||
          "Nu am putut finaliza solicitarea. Verifică datele și conexiunea, apoi încearcă din nou.",
      );
      setCanResend(
        [
          "email_not_confirmed",
          "user_already_exists",
          "email_exists",
          "otp_expired",
        ].includes(code),
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  function changeMode(next: typeof mode) {
    setMode(next);
    if (agencyInvitation) setPassword("");
    setError("");
    setCanResend(false);
    setMessage("");
  }
  async function switchInvitationAccount() {
    if (!supabase || busy) return;
    setBusy(true);
    setError("");
    try {
      const { error: signOutError } = await supabase.auth.signOut({
        scope: "local",
      });
      if (signOutError) throw signOutError;
      setPassword("");
      setOtherAccount(false);
    } catch {
      setError(
        "Nu am putut schimba contul. Redeschide invitația într-o fereastră privată.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-layout">
      <div className="login-visual">
        <img src={photos.villa} alt="O locuință modernă, atent amenajată" />
        <Link href="/">
          <Brand light />
        </Link>
        <div>
          {agencySignup ? (
            <>
              <h1>Prezintă proprietățile sub sigla agenției tale.</h1>
              <p>
                Gestionează echipa, proprietățile și cererile de vizionare din
                același panou.
              </p>
            </>
          ) : (
            <>
              <h1>Vinde sau închiriază o proprietate de 10 ori mai repede.</h1>
              <p>
                Vinzi sau închiriezi o proprietate? Îți oferim cea mai eficientă
                modalitate de a o prezenta, promova și vinde.
              </p>
            </>
          )}
        </div>
        <span className="eyebrow">
          {agencySignup
            ? "PENTRU AGENȚII IMOBILIARE"
            : "PENTRU AGENȚI IMOBILIARI ȘI PROPRIETARI"}
        </span>
      </div>
      <main className="login-panel">
        <div className="auth-card">
          <h2
            className={
              !resetPassword && supabase && mode === "signup"
                ? "auth-signup-title"
                : undefined
            }
          >
            {resetPassword
              ? "Resetează parola"
              : !supabase
                ? "Descoperă aplicația."
                : mode === "signup"
                  ? agencySignup
                    ? "Creează contul agenției"
                    : agencyInvitation
                      ? "Creează-ți contul de agent"
                      : showRegistrationChoice
                        ? "Publică anunțul imobiliar"
                        : "Pune proprietatea în valoare"
                  : mode === "forgot"
                    ? "Recuperează accesul la cont."
                    : "Bine ai venit."}
          </h2>
          <p>
            {!supabase
              ? "Descoperă Următoarea Proprietate. Următoarea ta proprietate este la doar câteva clicuri distanță."
              : resetPassword
                ? "Alege o parolă nouă pentru contul tău."
                : invitation
                  ? mode === "signup"
                    ? invitationProof
                      ? `Invitație de la ${invitation.agency_name}. Setează numele și parola pentru a intra în echipă.`
                      : `Invitație de la ${invitation.agency_name}. Vei intra în echipă după confirmarea adresei de e-mail.`
                    : `Invitație de la ${invitation.agency_name}.`
                  : mode === "signup"
                    ? agencySignup
                      ? "Completează datele agenției pentru a accesa panoul White Label."
                      : agencyInvitation
                        ? "Introdu numele tău și alege o parolă pentru contul de agent."
                        : showRegistrationChoice
                          ? "Creează un cont și publică anunțuri imobiliare cu fotografii sau video."
                          : "Creează un cont și publică gratuit anunțuri cu fotografii."
                    : mode === "forgot"
                      ? "Introdu adresa de e-mail și îți trimitem un link de resetare a parolei."
                      : agencyInvitation
                        ? "Folosește adresa de e-mail indicată de agenție."
                        : "Autentifică-te în contul tău."}
          </p>
          {!supabase ? (
            <div className="auth-demo-note">
              <p>
                Ești în modul demonstrativ. Explorează designurile, editează
                proprietăți și salvează modificările în acest browser. Conturile
                reale și distribuirea publică sunt disponibile după conectarea
                serviciului Supabase.
              </p>
              <Link href={destination} className="button primary full-button">
                Explorează versiunea demo <ArrowRight size={17} />
              </Link>
            </div>
          ) : otherAccount ? (
            <div className="auth-demo-note">
              <p>
                În acest browser este conectat un alt cont. Continuă cu adresa
                din invitație.
              </p>
              <button
                type="button"
                className="button primary full-button"
                disabled={busy}
                onClick={() => void switchInvitationAccount()}
              >
                Schimbă contul
              </button>
            </div>
          ) : (
            <form onSubmit={submit}>
              {showRegistrationChoice && mode === "signup" && (
                <fieldset className="auth-registration-type" disabled={busy}>
                  <legend>Tipul contului</legend>
                  {(
                    [
                      ["individual", "Proprietar / Agent"],
                      ["agency", "Agenție imobiliară"],
                    ] as const
                  ).map(([type, label]) => (
                    <label key={type}>
                      <input
                        type="radio"
                        name="registration-type"
                        value={type}
                        checked={signupType === type}
                        onChange={() => {
                          setSignupType(type);
                          setError("");
                          setMessage("");
                          setCanResend(false);
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </fieldset>
              )}
              {!resetPassword && mode === "signup" && (
                <label>
                  {agencySignup ? "Nume și prenume" : "Nume complet"}
                  <input
                    required
                    minLength={2}
                    maxLength={100}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Numele și prenumele tău"
                  />
                </label>
              )}
              {agencySignup && (
                <label>
                  Numele agenției
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    autoComplete="organization"
                    value={agencyName}
                    onChange={(event) =>
                      setAgencyName(event.currentTarget.value)
                    }
                    placeholder="Numele agenției imobiliare"
                  />
                </label>
              )}
              {!resetPassword && (
                <label>
                  Adresă de e-mail
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    readOnly={Boolean(invitation)}
                    maxLength={254}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nume@email.ro"
                  />
                </label>
              )}
              {(resetPassword || mode !== "forgot") && (
                <label>
                  {agencyInvitation && mode === "signup"
                    ? "Alege o parolă"
                    : "Parolă"}
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete={
                      resetPassword || mode === "signup"
                        ? "new-password"
                        : "current-password"
                    }
                    value={password}
                    maxLength={128}
                    onChange={(e) => {
                      e.currentTarget.setCustomValidity("");
                      setPassword(e.currentTarget.value);
                    }}
                    onInvalid={(e) => {
                      const input = e.currentTarget;
                      input.setCustomValidity(
                        input.validity.tooShort
                          ? "Vă rugăm adăugați o parolă mai puternică formată din 8 sau mai multe caractere."
                          : "",
                      );
                    }}
                    placeholder="Cel puțin 8 caractere"
                  />
                </label>
              )}
              {!resetPassword && mode === "login" && (
                <button
                  type="button"
                  className="auth-forgot"
                  onClick={() => changeMode("forgot")}
                >
                  Ai uitat parola?
                </button>
              )}
              {agencySignup && (
                <div className="auth-agency-logo">
                  <label>
                    Sigla agenției (opțional)
                    <span className="localized-file-control">
                      <input
                        className="localized-file-input"
                        type="file"
                        aria-label="Sigla agenției"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={busy}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          if (file) setAgencyLogo(file);
                          event.currentTarget.value = "";
                        }}
                      />
                      <span
                        className="localized-file-button"
                        aria-hidden="true"
                      >
                        Alege fișier
                      </span>
                      <span className="localized-file-name" aria-live="polite">
                        {agencyLogo?.name ?? "Niciun fișier ales"}
                      </span>
                    </span>
                  </label>
                  {agencyLogo && (
                    <button
                      type="button"
                      className="text-button"
                      disabled={busy}
                      onClick={() => setAgencyLogo(null)}
                    >
                      Elimină sigla
                    </button>
                  )}
                  <small>JPG, PNG sau WebP, maximum 10 MB.</small>
                </div>
              )}
              <button
                className="button primary full-button"
                disabled={busy || (resetPassword && !recoveryReady)}
              >
                {busy
                  ? "Un moment…"
                  : resetPassword
                    ? "Salvează parola nouă"
                    : mode === "signup"
                      ? invitation
                        ? "Creează contul și acceptă invitația"
                        : agencySignup
                          ? "Creează contul agenției"
                          : "Creează contul"
                      : mode === "forgot"
                        ? "Trimite linkul de resetare"
                        : "Autentificare"}
                <ArrowRight size={16} />
              </button>
              {resetPassword && !recoveryReady && (
                <p className="inline-notice">
                  Deschide linkul de resetare din e-mail pentru a continua.
                </p>
              )}
            </form>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="auth-message" role="status">
              {message}
            </p>
          )}
          {canResend && (
            <Link href={confirmationPath} className="text-button">
              Cere un link nou
            </Link>
          )}
          {supabase && !resetPassword && !otherAccount && (
            <div className="auth-switch">
              {mode === "login" ? (
                <>
                  Nu ai încă un cont?{" "}
                  <button onClick={() => changeMode("signup")}>
                    Creează un cont
                  </button>
                </>
              ) : (
                <>
                  Ai deja un cont?{" "}
                  <button onClick={() => changeMode("login")}>
                    Autentificare
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <span className="login-panel-footer">
          {showRegistrationChoice
            ? "O PREZENTARE MAI PERSONALĂ PENTRU FIECARE PROPRIETATE"
            : "O PREZENTARE FRUMOASĂ PENTRU FIECARE PROPRIETATE"}
        </span>
      </main>
    </div>
  );
}
