"use client";
import { PLATFORM_CONTACT_EMAIL } from "@/lib/platform-brand";
import { Brand } from "./brand";
import { AgentAvatar } from "./agent-avatar";
import { AgentGuide } from "./agent-guide";
import { AgencyWordmark } from "./agency-wordmark";
import { useAgencyWorkspace } from "./agency-workspace-provider";
import { agencyPath, managedAgencyPath } from "@/lib/white-label";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import {
  ArrowUpRight,
  Building2,
  ChevronDown,
  CircleHelp,
  Globe2,
  Inbox,
  LayoutTemplate,
  LogOut,
  Mail,
  Menu,
  Plus,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { useWorkspace } from "./workspace-provider";
import { AdminAccountPicker } from "./admin-account-picker";
import { ManagedAccountNotice } from "./admin-managed-workspace";
import { propertyWorkspacePaths } from "@/lib/property-workspace-paths";
import {
  FeaturedPaymentReturn,
  FeaturedPromotionsProvider,
} from "./featured-promotion";

const nav = [
  { href: "/panou", label: "Proprietățile mele", icon: Building2 },
  {
    href: "/panou/modele",
    label: "Modele prezentare",
    icon: LayoutTemplate,
  },
  { href: "/panou/mesaje", label: "Mesaje", icon: Inbox },
  { href: "/panou/profil", label: "Profilul meu", icon: UserRound },
];
export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { agentId } = useParams<{ agentId?: string }>();
  const { profile, demo, isAdmin, signOut, unreadCount, managedOwnerId } =
    useWorkspace();
  const { access: agencyAccess, pendingAgencyName } = useAgencyWorkspace();
  const agency = agencyAccess?.agency;
  const currentAgencyPath = managedOwnerId
    ? managedAgencyPath(managedOwnerId)
    : agencyPath;
  const canChooseAccount = isAdmin || agency?.role === "manager";
  const agencyLabel = agency
    ? agency.role === "manager"
      ? managedOwnerId
        ? "Agenția contului"
        : "Agenția mea"
      : managedOwnerId
        ? "Echipa contului"
        : "Echipa mea"
    : agencyAccess?.invitations?.length
      ? "Invitații agenție"
      : null;
  const paths = propertyWorkspacePaths(managedOwnerId);
  const tabs = nav.map((item) => {
    const href = paths.home + item.href.slice("/panou".length);
    const label =
      managedOwnerId && item.href === "/panou"
        ? "Proprietățile contului"
        : item.label;
    return {
      ...item,
      href,
      label,
      active:
        path === href ||
        (href === paths.home && path.startsWith(`${paths.home}/proprietati/`)),
    };
  });
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const [chooseAccount, setChooseAccount] = useState(false);
  const workspaceLabel = (
    <>
      <span className="workspace-icon">
        <Building2 size={17} />
      </span>
      <span>
        Spațiul meu de lucru
        <small>
          {demo
            ? "Cont demonstrativ"
            : isAdmin
              ? managedOwnerId
                ? profile.name || profile.email || "Cont selectat"
                : "Administrator"
              : agency?.role === "manager"
                ? "Administrator de agenție"
                : agency?.name ||
                  pendingAgencyName ||
                  (profile.profile_role === "owner"
                    ? "Cont de proprietar"
                    : "Cont de agent")}
        </small>
      </span>
      <ChevronDown size={14} aria-hidden="true" />
    </>
  );
  return (
    <div className="app-shell">
      {menu && (
        <button
          className="sidebar-overlay"
          aria-label="Închide meniul"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <Link
          href={paths.home}
          className="brand-link"
          onClick={() => setMenu(false)}
        >
          {agency ? (
            <AgencyWordmark brand={agency} adaptToBackground />
          ) : (
            <Brand />
          )}
        </Link>
        {canChooseAccount ? (
          <button
            type="button"
            className="workspace-label workspace-selector"
            aria-haspopup="dialog"
            aria-expanded={chooseAccount}
            onClick={() => setChooseAccount(true)}
          >
            {workspaceLabel}
          </button>
        ) : (
          <div className="workspace-label">{workspaceLabel}</div>
        )}
        <span className="nav-caption">SPAȚIUL TĂU DE LUCRU</span>
        <nav aria-label="Navigare principală">
          {agencyLabel && (
            <Link
              href={currentAgencyPath}
              className={`nav-link ${path === currentAgencyPath ? "active" : ""}`}
              onClick={() => setMenu(false)}
            >
              <UsersRound size={19} />
              <span>{agencyLabel}</span>
            </Link>
          )}
          {isAdmin && !managedOwnerId && (
            <Link
              href="/panou/administrare"
              className={`nav-link ${path.startsWith("/panou/administrare") ? "active" : ""}`}
              onClick={() => setMenu(false)}
            >
              <ShieldCheck size={19} />
              <span>Administrare</span>
            </Link>
          )}
          {tabs.map(({ href, label, icon: Icon, active }) => (
            <Link
              key={href}
              href={href}
              aria-label={
                href === `${paths.home}/mesaje` && unreadCount > 0
                  ? `Mesaje, ${unreadCount} mesaje necitite`
                  : undefined
              }
              className={`nav-link ${active ? "active" : ""}`}
              onClick={() => setMenu(false)}
            >
              <Icon size={19} />
              <span>{label}</span>
              {href === `${paths.home}/mesaje` && unreadCount > 0 && (
                <span className="inbox-unread-badge" aria-hidden="true">
                  {unreadCount > 99
                    ? "99+"
                    : String(unreadCount).padStart(2, "0")}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <h3>
              O proprietate.
              <br />O primă impresie memorabilă.
            </h3>
            <p>
              Detaliile fac diferența. Alege designul potrivit proprietății
              tale.
            </p>
            <Link href={`${paths.home}/modele`}>
              Alege stilul <ArrowUpRight size={16} />
            </Link>
          </div>
          <div className="account-row">
            <Link href={paths.profile} className="avatar">
              <AgentAvatar profile={profile} />
            </Link>
            <Link href={paths.profile} className="account-name">
              {profile.name || "Profilul tău"}
              <small>
                {agency?.name ||
                  profile.agency ||
                  (profile.profile_role === "owner"
                    ? "Proprietar"
                    : "Agent imobiliar")}
              </small>
            </Link>
            {managedOwnerId ? (
              <a
                href="/panou"
                className="icon-button"
                aria-label="Ieși din contul administrat"
              >
                <LogOut size={16} />
              </a>
            ) : (
              <button
                className="icon-button"
                onClick={signOut}
                aria-label="Deconectare"
              >
                <LogOut size={16} />
              </button>
            )}
          </div>
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button mobile-menu"
              data-guide-menu
              aria-label="Deschide meniul"
              onClick={() => setMenu(true)}
            >
              <Menu size={22} />
            </button>
            <span className="topbar-breadcrumb">
              Spațiul tău de lucru <span>/</span>{" "}
              <strong>
                {path.startsWith("/panou/administrare")
                  ? "Administrare"
                  : path === currentAgencyPath || agentId
                    ? agencyLabel || "Agenție"
                    : tabs.find((n) => n.href === path)?.label ||
                      "Editorul proprietății"}
              </strong>
            </span>
          </div>
          <div className="topbar-right">
            <span className="domain-badge">
              <Globe2 size={14} />
              Următoarea Proprietate
            </span>
            <button
              className="icon-button help-top"
              aria-label="Ajutor"
              onClick={() => setHelp(true)}
            >
              <CircleHelp size={19} />
            </button>
            <Link className="avatar small" href={paths.profile}>
              <AgentAvatar profile={profile} />
            </Link>
          </div>
        </header>
        {demo && (
          <div className="demo-banner">
            <span className="demo-indicator" />
            <strong>Explorezi versiunea demo.</strong>
            <span>
              Modificările rămân în acest browser. Conectează Supabase pentru
              publicare online.
            </span>
            <Link href="/autentificare">
              Despre conturi <ArrowUpRight size={13} />
            </Link>
          </div>
        )}
        <main className="workspace-main">
          {managedOwnerId && <ManagedAccountNotice />}
          <FeaturedPromotionsProvider>
            <Suspense fallback={null}>
              <FeaturedPaymentReturn />
            </Suspense>
            {children}
          </FeaturedPromotionsProvider>
        </main>
        <AgentGuide />
        <footer className="workspace-footer">
          <span>O prezentare frumoasă pentru fiecare proprietate.</span>
          <span>
            Pentru începuturi frumoase <span className="footer-star">✳</span>
          </span>
        </footer>
      </div>
      {chooseAccount && canChooseAccount && (
        <AdminAccountPicker
          selected={isAdmin ? managedOwnerId : agentId}
          agency={!isAdmin}
          onClose={() => setChooseAccount(false)}
        />
      )}
      {help && (
        <div className="modal-backdrop" onClick={() => setHelp(false)}>
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Cum funcționează"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="icon-button modal-close"
              aria-label="Închide"
              onClick={() => setHelp(false)}
            >
              <X />
            </button>
            <span className="eyebrow">DE LA PRIMA IDEE LA PRIMA VIZIONARE</span>
            <h2>
              O prezentare reușită,
              <br />
              în câțiva pași simpli.
            </h2>
            <ol className="help-steps">
              <li>
                <strong>Completează-ți profilul</strong>
                <p>
                  Numele, telefonul și e-mailul tău apar automat pe fiecare site
                  de proprietate.
                </p>
              </li>
              <li>
                <strong>Adaugă proprietatea</strong>
                <p>
                  Încarcă fotografiile și adaugă prețul, adresa și detaliile
                  proprietății.
                </p>
              </li>
              <li>
                <strong>Alege designul</strong>
                <p>Trei designuri distincte, adaptate oricărui ecran.</p>
              </li>
              <li>
                <strong>Publică și distribuie</strong>
                <p>
                  Cu un cont conectat, linkul public poate fi accesat de
                  oricine. Previzualizările demo rămân în acest browser.
                </p>
              </li>
            </ol>
            <div className="help-actions">
              <Link
                href={paths.edit("noua")}
                className="button primary"
                onClick={() => setHelp(false)}
              >
                <Plus size={16} />
                Adaugă o proprietate
              </Link>
              <a
                href={`mailto:${PLATFORM_CONTACT_EMAIL}`}
                className="button secondary"
              >
                <Mail size={17} />
                Contactează-ne
              </a>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
