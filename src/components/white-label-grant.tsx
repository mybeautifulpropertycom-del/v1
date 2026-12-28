"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Building2, X } from "lucide-react";
import Link from "next/link";
import {
  managedAgencyPath,
  whiteLabelRequest,
  type AgencyGrant,
} from "@/lib/white-label";

export function WhiteLabelGrant({
  account,
  onClose,
}: {
  account: { id: string; email: string; agency: string; name: string };
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [grant, setGrant] = useState<AgencyGrant | null>(null);
  const [name, setName] = useState(account.agency || account.name);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void whiteLabelRequest<AgencyGrant | null>(
      "white_label_admin_account",
      { p_owner: account.id },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setGrant(result);
        setReady(true);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [account.id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setError("");
    try {
      const updated = await whiteLabelRequest<AgencyGrant>(
        "white_label_admin_account",
        {
          p_owner: account.id,
          p_active: !grant?.active,
          ...(!grant ? { p_name: name } : {}),
        },
      );
      setGrant(updated);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Accesul nu a putut fi actualizat.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="agency-grant-dialog"
      aria-labelledby="agency-grant-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="form-card-heading">
        <span className="section-icon">
          <Building2 size={21} />
        </span>
        <div>
          <h2 id="agency-grant-title">Acces White Label</h2>
          <p>{account.email || account.name}</p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Închide"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      {loading && <p role="status">Se verifică accesul…</p>}
      {error && (
        <p role="alert" className="inline-edit-error">
          {error}
        </p>
      )}
      {ready && (
        <form onSubmit={submit} className="agency-grant-form">
          {grant ? (
            <p role="status">
              <strong>{grant.name}</strong> ·{" "}
              {grant.active ? "Acces activ" : "Acces suspendat"}
            </p>
          ) : (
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
          )}
          {grant?.active && (
            <>
              <Link
                className="button primary"
                href={managedAgencyPath(account.id)}
                onClick={onClose}
              >
                Deschide White Label
              </Link>
              <p>
                Suspendarea oprește accesul la echipă și afișarea logo-ului pe
                prezentări.
              </p>
            </>
          )}
          <button
            type="submit"
            className={`button ${grant?.active ? "secondary" : "primary"}`}
            disabled={saving}
          >
            {saving
              ? "Se actualizează…"
              : grant?.active
                ? "Suspendă accesul"
                : grant
                  ? "Reactivează accesul"
                  : "Activează White Label"}
          </button>
        </form>
      )}
    </dialog>
  );
}
