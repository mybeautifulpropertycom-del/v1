"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Building2,
  ImageIcon,
  UserMinus,
  UsersRound,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  agencyAgentPath,
  agencyProfilePath,
  sendAgencyInvitation,
  whiteLabelRequest,
  type Agency,
  type AgencyTeam,
} from "@/lib/white-label";
import { AgencyWordmark } from "./agency-wordmark";
import { PropertyAgencyLogo } from "./property-agency-logo";
import { useAgencyWorkspace } from "./agency-workspace-provider";
import { useWorkspace } from "./workspace-provider";
import { DeleteAction } from "./delete-action";
import { agencyPublicPath, isAgencyPublicSlug } from "@/lib/agency-public-page";
import { confirmationPath } from "@/lib/account-confirmation";
import { propertyWorkspacePaths } from "@/lib/property-workspace-paths";

const tabs = [
  { key: "team", title: "Echipă", icon: UsersRound },
  { key: "properties", title: "Proprietățile echipei", icon: Building2 },
  { key: "brand", title: "Identitate vizuală", icon: ImageIcon },
] as const;

const expiration = new Intl.DateTimeFormat("ro-RO", {
  day: "numeric",
  month: "long",
  timeZone: "Europe/Bucharest",
});

function AgencyHeading({
  agency,
  description,
}: {
  agency: Agency;
  description: string;
}) {
  return (
    <header className="agency-page-heading">
      {agency.logo_path ? (
        <span aria-hidden="true">
          <AgencyWordmark brand={agency} adaptToBackground />
        </span>
      ) : (
        <span className="section-icon" aria-hidden="true">
          <Building2 size={24} />
        </span>
      )}
      <div>
        <h1>{agency.name}</h1>
        <p>{description}</p>
      </div>
    </header>
  );
}

