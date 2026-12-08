"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { adminRequest } from "@/lib/admin-client";
import { propertyWorkspacePaths } from "@/lib/property-workspace-paths";
import {
  agencyAgentPath,
  whiteLabelRequest,
  type AgencyTeam,
} from "@/lib/white-label";
import type { Profile } from "@/lib/model";

type Account = {
  id: string;
  name: string;
  login_email: string;
  profile_role?: Profile["profile_role"];
  deleting?: boolean;
};

const pageSize = 25;

export function AdminAccountPicker({
  selected,
  onClose,
  agency = false,
}: {
  selected?: string;
  onClose: () => void;
  agency?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (agency) {
      const controller = new AbortController();
      void whiteLabelRequest<AgencyTeam>(
        "white_label_team",
        undefined,
        controller.signal,
      )
        .then(({ members }) => {
          if (!controller.signal.aborted)
            setAccounts(
              members.map(({ id, name, email }) => ({
                id,
                name,
                login_email: email ?? "",
              })),
            );
        })
        .catch((cause) => {
          if (!controller.signal.aborted) setError(cause.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
      return () => controller.abort();
    }
  }, [agency]);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
    if (agency) return;
    let active = true;
    const timer = setTimeout(
      () => {
        const params = new URLSearchParams({
          managed: "1",
          page: String(page),
          search,
        });
        void adminRequest(`accounts?${params}`)
          .then((result) => {
            if (!active) return;
            setAccounts(result.accounts);
            setTotal(result.total);
          })
          .catch((cause) => {
            if (active) setError(cause.message);
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      },
      search ? 220 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [page, search, agency]);
  function changePage(next: number) {
    setPage(next);
    setError("");
    setLoading(true);
  }
  const term = search.trim().toLocaleLowerCase("ro-RO");
  const visible = agency
    ? accounts.filter(({ name, login_email }) =>
        `${name} ${login_email}`.toLocaleLowerCase("ro-RO").includes(term),
      )
    : accounts;
  return (
    <dialog
      ref={dialog}
      className="admin-account-picker"
      aria-labelledby="admin-account-picker-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id="admin-account-picker-title">
          {agency ? "Alege un agent" : "Alege un cont"}
        </h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Închide alegerea contului"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      {selected && (
        <a className="text-button" href="/panou">
          Înapoi la contul meu <ArrowRight size={16} />
        </a>
      )}
      <label className="admin-account-search">
        <input
          type="search"
          value={search}
          aria-label={agency ? "Caută agenți" : "Caută conturi"}
          placeholder={agency ? "Nume sau e-mail" : "Nume, e-mail sau agenție"}
          onChange={(event) => {
            setSearch(event.target.value);
            if (!agency) changePage(0);
          }}
        />
        <Search size={17} aria-hidden="true" />
      </label>
      <div className="admin-account-results" aria-busy={loading}>
        {loading ? (
          <p role="status">
            {agency ? "Se încarcă agenții…" : "Se caută conturile…"}
          </p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : !visible.length ? (
          <p>{agency ? "Nu am găsit agenți." : "Nu am găsit conturi."}</p>
        ) : (
          <ul>
            {visible.map((account) => {
              const label =
                account.profile_role === "owner"
                  ? "Proprietar"
                  : "Agent imobiliar";
              const identity = (
                <span>
                  <strong>
                    {account.name || account.login_email || label}
                  </strong>
                  {account.name && <small>{account.login_email}</small>}
                </span>
              );
              return (
                <li key={account.id}>
                  {account.deleting ? (
                    <div className="admin-account-choice">
                      {identity}
                      <small>Ștergere în curs</small>
                    </div>
                  ) : (
                    <a
                      className="admin-account-choice"
                      href={
                        agency
                          ? agencyAgentPath(account.id)
                          : propertyWorkspacePaths(account.id).home
                      }
                      aria-current={
                        account.id === selected ? "page" : undefined
                      }
                    >
                      {identity}
                      <small>{label}</small>
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {total > pageSize && (
        <div className="admin-pagination" aria-label="Paginarea conturilor">
          <span>
            Pagina {page + 1} din {Math.ceil(total / pageSize)}
          </span>
          <button
            type="button"
            className="button secondary"
            disabled={loading || page === 0}
            onClick={() => changePage(page - 1)}
          >
            Anterioară
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={loading || (page + 1) * pageSize >= total}
            onClick={() => changePage(page + 1)}
          >
            Următoare
          </button>
        </div>
      )}
    </dialog>
  );
}
