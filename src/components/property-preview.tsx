"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OwnerVideoDownload } from "./owner-video-download";
import { AgentGuide } from "./agent-guide";
import { useEffect, useRef, useState } from "react";
import {
  Pencil,
  Save,
  Globe2,
  ExternalLink,
  LayoutTemplate,
  Moon,
  Sun,
} from "lucide-react";
import { usePropertyPublication } from "./property-publication";
import {
  propertyColorScheme,
  publicPath,
  type PropertyColorScheme,
  type TemplateId,
} from "@/lib/model";
import { useWorkspace } from "./workspace-provider";
import { useAgencyWorkspace } from "./agency-workspace-provider";
import { PropertyWebsite, type EditableField } from "./property-website";
import { PropertyEditorDialog } from "./property-editor-dialog";
import { PropertyTemplateChoices } from "./property-template-choices";
import {
  applyFallbackPropertyStory,
  editWebsiteCopy,
  hasWebsiteDescriptions,
  propertyStorySource,
  type WebsiteCopyField,
} from "@/lib/property-story";
import { preparePropertyWebsite } from "@/lib/request-property-story";
import { propertyWorkspacePaths } from "@/lib/property-workspace-paths";
import { propertyVideoUpgradePath } from "@/lib/property-video-upgrade";
export function PropertyPreview({ id }: { id: string }) {
  const router = useRouter();
  const {
    properties,
    profile,
    demo,
    isAdmin,
    managedOwnerId,
    saveProperty,
    refreshProperty,
    notify,
  } = useWorkspace();
  const { access: agencyAccess } = useAgencyWorkspace();
  const paths = propertyWorkspacePaths(managedOwnerId);
  const savedProperty = properties.find((p) => p.id === id);
  const [property, setProperty] = useState(savedProperty);
  const [editing, setEditing] = useState(false);
  const [nextTemplate, setNextTemplate] = useState<TemplateId | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [retry, setRetry] = useState(0);
  const attempted = useRef(new Set<string>());
  useEffect(() => {
    setProperty(savedProperty);
  }, [savedProperty]);
  useEffect(() => {
    if (
      !savedProperty ||
      demo ||
      !savedProperty.images.length ||
      savedPropertyStoryReady(savedProperty) ||
      attempted.current.has(id)
    )
      return;
    let active = true;
    // Defer until after mount; React's development effect replay cannot start a
    // second request. The client also shares concurrent requests for this input.
    const timer = setTimeout(() => {
      attempted.current.add(id);
      setPreparing(true);
      setError("");
      void preparePropertyWebsite(savedProperty, undefined, managedOwnerId)
        .then((next) => {
          if (!active) return;
          setProperty(next);
          setDirty(true);
          setEditing(true);
          notify(
            "Textele paginii sunt pregătite. Verifică-le, apoi salvează site-ul.",
          );
        })
        .catch((error) => {
          if (active)
            setError(
              error instanceof Error
                ? error.message
                : "Textele paginii nu au putut fi pregătite.",
            );
        })
        .finally(() => {
          if (active) setPreparing(false);
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    function savedPropertyStoryReady(value: NonNullable<typeof savedProperty>) {
      if (!hasWebsiteDescriptions(value)) return false;
      attempted.current.add(id);
      return true;
    }
  }, [savedProperty, demo, id, managedOwnerId, notify, retry]);
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (dirty) e.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function edit(field: EditableField, value: string) {
    if (!property || preparing) return;
    try {
      setProperty(
        field.startsWith("copy.")
          ? editWebsiteCopy(property, field.slice(5) as WebsiteCopyField, value)
          : {
              ...property,
              [field]: value,
              ...(field === "location" && value !== property.location
                ? {
                    ...(property.google_place_id
                      ? { google_place_id: null }
                      : {}),
                    ...(property.city !== undefined ? { city: null } : {}),
                    ...(property.county !== undefined ? { county: null } : {}),
                  }
                : {}),
            },
      );
      setError("");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Textul nu a putut fi actualizat.",
      );
      return;
    }
    setDirty(true);
  }
  async function save() {
    if (!property || saving.current || preparing) return null;
    const appearanceOnly =
      savedProperty &&
      propertyColorScheme(savedProperty) !== propertyColorScheme(property) &&
      savedProperty.template === property.template &&
      propertyStorySource(savedProperty) === propertyStorySource(property) &&
      savedProperty.website_copy?.content === property.website_copy?.content &&
      savedProperty.website_copy?.description ===
        property.website_copy?.description;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      let value = await saveProperty(property);
      if (
        !appearanceOnly &&
        value.images.length &&
        !hasWebsiteDescriptions(value)
      ) {
        // Headline/location edits change the facts used by the section copy.
        // Save these inputs before asking the server to prepare their update.
        if (demo) value = applyFallbackPropertyStory(value);
        else {
          setPreparing(true);
          value = await preparePropertyWebsite(
            value,
            undefined,
            managedOwnerId,
          );
        }
        value = await saveProperty(value);
      }
      setProperty(value);
      setDirty(false);
      notify("Modificările site-ului au fost salvate.");
      return value;
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Modificările nu au putut fi salvate.",
      );
      return null;
    } finally {
      setBusy(false);
      setPreparing(false);
      saving.current = false;
    }
  }
  async function rewriteIntroduction() {
    if (!property || dirty || preparing || saving.current) return;
    saving.current = true;
    setPreparing(true);
    setError("");
    try {
      const next = await preparePropertyWebsite(
        property,
        "introduction",
        managedOwnerId,
      );
      setProperty(next);
      setDirty(true);
      setEditing(true);
      notify("Textul nou este în previzualizare. Salvează-l dacă îți place.");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Introducerea nu a putut fi rescrisă.",
      );
    } finally {
      setPreparing(false);
      saving.current = false;
    }
  }
  const publication = usePropertyPublication({
    property,
    demo,
    isAdmin,
    managedOwnerId,
    disabled: busy || preparing,
    prepare: save,
    onPublished: async () => {
      const value = await refreshProperty(id);
      if (value) setProperty(value);
    },
    publishDemo: async () => {
      if (property) {
        const value = await saveProperty(
          hasWebsiteDescriptions(property)
            ? property
            : applyFallbackPropertyStory(property),
          true,
        );
        setProperty(value);
      }
    },
  });
  function chooseColorScheme(scheme: PropertyColorScheme) {
    if (!property || propertyColorScheme(property) === scheme) return;
    setProperty(
      (current) =>
        current && {
          ...current,
          website_copy: { ...current.website_copy, colorScheme: scheme },
        },
    );
    setDirty(true);
    setEditing(true);
    setError("");
  }
  if (!property)
    return (
      <div className="state-screen">
        <h1>Previzualizarea nu este disponibilă.</h1>
        <p>Salvează mai întâi proprietatea, apoi deschide previzualizarea.</p>
        <Link href={paths.home} className="button primary">
          Înapoi la proprietăți
        </Link>
      </div>
    );
  return (
    <>
      <div className="inline-edit-toolbar">
        <div>
          <Pencil size={16} />
          <span>
            {editing
              ? "Apasă pe textul unei secțiuni evidențiate pentru a-l edita."
              : "Editează textele direct pe pagină."}
            {editing && property.status === "published" && (
              <small>Salvarea actualizează site-ul publicat.</small>
            )}
          </span>
        </div>
        <div>
          <Link
            className="text-button"
            data-guide-back
            href={`${paths.edit(id)}#detalii-proprietate`}
            onClick={(e) => {
              if (dirty && !confirm("Pleci fără să salvezi modificările?"))
                e.preventDefault();
            }}
          >
            Editează detaliile
          </Link>
          <button
            type="button"
            className="button secondary"
            disabled={busy || preparing}
            aria-haspopup="dialog"
            onClick={() => setNextTemplate(property.template)}
          >
            <LayoutTemplate size={14} aria-hidden="true" />
            Schimbă modelul de prezentare
          </button>
          <div
            className="property-appearance-switch"
            role="group"
            aria-label="Aspectul prezentării"
          >
            <button
              type="button"
              aria-pressed={propertyColorScheme(property) === "light"}
              disabled={busy || preparing}
              onClick={() => chooseColorScheme("light")}
            >
              <Sun size={14} aria-hidden="true" />
              Alb
            </button>
            <button
              type="button"
              aria-pressed={propertyColorScheme(property) === "dark"}
              disabled={busy || preparing}
              onClick={() => chooseColorScheme("dark")}
            >
              <Moon size={14} aria-hidden="true" />
              Negru
            </button>
          </div>
          {editing ? (
            <>
              <button
                className="button secondary"
                disabled={busy || preparing}
                onClick={() => {
                  if (!dirty || confirm("Renunți la modificările nesalvate?")) {
                    setProperty(savedProperty);
                    setDirty(false);
                    setEditing(false);
                    setError("");
                  }
                }}
              >
                Încheie editarea
              </button>
              <button
                className="button primary"
                disabled={busy || preparing || !dirty}
                onClick={save}
              >
                <Save size={14} />
                {busy ? "Se salvează…" : "Salvează site-ul"}
              </button>
            </>
          ) : (
            <button
              className="button secondary"
              disabled={preparing}
              onClick={() => setEditing(true)}
            >
              <Pencil size={14} />
              Editează pe pagină
            </button>
          )}
          {!demo &&
            savedProperty &&
            savedProperty.images.length > 0 &&
            hasWebsiteDescriptions(savedProperty) && (
              <button
                className="button secondary"
                disabled={busy || preparing || dirty}
                onClick={rewriteIntroduction}
              >
                Rescrie introducerea
              </button>
            )}
          {!demo &&
            property.status === "published" &&
            publication.film?.src && (
              <OwnerVideoDownload propertyId={id} ownerId={managedOwnerId} />
            )}
          {property.status === "published" ? (
            <Link
              className="button primary"
              href={demo ? paths.preview(id) : publicPath(property)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Vezi site-ul publicat <ExternalLink size={15} />
            </Link>
          ) : (
            <button
              className="button primary"
              data-guide-publish
              disabled={busy || preparing}
              onClick={() => void publication.publish()}
            >
              <Globe2 size={16} />
              Publică proprietatea
            </button>
          )}
        </div>
      </div>
      {nextTemplate !== null && (
        <PropertyEditorDialog
          labelledBy="property-template-dialog-title"
          onClose={() => setNextTemplate(null)}
        >
          <div className="publish-dialog-heading">
            <h2 id="property-template-dialog-title">
              Schimbă modelul de prezentare
            </h2>
            <p>Poți vedea modelul ales pe pagină înainte de salvare.</p>
          </div>
          <PropertyTemplateChoices
            value={nextTemplate}
            onChange={setNextTemplate}
          />
          <button
            type="button"
            className="button primary"
            disabled={nextTemplate === property.template}
            onClick={() => {
              setProperty({ ...property, template: nextTemplate });
              setDirty(true);
              setEditing(true);
              setNextTemplate(null);
            }}
          >
            Aplică modelul
          </button>
        </PropertyEditorDialog>
      )}
      <AgentGuide preview />
      <div className="property-video-status-strip">
        {publication.videoStatus}
      </div>
      {publication.dialog}
      {preparing && (
        <div className="inline-notice" role="status">
          Se pregătesc textele paginii…
        </div>
      )}
      {error && (
        <div className="inline-edit-error" role="alert">
          {error}
          {!dirty && !preparing && !hasWebsiteDescriptions(property) && (
            <button
              className="text-button"
              onClick={() => {
                attempted.current.delete(id);
                setRetry((value) => value + 1);
              }}
            >
              Încearcă din nou
            </button>
          )}
        </div>
      )}
      <div
        onInputCapture={(event) => {
          if ((event.target as HTMLElement).isContentEditable) setDirty(true);
        }}
      >
        <PropertyWebsite
          property={property}
          profile={profile}
          brand={agencyAccess?.agency}
          preview
          videoPanel={publication.videoPanel}
          film={publication.film}
          videoIncluded={publication.videoIncluded}
          videoUpgradeHref={
            publication.canUpgradeVideo
              ? propertyVideoUpgradePath(paths.edit(property.id))
              : undefined
          }
          onVideoUpgrade={
            publication.canUpgradeVideo && dirty
              ? () => {
                  if (busy || saving.current) return;
                  void save().then((value) => {
                    if (value)
                      router.push(
                        propertyVideoUpgradePath(paths.edit(value.id)),
                      );
                  });
                }
              : undefined
          }
          onEdit={editing && !preparing && !busy ? edit : undefined}
        />
      </div>
    </>
  );
}
