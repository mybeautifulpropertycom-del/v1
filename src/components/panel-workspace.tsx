"use client";

import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { AdminManagedWorkspace } from "./admin-managed-workspace";
import { Shell } from "./shell";

export function PanelWorkspace({ children }: { children: ReactNode }) {
  const { ownerId } = useParams<{ ownerId?: string }>();
  const shell = <Shell>{children}</Shell>;
  return ownerId ? (
    <AdminManagedWorkspace ownerId={ownerId}>{shell}</AdminManagedWorkspace>
  ) : (
    shell
  );
}