export function AgencyWorkspacePage() {
  const router = useRouter();
  const {
    access,
    pendingAgencyName,
    loading,
    error: loadError,
    refresh,
  } = useAgencyWorkspace();
  const { pendingRegistration, managedOwnerId } = useWorkspace();
  const accountPaths = propertyWorkspacePaths(managedOwnerId);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (pendingAgencyName && !access?.agency) router.replace(agencyProfilePath);
  }, [access?.agency, pendingAgencyName, router]);

  async function accept(id: string) {
    if (accepting) return;
    setAccepting(true);
    setError("");
    try {
      await whiteLabelRequest("white_label_accept", { p_invitation: id });
      window.location.assign(agencyProfilePath);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Invitația nu a putut fi acceptată.",
      );
      setAccepting(false);
      refresh();
    }
  }

  if (loading && !access) return <p role="status">Se încarcă agenția…</p>;
  if (pendingAgencyName && !access?.agency)
    return <p role="status">Se deschide profilul…</p>;
  if (loadError && !access)
    return (
      <p role="alert" className="inline-edit-error">
        {loadError}
      </p>
    );
  if (managedOwnerId && !access?.agency)
    return (
      <div className="state-screen">
        <h1>Contul selectat nu are acces White Label activ.</h1>
        <Link href="/panou/administrare">Înapoi la administrare</Link>
      </div>
    );
  if (access?.agency?.role === "manager")
    return <AgencyManagement agency={access.agency} />;

  if (access?.agency)
    return (
      <section className="agency-page">
        <AgencyHeading
          agency={access.agency}
          description="Faci parte din echipa agenției. Prezentările tale publice afișează identitatea acesteia."
        />
        <div className="agency-quick-links">
          <Link className="button primary" href={accountPaths.home}>
            Proprietățile mele
          </Link>
          {isAgencyPublicSlug(access.agency.public_slug) && (
            <Link
              className="button secondary"
              href={agencyPublicPath(access.agency.public_slug)}
              target="_blank"
              rel="noopener"
              prefetch={false}
            >
              Vezi proprietățile <ArrowUpRight size={16} />
            </Link>
          )}
          <Link
            className="button secondary"
            href={`${accountPaths.home}/mesaje`}
          >
            Mesaje, Calendar și CRM
          </Link>
        </div>
      </section>
    );

  return (
    <section className="agency-page">
      <header className="page-heading compact">
        <div>
          <h1>Invitații agenție</h1>
        </div>
      </header>
      {(error || loadError) && (
        <p role="alert" className="inline-edit-error">
          {error || loadError}
        </p>
      )}
      {access?.invitations?.length ? (
        <ul className="agency-list">
          {access.invitations.map((invite) => (
            <li key={invite.id}>
              <div>
                <strong>{invite.agency_name}</strong>
                <small>
                  Expiră la {expiration.format(new Date(invite.expires_at))}.
                </small>
              </div>
              <button
                type="button"
                className="button primary"
                disabled={accepting}
                onClick={() => void accept(invite.id)}
              >
                Intră în echipă
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="form-card agency-empty">
          <p>
            {pendingRegistration
              ? "Deschide mesajul de confirmare primit la înregistrarea contului."
              : "Nu ai invitații active pe adresa acestui cont."}
          </p>
        </div>
      )}
    </section>
  );
}

function AgencyManagement({ agency }: { agency: Agency }) {
  const fileStatusId = useId();
  const { refresh } = useAgencyWorkspace();
  const { uploadAvatar, notify, pendingRegistration, managedOwnerId } =
    useWorkspace();
  const [tab, setTab] = useState<(typeof tabs)[number]["key"]>("team");
  const [team, setTeam] = useState<AgencyTeam | null>(null);
  const [revision, setRevision] = useState(0);
  const [email, setEmail] = useState("");
  const [name, setName] = useState(agency.name);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [removeLogo, setRemoveLogo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    const refreshTeam = () => setRevision((value) => value + 1);
    window.addEventListener("focus", refreshTeam);
    return () => window.removeEventListener("focus", refreshTeam);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    void whiteLabelRequest<AgencyTeam>(
      "white_label_team",
      undefined,
      controller.signal,
      managedOwnerId,
    )
      .then((result) => {
        if (!controller.signal.aborted) setTeam(result);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setLoadError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [agency.id, managedOwnerId, revision]);

  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function manage(
    action: string,
    params: Record<string, unknown> | (() => Promise<Record<string, unknown>>),
    message: string,
  ) {
    if (submitting.current) return false;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await whiteLabelRequest(
        "white_label_manage",
        {
          p_action: action,
          ...(typeof params === "function" ? await params() : params),
        },
        undefined,
        managedOwnerId,
      );
      if (action === "brand") refresh();
      else setRevision((value) => value + 1);
      notify(message);
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Acțiunea nu a putut fi salvată.",
      );
      return false;
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function deliverInvitation(
    input: { email: string } | { invitationId: string },
  ) {
    if (submitting.current) return false;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await sendAgencyInvitation(input, managedOwnerId);
      setRevision((value) => value + 1);
      if (result.emailed) notify("Invitația a fost trimisă prin e-mail.");
      else
        setError(
          result.error ||
            "Invitația este salvată. Poți reîncerca trimiterea din listă.",
        );
      return result.saved;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Invitația nu a putut fi procesată.",
      );
      return false;
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await deliverInvitation({ email })) setEmail("");
  }

  async function saveBrand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await manage(
      "brand",
      async () => {
        const upload = file ? await uploadAvatar(file) : null;
        const logoPath = upload
          ? new URL(upload).pathname.split("/agent-avatars/")[1]
          : removeLogo
            ? null
            : agency.logo_path;
        if (upload && !logoPath)
          throw new Error("Sigla încărcată nu a putut fi găsită.");
        return { p_name: name, p_logo_path: logoPath };
      },
      "Identitatea agenției a fost actualizată.",
    );
    if (saved) {
      setFile(null);
      setRemoveLogo(false);
    }
  }

  return (
    <section className="agency-page">
      <AgencyHeading
        agency={agency}
        description="Administrează echipa și identitatea afișată pe prezentările agenției."
      />
      <nav className="agency-tabs" aria-label="Secțiunile agenției">
        {tabs.map(({ key, title, icon: Icon }) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => {
              setTab(key);
              setError("");
            }}
          >
            <Icon size={18} aria-hidden="true" /> {title}
          </button>
        ))}
        {isAgencyPublicSlug(agency.public_slug) && (
          <Link
            href={agencyPublicPath(agency.public_slug)}
            target="_blank"
            rel="noopener"
            prefetch={false}
          >
            <ArrowUpRight size={18} aria-hidden="true" /> Pagina agenției
          </Link>
        )}
      </nav>
      {error && (
        <p role="alert" className="inline-edit-error">
          {error}
        </p>
      )}
      {tab !== "brand" && loadError && (
        <p role="alert" className="inline-edit-error">
          {loadError}
        </p>
      )}
      {tab !== "brand" && loading && !team && (
        <p role="status">Se încarcă datele echipei…</p>
      )}
      {tab === "team" && (
        <div className="agency-panel">
          <form className="form-card agency-invite-form" onSubmit={invite}>
            <div>
              <h2>Invită un agent</h2>
              {pendingRegistration ? (
                <p>
                  Confirmă adresa de e-mail a agenției ca să poți trimite
                  invitații.{" "}
                  <Link href={confirmationPath}>Cere un link nou</Link>
                </p>
              ) : (
                <p>
                  Trimite invitația la adresa cu care agentul se va autentifica.
                </p>
              )}
            </div>
            <label>
              E-mailul agentului
              <input
                required
                type="email"
                maxLength={254}
                disabled={pendingRegistration}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <button
              type="submit"
              className="button primary"
              disabled={busy || pendingRegistration}
            >
              Trimite pe email
            </button>
          </form>
          {team && (
            <div className="agency-people">
              <section className="form-card">
                <h2>Agenți</h2>
                {team.members.length ? (
                  <ul className="agency-list">
                    {team.members.map((member) => (
                      <li key={member.id}>
                        <div>
                          <strong>
                            {member.name || member.email || "Agent imobiliar"}
                          </strong>
                          {member.email && <small>{member.email}</small>}
                        </div>
                        <Link
                          className="text-button"
                          href={
                            managedOwnerId
                              ? propertyWorkspacePaths(member.id).home
                              : agencyAgentPath(member.id)
                          }
                        >
                          Vezi spațiul de lucru <ArrowUpRight size={15} />
                        </Link>
                        <DeleteAction
                          disabled={busy}
                          icon={UserMinus}
                          actionText="Șterge agentul"
                          label={`Șterge agentul ${member.name || member.email || ""}`.trim()}
                          confirmation="Scoți agentul din echipă? Agentul își păstrează contul, proprietățile și leadurile. Sigla agenției dispare din prezentările lui."
                          onDelete={async () => {
                            await manage(
                              "remove_member",
                              { p_target: member.id },
                              "Agentul a fost scos din echipă.",
                            );
                          }}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Agenții apar aici după ce acceptă invitația.</p>
                )}
              </section>
              <section className="form-card">
                <h2>Invitații</h2>
                {team.invitations.length ? (
                  <ul className="agency-list">
                    {team.invitations.map((invitation) => {
                      const expired =
                        Date.parse(invitation.expires_at) <= Date.now();
                      return (
                        <li key={invitation.id}>
                          <div>
                            <strong>{invitation.email}</strong>
                            <small>
                              {expired
                                ? "Expirată"
                                : `Expiră la ${expiration.format(new Date(invitation.expires_at))}.`}
                            </small>
                          </div>
                          <div className="agency-row-actions">
                            <button
                              type="button"
                              className="text-button"
                              disabled={busy}
                              onClick={() =>
                                void deliverInvitation(
                                  expired
                                    ? { email: invitation.email }
                                    : { invitationId: invitation.id },
                                )
                              }
                            >
                              Trimite pe email
                            </button>
                            <button
                              type="button"
                              className="text-button"
                              disabled={busy}
                              onClick={() =>
                                void manage(
                                  "cancel_invitation",
                                  { p_target: invitation.id },
                                  "Invitația a fost retrasă.",
                                )
                              }
                            >
                              Retrage invitația
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p>Invitațiile create vor apărea aici.</p>
                )}
              </section>
            </div>
          )}
        </div>
      )}
      {tab === "properties" && team && (
        <section className="form-card agency-properties">
          <h2>Proprietățile echipei</h2>
          {team.properties.length ? (
            <ul className="agency-list">
              {team.properties.map((property) => (
                <li key={property.id}>
                  <div>
                    <strong>
                      {property.title || "Proprietate fără titlu"}
                    </strong>
                    <small>
                      {property.agent_name || "Agent imobiliar"} ·{" "}
                      {property.status === "published" ? "Publicată" : "Ciornă"}
                    </small>
                  </div>
                  {property.public_path && (
                    <Link
                      className="text-button"
                      href={property.public_path}
                      target="_blank"
                      rel="noopener"
                    >
                      Vezi prezentarea <ArrowUpRight size={15} />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p>Echipa nu are încă proprietăți.</p>
          )}
        </section>
      )}
      {tab === "brand" && (
        <form className="form-card agency-brand-form" onSubmit={saveBrand}>
          <div>
            <h2>Sigla agenției</h2>
            <p>
              Identitatea apare în panoul echipei și în prezentările publicate
              de agenți.
            </p>
          </div>
          <div className="agency-logo-preview">
            {previewUrl ? (
              <PropertyAgencyLogo
                key={previewUrl}
                src={previewUrl}
                alt="Previzualizarea siglei"
                width={156}
                height={42}
              />
            ) : (
              <AgencyWordmark
                adaptToBackground
                brand={{
                  name: name.trim() || agency.name,
                  logo_path: removeLogo ? null : agency.logo_path,
                }}
              />
            )}
          </div>
          <label>
            Numele agenției
            <input
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            Încarcă sigla
            <span className="localized-file-control">
              <input
                className="localized-file-input"
                aria-label="Încarcă sigla"
                aria-describedby={fileStatusId}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={busy}
                onChange={(event) => {
                  const next = event.currentTarget.files?.[0];
                  if (!next) return;
                  setFile(next);
                  setRemoveLogo(false);
                  event.currentTarget.value = "";
                }}
              />
              <span className="localized-file-button" aria-hidden="true">
                Alege fișier
              </span>
              <span
                className="localized-file-name"
                id={fileStatusId}
                aria-live="polite"
              >
                {file?.name || "Nici un fișier ales"}
              </span>
            </span>
            <small>PNG, JPG sau WebP, maximum 10 MB.</small>
          </label>
          <div className="agency-quick-links">
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? "Se salvează…" : "Salvează identitatea"}
            </button>
            {(file || (agency.logo_path && !removeLogo)) && (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  setFile(null);
                  setRemoveLogo(true);
                }}
              >
                Elimină sigla
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
