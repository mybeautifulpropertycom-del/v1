"use client";

import Link from "next/link";
import { Plus, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { propertyWorkspacePaths } from "@/lib/property-workspace-paths";
import { profileErrors } from "@/lib/model";
import { PropertyCard } from "./dashboard";
import { useWorkspace, WorkspaceProvider } from "./workspace-provider";

export function AdminManagedWorkspace({
  ownerId,
  children,
}: {
  ownerId: string;
  children: ReactNode;
}) {
  const { isAdmin } = useWorkspace();
  if (!isAdmin)
    return (
      <div className="state-screen">
        <h1>Este necesar accesul de administrator.</h1>
        <Link href="/panou">Înapoi la spațiul de lucru</Link>
      </div>
    );
  return (
    <WorkspaceProvider key={ownerId} managedOwnerId={ownerId}>
      <ManagedAccountNotice />
      {children}
    </WorkspaceProvider>
  );
}

function ManagedAccountNotice() {
  const { profile } = useWorkspace();
  return (
    <aside className="managed-account-notice" aria-label="Contul administrat">
      <ShieldCheck size={19} aria-hidden="true" />
      <div>
        <strong>{profile.name || profile.email || "Cont selectat"}</strong>
        <small>
          {profile.profile_role === "owner" ? "Proprietar" : "Agent imobiliar"}
        </small>
      </div>
      <a href="/panou" className="text-button">
        Înapoi la contul meu
      </a>
    </aside>
  );
}

export function AdminManagedProperties() {
  const { profile, properties, managedOwnerId } = useWorkspace();
  const paths = propertyWorkspacePaths(managedOwnerId);
  return (
    <>
      <header className="page-heading compact">
        <div>
          <h1>Proprietățile contului</h1>
          {profileErrors(profile).length > 0 && (
            <p>
              Poți salva ciorne. Pentru publicare, contul trebuie să aibă nume,
              telefon și e-mail valide.
            </p>
          )}
        </div>
        <Link href={paths.edit("noua")} className="button primary">
          <Plus size={18} /> Adaugă o proprietate
        </Link>
      </header>
      {properties.length ? (
        <div className="property-grid">
          {properties.map((property) => (
            <PropertyCard key={property.id} property={property} demo={false} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <h2>Contul nu are încă proprietăți.</h2>
        </div>
      )}
    </>
  );
}
