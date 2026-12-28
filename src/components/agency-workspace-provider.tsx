"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  whiteLabelRequest,
  type AgencyAccess,
  type AgencyInvitationPreview,
} from "@/lib/white-label";

const AgencyWorkspace = createContext<{
  access: AgencyAccess | null;
  pendingAgencyName: string | null;
  loading: boolean;
  error: string;
  refresh: () => void;
}>({
  access: null,
  pendingAgencyName: null,
  loading: false,
  error: "",
  refresh: () => {},
});

export function useAgencyWorkspace() {
  return useContext(AgencyWorkspace);
}

export function AgencyWorkspaceProvider({
  accountId,
  managedOwnerId,
  pendingRegistration,
  invitationId,
  pendingEmail,
  onAgencyAccess,
  children,
}: {
  accountId: string | undefined;
  managedOwnerId?: string;
  pendingRegistration: boolean;
  invitationId: string | null;
  pendingEmail?: string;
  onAgencyAccess: () => void;
  children: ReactNode;
}) {
  const [access, setAccess] = useState<AgencyAccess | null>(null);
  const [pendingAgencyName, setPendingAgencyName] = useState<string | null>(
    null,
  );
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
    const signal = controller.signal;
    setLoading(true);
    setError("");
    async function loadAccess() {
      const current = await whiteLabelRequest<AgencyAccess>(
        "white_label_access",
        undefined,
        signal,
        managedOwnerId,
      );
      if (
        managedOwnerId ||
        pendingRegistration ||
        !invitationId ||
        !current?.invitations?.some((invite) => invite.id === invitationId)
      )
        return current;

      try {
        await whiteLabelRequest(
          "white_label_accept",
          { p_invitation: invitationId },
          AbortSignal.any([signal, AbortSignal.timeout(6000)]),
        );
      } catch {
        // Re-read access in case another tab accepted at the same time.
      }
      return whiteLabelRequest<AgencyAccess>(
        "white_label_access",
        undefined,
        signal,
      );
    }
    const preview =
      !managedOwnerId && pendingEmail && invitationId
        ? whiteLabelRequest<AgencyInvitationPreview | null>(
            "white_label_invitation_preview",
            { p_invitation: invitationId },
            signal,
          ).catch(() => null)
        : null;
    void Promise.all([loadAccess(), preview])
      .then(([result, invitation]) => {
        if (signal.aborted) return;
        if (result?.agency && !managedOwnerId) onAgencyAccess();
        setAccess(result);
        setPendingAgencyName(
          invitation &&
            invitation.email.toLowerCase() ===
              pendingEmail?.trim().toLowerCase()
            ? invitation.agency_name
            : null,
        );
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [
    accountId,
    managedOwnerId,
    pendingRegistration,
    pendingEmail,
    invitationId,
    onAgencyAccess,
    revision,
  ]);

  return (
    <AgencyWorkspace.Provider
      value={{
        access: accountId ? access : null,
        pendingAgencyName:
          accountId && pendingRegistration ? pendingAgencyName : null,
        loading: Boolean(accountId) && loading,
        error: accountId ? error : "",
        refresh: () => setRevision((value) => value + 1),
      }}
    >
      {children}
    </AgencyWorkspace.Provider>
  );
}
