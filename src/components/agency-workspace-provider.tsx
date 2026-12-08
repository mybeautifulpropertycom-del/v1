"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { whiteLabelRequest, type AgencyAccess } from "@/lib/white-label";

const AgencyWorkspace = createContext<{
  access: AgencyAccess | null;
  loading: boolean;
  error: string;
  refresh: () => void;
}>({ access: null, loading: false, error: "", refresh: () => {} });

export function useAgencyWorkspace() {
  return useContext(AgencyWorkspace);
}

export function AgencyWorkspaceProvider({
  accountId,
  pendingRegistration,
  children,
}: {
  accountId: string | undefined;
  pendingRegistration: boolean;
  children: ReactNode;
}) {
  const [access, setAccess] = useState<AgencyAccess | null>(null);
  const [loading, setLoading] = useState(Boolean(accountId));
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!accountId) return;
    const refreshVisible = () => {
      if (document.visibilityState === "visible")
        setRevision((value) => value + 1);
    };
    document.addEventListener("visibilitychange", refreshVisible);
    return () =>
      document.removeEventListener("visibilitychange", refreshVisible);
  }, [accountId]);

  useEffect(() => {
    if (!accountId) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void whiteLabelRequest<AgencyAccess>(
      "white_label_access",
      undefined,
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) setAccess(result);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accountId, pendingRegistration, revision]);

  return (
    <AgencyWorkspace.Provider
      value={{
        access: accountId ? access : null,
        loading: Boolean(accountId) && loading,
        error: accountId ? error : "",
        refresh: () => setRevision((value) => value + 1),
      }}
    >
      {children}
    </AgencyWorkspace.Provider>
  );
}
