"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { adminRequest } from "@/lib/admin-client";
import { propertyWorkspacePaths } from "@/lib/property-workspace-paths";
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
}: {
  selected?: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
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
  }, [page, search]);
  function changePage(next: number) {
    setPage(next);
    setError("");
    setLoading(true);
  }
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
        <h2 id="admin-account-picker-title">Alege un cont</h2>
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
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          value={search}
          aria-label="Caută conturi"
          placeholder="Nume, e-mail sau agenție"
          onChange={(event) => {
            setSearch(event.target.value);
            changePage(0);
          }}
        />
      </label>
      <div className="admin-account-results" aria-busy={loading}>
        {loading ? (
          <p role="status">Se caută conturile…</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : !accounts.length ? (
          <p>Nu am găsit conturi.</p>
        ) : (
          <ul>
            {accounts.map((account) => {
              const label =
                account.profile_role === "owner"
                  ? "Proprietar"
                  : "Agent imobiliar";
              const identity = (
                <span>
                  <strong>{account.name || account.login_email}</strong>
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
                      href={propertyWorkspacePaths(account.id).home}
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
