"use client";
import { PLATFORM_DOMAIN } from "@/lib/platform-brand";
import { propertyTypeLabel } from "@/lib/model";
import { PropertyPhotoGrid } from "./property-photo-grid";
import { propertyGuideIssues } from "@/lib/property-guide";
import { PriceInput } from "./price-input";
import { PropertySharing } from "./property-sharing";
import { usePropertyPublication } from "./property-publication";
import { PropertyAddressInput } from "./property-address-input";
import { MAX_PROPERTY_PHOTOS } from "@/lib/photo-limits";
import { AgentAvatar } from "./agent-avatar";

import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Copy,
  ExternalLink,
  Eye,
  Globe2,
  Mail,
  Phone,
  Save,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { ro } from "@/i18n/ro";
import {
  createProperty,
  hasLandArea,
  hasUnitFloor,
  MAX_BUILDING_FLOORS,
  MAX_PROPERTY_BATHROOMS,
  MAX_PROPERTY_BEDROOMS,
  profileErrors,
  propertyFloorLabel,
  propertyTypeOptions,
  publicPath,
  templates,
  type Property,
  type TemplateId,
} from "@/lib/model";
import { useWorkspace } from "./workspace-provider";
import { TemplateMiniature } from "./template-miniature";
import {
  applyFallbackPropertyStory,
  hasWebsiteDescriptions,
} from "@/lib/property-story";
import { preparePropertyWebsite } from "@/lib/request-property-story";
import { propertyWorkspacePaths } from "@/lib/property-workspace-paths";
import type { AgencyProperty } from "@/lib/agency-agent-workspace";
import {
  agencyAgentPath,
  agencyPropertyPath,
  agencyPropertyPreviewPath,
} from "@/lib/white-label";
import {
  propertyDetailsErrors,
  propertyStepRequirement,
} from "@/lib/property-editor-validation";

const totalFloorOptions = Array.from(
  { length: MAX_BUILDING_FLOORS + 1 },
  (_, index) => index,
);
const floorOptions = [-1, ...totalFloorOptions];
const bedroomOptions = Array.from(
  { length: MAX_PROPERTY_BEDROOMS },
  (_, index) => index + 1,
);
const bathroomOptions = Array.from(
  { length: MAX_PROPERTY_BATHROOMS },
  (_, index) => index + 1,
);
const preparingPresentation = "Pregătim prezentarea…";

function PropertySelect(props: ComponentProps<"select">) {
  return (
    <span className="property-editor-select">
      <select {...props} />
      <ChevronDown size={12} strokeWidth={3.5} aria-hidden="true" />
    </span>
  );
}

type PropertySaveOptions = {
  publish?: boolean;
  unpublish?: boolean;
  redirect?: boolean;
  fallback?: boolean;
  forPublication?: boolean;
  onSaved?: (value: Property) => void;
};

type PropertyEditorOptions = {
  id?: string;
  initialTemplate?: TemplateId;
  agencyProperty?: AgencyProperty;
};

type PropertyIntake = {
  uploadImage: (file: File) => Promise<string>;
  account: (property: Property, back: () => void) => ReactNode;
};

export function PropertyEditor(options: PropertyEditorOptions) {
  const workspace = useWorkspace();
  return <PropertyEditorForm {...options} workspace={workspace} />;
}

export function IntakePropertyEditor({ intake }: { intake: PropertyIntake }) {
  return <PropertyEditorForm intake={intake} />;
}

function PropertyEditorForm({
  id,
  initialTemplate,
  agencyProperty,
  workspace,
  intake,
}: PropertyEditorOptions & {
  workspace?: ReturnType<typeof useWorkspace>;
  intake?: PropertyIntake;
}) {
  const profile = agencyProperty?.profile ?? workspace?.profile;
  const { demo = false, managedOwnerId, isAdmin } = workspace ?? {};
  const paths = agencyProperty
    ? {
        home: agencyAgentPath(agencyProperty.profile.id),
        profile: "/panou/profil",
        edit: (id: string) => agencyPropertyPath(agencyProperty.profile.id, id),
        preview: (id: string) =>
          agencyPropertyPreviewPath(agencyProperty.profile.id, id),
      }
    : propertyWorkspacePaths(managedOwnerId);
  const router = useRouter();
  const [agencySaved, setAgencySaved] = useState(agencyProperty?.property);
  const [createdId, setCreatedId] = useState<string>();
  const existing =
    agencySaved ??
    workspace?.properties.find((p) => p.id === (id ?? createdId));
  const [singlePagePublication] = useState(
    !agencyProperty && existing?.status !== "published",
  );
  const [property, setProperty] = useState<Property>(() => {
    const source = existing ?? {
      ...createProperty(profile?.id ?? ""),
      template: initialTemplate ?? "editorial",
    };
    const initial = {
      ...source,
      amenities: [
        ...new Set(
          source.amenities.map((value) => {
            const key = value.trim().toLowerCase();
            if (["garaj pentru două mașini", "two-car garage"].includes(key))
              return "Loc de parcare";
            if (["încălzire centrală", "central heating"].includes(key))
              return "Centrală termică";
            return value;
          }),
        ),
      ],
    };
    // Convert legacy dimensions before presenting the metric-only editor.
    return initial.area_unit === "sqft"
      ? {
          ...initial,
          area: Math.round(initial.area * 0.09290304 * 100) / 100,
          area_unit: "sqm",
        }
      : initial;
  });
  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(!intake);
  const [checkoutReturn, setCheckoutReturn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const saving = useRef(false);
  const [pendingFallback, setPendingFallback] =
    useState<PropertySaveOptions | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadLock = useRef(false);
  const [uploadProgress, setUploadProgress] = useState({
    percent: 0,
    completed: 0,
    total: 0,
  });
  const [error, setError] = useState("");
  const errorBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) {
      errorBox.current?.focus({ preventScroll: true });
      errorBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [error]);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(Boolean(existing));
  const [published, setPublished] = useState(false);
  const [customAmenity, setCustomAmenity] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const t = ro.editor;
  const guideIssues = propertyGuideIssues(property, existing);
  const stepRequirement = propertyStepRequirement(property, step, existing);
  const publicationStep = !intake && singlePagePublication && step === 1;
  const publicationEnabled =
    !intake && (singlePagePublication || checkoutReturn);
  const showPhotos = intake ? step === 0 : step === 1;
  const showDesign = intake ? step === 0 : step === 2 || publicationStep;
  const combinedMedia = Boolean(intake) || publicationStep;
  const steps = intake
    ? ["Proprietate", "Cont"]
    : singlePagePublication
      ? [t.steps[0], "Fotografii și prezentare"]
      : t.steps;
  useEffect(() => {
    if (intake) {
      setReady(true);
      return;
    }
    const checkout = new URLSearchParams(window.location.search).get(
      "checkout",
    );
    setCheckoutReturn(checkout === "return");
    if (
      checkout &&
      !propertyDetailsErrors(property, existing).length &&
      property.images.length
    )
      setStep(singlePagePublication ? 1 : 2);
  }, []);
  useEffect(() => {
    function beforeUnload(e: BeforeUnloadEvent) {
      if (dirty) e.preventDefault();
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  function update<K extends keyof Property>(key: K, value: Property[K]) {
    if (saving.current) return;
    setProperty((p) => ({ ...p, [key]: value }));
    setDirty(true);
    setPublished(false);
  }
  async function saveEditingProperty(value: Property, publish = false) {
    const agencyEdit =
      agencySaved && profile ? { profile, existing: agencySaved } : undefined;
    const saved = await workspace!.saveProperty(value, publish, agencyEdit);
    if (agencyEdit) setAgencySaved(saved);
    return saved;
  }
  async function persist({
    publish = false,
    unpublish = false,
    redirect = true,
    fallback = false,
    forPublication = false,
    onSaved,
  }: PropertySaveOptions = {}) {
    if (saving.current || uploading) return null;
    saving.current = true;
    setBusy(true);
    setError("");
    setPendingFallback(null);
    try {
      // Save the inputs first so the server reads the owned listing, not client
      // supplied facts or image URLs. A failed generation never publishes a draft.
      let value = await saveEditingProperty(
        unpublish ? { ...property, status: "draft" } : property,
      );
      setProperty(value);
      setDirty(false);
      setSaved(true);
      if (forPublication && !id && !createdId) {
        setCreatedId(value.id);
        window.history.replaceState(null, "", paths.edit(value.id));
      }
      if (
        !agencyProperty &&
        !unpublish &&
        value.images.length &&
        !hasWebsiteDescriptions(value)
      ) {
        if (fallback || demo) {
          value = applyFallbackPropertyStory(value);
        } else {
          setPreparing(true);
          try {
            value = await preparePropertyWebsite(
              value,
              undefined,
              managedOwnerId,
            );
          } catch (error) {
            setPendingFallback({
              publish,
              unpublish,
              redirect,
              fallback: true,
              forPublication,
              onSaved,
            });
            throw error;
          }
        }
        setProperty(value);
        setDirty(true);
        value = await saveEditingProperty(value, publish);
      } else if (publish) value = await saveEditingProperty(value, true);
      setProperty(value);
      setDirty(false);
      setSaved(true);
      workspace?.notify(
        unpublish
          ? t.unpublished
          : publish
            ? demo
              ? t.demoPublished
              : t.published
            : t.saved,
      );
      if (publish) setPublished(true);
      if (!id && !createdId && redirect) router.replace(paths.edit(value.id));
      onSaved?.(value);
      return value;
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Proprietatea nu a putut fi salvată.",
      );
      return null;
    } finally {
      setBusy(false);
      setPreparing(false);
      saving.current = false;
    }
  }
  const publication = usePropertyPublication({
    property: publicationEnabled && saved ? property : undefined,
    demo,
    isAdmin,
    managedOwnerId,
    disabled: busy || uploading || !publicationEnabled,
    returnUrl: publicationEnabled
      ? `${paths.edit(property.id)}?checkout=return`
      : undefined,
    prepare: () => persist({ redirect: false, forPublication: true }),
    onPublished: async () => {
      const current = await workspace?.refreshProperty(property.id);
      if (current) setProperty(current);
    },
    publishDemo: async () => {
      const current = await saveEditingProperty(property, true);
      setProperty(current);
    },
  });
  async function startPublication(fallback = false) {
    if (stepRequirement || property.status === "published") return;
    const value = await persist({
      redirect: false,
      fallback,
      forPublication: true,
    });
    if (value) void publication.publish(undefined, value);
  }
  function openPreview() {
    return persist({
      redirect: false,
      onSaved: (value) => router.push(paths.preview(value.id)),
    });
  }
  async function goToStep(next: number) {
    if (busy || uploading || next === step) return;
    if (intake) {
      if (next === 1) {
        const issue = propertyStepRequirement(property, 1);
        if (issue) {
          setError(issue);
          return;
        }
      }
      setError("");
      setStep(next);
      window.scrollTo({ top: 0 });
      return;
    }
    if (next > step) {
      const detailsErrors = propertyDetailsErrors(property, existing);
      if (detailsErrors.length) {
        setStep(0);
        setError(detailsErrors.join(" "));
        return;
      }
      if (next === 2 && !property.images.length) {
        setStep(1);
        setError("Adaugă cel puțin o fotografie.");
        return;
      }
    }
    if (next === 2) {
      await persist({ redirect: false, onSaved: () => setStep(next) });
      return;
    }
    setError("");
    setStep(next);
  }
  async function addFiles(files: FileList | File[] | null) {
    if (!files?.length || uploadLock.current || busy) return;
    if (property.images.length + files.length > MAX_PROPERTY_PHOTOS) {
      setError(
        "Poți adăuga până la 40 de fotografii pentru fiecare proprietate.",
      );
      return;
    }
    uploadLock.current = true;
    setUploadProgress({ percent: 0, completed: 0, total: files.length });
    setUploading(true);
    setError("");
    const added: string[] = [];
    try {
      for (const file of Array.from(files)) {
        const completed = added.length;
        added.push(
          intake
            ? await intake.uploadImage(file)
            : await workspace!.uploadImage(
                file,
                property.id,
                (fraction) => {
                  setUploadProgress({
                    percent: Math.floor(
                      ((completed + fraction) / files.length) * 100,
                    ),
                    completed,
                    total: files.length,
                  });
                },
                agencyProperty?.profile.id,
              ),
        );
        setUploadProgress({
          percent: Math.floor((added.length / files.length) * 100),
          completed: added.length,
          total: files.length,
        });
      }
      workspace?.notify(
        `${added.length} ${added.length === 1 ? "fotografie încărcată și optimizată" : "fotografii încărcate și optimizate"}. Salvează modificările pentru a le păstra.`,
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "O fotografie nu a putut fi încărcată.",
      );
    } finally {
      if (added.length) {
        setProperty((p) => ({ ...p, images: [...p.images, ...added] }));
        setDirty(true);
      }
      uploadLock.current = false;
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  async function copyLink() {
    if (demo) {
      workspace?.notify(
        "Site-urile demo rămân în acest browser. Conectează Supabase pentru a distribui un link public.",
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}${publicPath(property)}`,
      );
      workspace?.notify("Linkul public a fost copiat.");
    } catch {
      setError(
        "Browserul nu a putut copia linkul. Deschide site-ul publicat și copiază adresa.",
      );
    }
  }
  function toggleAmenity(value: string) {
    update(
      "amenities",
      property.amenities.includes(value)
        ? property.amenities.filter((v) => v !== value)
        : [...property.amenities, value],
    );
  }
  function movePhoto(from: number, to: number) {
    const images = [...property.images];
    const [image] = images.splice(from, 1);
    images.splice(to, 0, image);
    update("images", images);
  }
  if (id && !existing)
    return (
      <div className="empty-state">
        <h1>Proprietatea nu se află în contul tău.</h1>
        <Link className="button primary" href={paths.home}>
          Înapoi la proprietăți
        </Link>
      </div>
    );
  if (
    !managedOwnerId &&
    !agencyProperty &&
    profile &&
    profileErrors(profile).length
  )
    return (
      <div className="empty-state">
        <span className="eyebrow">MAI ÎNTÂI, SĂ NE CUNOAȘTEM</span>
        <h1>Completează-ți profilul.</h1>
        <p>
          Adaugă numele, telefonul și e-mailul. Le includem pe fiecare site de
          proprietate.
        </p>
        <Link href={paths.profile} className="button primary">
          Completează profilul <ArrowRight size={17} />
        </Link>
      </div>
    );
  const amenities = [
    ...new Set([
      "Grădină privată",
      "Piscină",
      "Spa",
      "Jacuzzi",
      "Sală de fitness",
      "Terasă exterioară",
      "Bucătărie exterioară",
      "Loc de parcare",
      "Parcare subterană",
      "Stație de încărcare electrică",
      "Pod / Mansardă",
      "WiFi",
      "Supraveghere video",
      "Alarmă",
      "Balcon",
      "Video Interfon",
      "Aer Condiționat",
      "Mobilat și utilat",
      "Smart TV",
      "Centrală termică",
      "Încălzire în pardoseală",
      "Panouri solare",
      "Bucătărie cu insulă",
      "Dressing",
      "Vedere spre oraș",
      "Vedere spre mare",
      "Lift",
      "Șemineu",
      ...property.amenities,
    ]),
  ];
  return (
    <>
      {!intake && (
        <Link
          href={paths.home}
          className="back-link"
          onClick={(e) => {
            if (dirty && !confirm(t.unsaved)) e.preventDefault();
          }}
        >
          <ArrowLeft size={15} />
          {ro.common.back}
        </Link>
      )}
      <div className="page-heading compact editor-heading">
        <div>
          {!intake && <span className="eyebrow">{t.eyebrow}</span>}
          <h1>{intake ? "Adaugă un anunț" : id ? t.editTitle : t.newTitle}</h1>
          <p>
            {intake
              ? "Creează și publică gratuit prezentarea proprietății tale."
              : t.intro}
          </p>
        </div>
        {!intake && (
          <div className="editor-header-actions">
            {publicationStep && !stepRequirement && !busy && !uploading ? (
              <button
                type="button"
                className="button secondary"
                onClick={() => void openPreview()}
              >
                <Eye size={16} />
                {ro.common.preview}
              </button>
            ) : (
              saved &&
              !busy && (
                <Link
                  className="button secondary"
                  href={paths.preview(property.id)}
                  target="_blank"
                >
                  <Eye size={16} />
                  {ro.common.preview}
                </Link>
              )
            )}
            <button
              className="button primary"
              disabled={busy || uploading}
              onClick={() => persist()}
            >
              <Save size={16} />
              {preparing
                ? preparingPresentation
                : busy
                  ? ro.common.saving
                  : ro.common.save}
            </button>
          </div>
        )}
      </div>
      <div
        className="editor-steps"
        data-guide-editor
        data-guide-editor-step={step}
        data-guide-inline-publication={publicationStep || undefined}
        data-guide-property-id={intake ? undefined : property.id}
        data-guide-requirement={stepRequirement}
        data-guide-photo-count={property.images.length}
      >
        {steps.map((label, index) => (
          <button
            key={label}
            disabled={busy || uploading}
            onClick={intake ? undefined : () => goToStep(index)}
            aria-current={step === index ? "step" : undefined}
            aria-disabled={intake ? true : undefined}
            tabIndex={intake ? -1 : undefined}
            className={step === index ? "active" : ""}
          >
            <span>{index + 1}</span>
            {label}
            {index < steps.length - 1 && (
              <ChevronLeft className="step-chevron" size={16} />
            )}
          </button>
        ))}
      </div>
      {publication.dialog}
      {intake && step === 1 && intake.account(property, () => void goToStep(0))}
      {error && (
        <div
          className="form-error editor-error"
          role="alert"
          ref={errorBox}
          tabIndex={-1}
        >
          {error}
          {pendingFallback && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() =>
                pendingFallback.forPublication
                  ? startPublication(true)
                  : persist(pendingFallback)
              }
            >
              Continuă cu textul de bază
            </button>
          )}
          <button
            className="icon-button"
            aria-label="Închide eroarea"
            onClick={() => setError("")}
          >
            <X size={17} />
          </button>
        </div>
      )}
      {dirty && property.status === "published" && (
        <div className="inline-notice">
          Site-ul este publicat. Salvarea aplică modificările pe site-ul public.
        </div>
      )}
      <div className="editor-layout" hidden={Boolean(intake) && step === 1}>
        <fieldset
          className="editor-content"
          disabled={!ready || busy || uploading}
        >
          {step === 0 && (
            <>
              <section className="form-card">
                <div className="form-section-title">
                  <span>01</span>
                  <h2 data-guide-details-title>{t.details}</h2>
                </div>
                <div className="field-grid">
                  <label className="full-width">
                    Titlul proprietății
                    <input
                      data-guide-details
                      data-property-guide-field="title"
                      data-guide-issue={guideIssues.title || undefined}
                      value={property.title}
                      maxLength={160}
                      placeholder="O locuință cu o perspectivă deosebită."
                      onChange={(e) => update("title", e.target.value)}
                    />
                  </label>
                  <PropertyAddressInput
                    guideField="location"
                    guideIssue={guideIssues.location}
                    value={property.location}
                    placeId={property.google_place_id}
                    disabled={busy}
                    onChange={(location, placeId, city, county) => {
                      if (saving.current) return;
                      setProperty((p) => ({
                        ...p,
                        location,
                        ...(city || p.city !== undefined
                          ? { city: city ?? null }
                          : {}),
                        ...(county || p.county !== undefined
                          ? { county: county ?? null }
                          : {}),
                        // Keep old installations usable until Maps is activated.
                        ...(placeId || p.google_place_id !== undefined
                          ? { google_place_id: placeId }
                          : {}),
                      }));
                      setDirty(true);
                      setPublished(false);
                    }}
                  />
                  <label>
                    Tipul proprietății
                    <PropertySelect
                      data-property-guide-field="type"
                      data-guide-issue={guideIssues.type || undefined}
                      value={
                        property.type === "Town House" ? "House" : property.type
                      }
                      onChange={(e) =>
                        update("type", e.target.value as Property["type"])
                      }
                    >
                      {propertyTypeOptions.map((v) => (
                        <option key={v} value={v}>
                          {v === "House" ? "Casă / Vilă" : propertyTypeLabel(v)}
                        </option>
                      ))}
                      {property.type === "Land" && (
                        <option value="Land">Teren</option>
                      )}
                    </PropertySelect>
                  </label>
                  <label>
                    Tipul ofertei
                    <PropertySelect
                      data-property-guide-field="transaction"
                      data-guide-issue={guideIssues.transaction || undefined}
                      value={property.transaction}
                      onChange={(e) =>
                        update(
                          "transaction",
                          e.target.value as Property["transaction"],
                        )
                      }
                    >
                      <option value="sale">De vânzare</option>
                      <option value="rent">De închiriat</option>
                    </PropertySelect>
                  </label>
                  <label>
                    Preț{property.transaction === "rent" ? " / lună" : ""}
                    <PriceInput
                      guideField="price"
                      guideIssue={guideIssues.price}
                      value={property.price}
                      currency={property.currency}
                      transaction={property.transaction}
                      onChange={(value) => update("price", value)}
                    />
                  </label>
                  <label>
                    Monedă
                    <PropertySelect
                      data-property-guide-field="currency"
                      data-guide-issue={guideIssues.currency || undefined}
                      value={property.currency}
                      onChange={(e) =>
                        update(
                          "currency",
                          e.target.value as Property["currency"],
                        )
                      }
                    >
                      <option value="EUR">EUR — Euro</option>
                      <option value="RON">RON — Leu românesc</option>
                      {property.currency === "USD" && (
                        <option value="USD">
                          USD — Dolar american (existent)
                        </option>
                      )}
                    </PropertySelect>
                  </label>
                  <label className="property-area-field">
                    {property.type === "Land"
                      ? "Suprafață (m²)"
                      : "Suprafață utilă (m²)"}
                    <input
                      data-property-guide-field="area"
                      data-guide-issue={guideIssues.area || undefined}
                      type="number"
                      min="0"
                      step="0.01"
                      value={property.area || ""}
                      placeholder="120"
                      onChange={(e) => update("area", Number(e.target.value))}
                    />
                  </label>
                  {hasLandArea(property.type) && (
                    <label className="property-land-field">
                      Suprafață teren (m²)
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0.01"
                        max="999999999"
                        step="0.01"
                        value={property.land_area ?? ""}
                        placeholder="500"
                        onChange={(e) =>
                          update(
                            "land_area",
                            e.target.value === ""
                              ? null
                              : e.target.valueAsNumber,
                          )
                        }
                      />
                    </label>
                  )}
                  {hasUnitFloor(property.type) && (
                    <fieldset className="property-floor-field">
                      <legend>Etaj</legend>
                      <div className="property-floor-inputs">
                        <PropertySelect
                          aria-label="Etaj"
                          value={property.floor ?? ""}
                          onChange={(e) =>
                            update(
                              "floor",
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                            )
                          }
                        >
                          <option value="">—</option>
                          {floorOptions.map((floor) => (
                            <option key={floor} value={floor}>
                              {propertyFloorLabel(floor)}
                            </option>
                          ))}
                          {property.floor != null &&
                            property.floor > MAX_BUILDING_FLOORS && (
                              <option value={property.floor}>
                                {propertyFloorLabel(property.floor)}
                              </option>
                            )}
                        </PropertySelect>
                        <span aria-hidden="true">din</span>
                        <PropertySelect
                          aria-label="Număr total de etaje"
                          value={property.total_floors ?? ""}
                          onChange={(e) =>
                            update(
                              "total_floors",
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                            )
                          }
                        >
                          <option value="">—</option>
                          {totalFloorOptions.map((total) => (
                            <option key={total} value={total}>
                              {total}
                            </option>
                          ))}
                          {property.total_floors != null &&
                            property.total_floors > MAX_BUILDING_FLOORS && (
                              <option value={property.total_floors}>
                                {property.total_floors}
                              </option>
                            )}
                        </PropertySelect>
                      </div>
                    </fieldset>
                  )}
                  <label className="property-construction-year">
                    Anul de construcție
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1000"
                      max="9999"
                      step="1"
                      placeholder="2010"
                      value={property.construction_year ?? ""}
                      onChange={(e) =>
                        update(
                          "construction_year",
                          e.target.value === "" ? null : e.target.valueAsNumber,
                        )
                      }
                    />
                  </label>
                  <div className="field-grid property-room-fields">
                    <label>
                      Dormitoare
                      <PropertySelect
                        data-property-guide-field="bedrooms"
                        data-guide-issue={guideIssues.bedrooms || undefined}
                        value={property.bedrooms}
                        onChange={(e) =>
                          update("bedrooms", Number(e.target.value))
                        }
                      >
                        {bedroomOptions.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                        {(property.bedrooms < 1 ||
                          property.bedrooms > MAX_PROPERTY_BEDROOMS) && (
                          <option value={property.bedrooms}>
                            {property.bedrooms}
                          </option>
                        )}
                      </PropertySelect>
                    </label>
                    <label>
                      Băi
                      <PropertySelect
                        data-property-guide-field="bathrooms"
                        data-guide-issue={guideIssues.bathrooms || undefined}
                        value={property.bathrooms}
                        onChange={(e) =>
                          update("bathrooms", Number(e.target.value))
                        }
                      >
                        {bathroomOptions.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                        {(!Number.isInteger(property.bathrooms) ||
                          property.bathrooms < 1 ||
                          property.bathrooms > MAX_PROPERTY_BATHROOMS) && (
                          <option hidden value={property.bathrooms}>
                            {property.bathrooms.toLocaleString("ro-RO")}
                          </option>
                        )}
                      </PropertySelect>
                    </label>
                  </div>
                </div>
              </section>
              <section className="form-card">
                <div className="form-section-title">
                  <span>02</span>
                  <h2>{t.amenities}</h2>
                </div>
                <div
                  className="guide-facilities"
                  data-property-guide-field="amenities"
                  data-guide-issue={guideIssues.amenities || undefined}
                  data-guide-empty={property.amenities.length === 0}
                >
                  <div className="amenity-options">
                    {amenities.map((v) => (
                      <button
                        key={v}
                        className={
                          property.amenities.includes(v) ? "selected" : ""
                        }
                        aria-pressed={property.amenities.includes(v)}
                        onClick={() => toggleAmenity(v)}
                      >
                        {property.amenities.includes(v) && <Check size={13} />}
                        {v}
                      </button>
                    ))}
                  </div>
                  <div className="custom-amenity">
                    <input
                      aria-label="Dotare personalizată"
                      maxLength={60}
                      placeholder="Adaugă o dotare…"
                      value={customAmenity}
                      onChange={(e) => setCustomAmenity(e.target.value)}
                    />
                    <button
                      className="button secondary"
                      disabled={
                        !customAmenity.trim() || property.amenities.length >= 30
                      }
                      onClick={() => {
                        if (!property.amenities.includes(customAmenity.trim()))
                          update("amenities", [
                            ...property.amenities,
                            customAmenity.trim(),
                          ]);
                        setCustomAmenity("");
                      }}
                    >
                      Adaugă
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}
          {showPhotos && (
            <section className="form-card">
              <div className="form-section-title">
                <span>{combinedMedia ? "03" : "02"}</span>
                <h2 data-guide-photos>
                  {combinedMedia ? "Adaugă fotografiile" : t.photography}
                </h2>
              </div>
              <p className="form-intro">
                Fotografiile bune fac prima impresie. Prima fotografie devine
                coperta.
              </p>
              {uploading ? (
                <div
                  className="upload-area uploading"
                  data-guide-photo-input
                  aria-busy="true"
                >
                  <div
                    className="photo-upload-progress"
                    role="progressbar"
                    aria-label="Se încarcă fotografiile"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={uploadProgress.percent}
                  >
                    <svg viewBox="0 0 88 88" aria-hidden="true">
                      <circle
                        className="photo-upload-track"
                        cx="44"
                        cy="44"
                        r="38"
                      />
                      <circle
                        className="photo-upload-value"
                        cx="44"
                        cy="44"
                        r="38"
                        pathLength="100"
                        strokeDasharray="100"
                        strokeDashoffset={100 - uploadProgress.percent}
                      />
                    </svg>
                    <strong>{uploadProgress.percent}%</strong>
                  </div>
                  <strong>
                    {intake
                      ? "Se pregătesc fotografiile…"
                      : "Se pregătesc și se încarcă fotografiile…"}
                  </strong>
                  <p role="status">
                    {uploadProgress.completed} din {uploadProgress.total}{" "}
                    fotografii {intake ? "pregătite" : "încărcate"}
                  </p>
                  <small>
                    Optimizăm în format WebP. Păstrează pagina deschisă.
                  </small>
                </div>
              ) : (
                <button
                  className="upload-area"
                  data-guide-photo-input
                  disabled={uploading || busy}
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void addFiles(e.dataTransfer.files);
                  }}
                >
                  <span>
                    <Upload size={26} />
                  </span>
                  <strong>Trage fotografiile aici</strong>
                  <p>sau apasă pentru a alege fișierele</p>
                  <small>
                    JPG / JPEG, PNG, WebP · Maximum 10 MB fiecare ·{" "}
                    {property.images.length}/{MAX_PROPERTY_PHOTOS} fotografii
                  </small>
                </button>
              )}
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                hidden
                onChange={(e) => void addFiles(e.target.files)}
              />
              <PropertyPhotoGrid
                images={property.images}
                onMove={movePhoto}
                onRemove={(index) =>
                  update(
                    "images",
                    property.images.filter((_, i) => i !== index),
                  )
                }
              />
              {property.images.length === 0 && (
                <p className="photo-tip">
                  <Sparkles size={16} />
                  Începe cu o fotografie panoramică, bine luminată.
                </p>
              )}
            </section>
          )}
          {showDesign && (
            <section className="form-card">
              <div className="form-section-title">
                <span>{combinedMedia ? "04" : "03"}</span>
                <h2 data-guide-design>
                  {combinedMedia ? "Alege prezentarea" : t.design}
                </h2>
              </div>
              <p className="form-intro">
                Aceeași proprietate. Trei stiluri diferite. Alege-l pe cel care
                spune povestea ta.
              </p>
              <div className="template-choices" data-guide-design-input>
                {templates.map((template) => (
                  <button
                    key={template.id}
                    className={`template-choice ${property.template === template.id ? "selected" : ""}`}
                    data-guide-template-choice
                    aria-pressed={property.template === template.id}
                    onClick={() => update("template", template.id)}
                  >
                    <TemplateMiniature
                      template={template.id}
                      image={property.images[0]}
                    />
                    <div>
                      <span>
                        <strong>{template.name}</strong>
                        <small>{template.tag}</small>
                      </span>
                      <span className="radio-circle">
                        {property.template === template.id && (
                          <Check size={14} />
                        )}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
          <div className="editor-step-actions">
            {step > 0 ? (
              <button
                className="button secondary"
                onClick={() => setStep(step - 1)}
              >
                <ArrowLeft size={16} />
                Înapoi
              </button>
            ) : (
              <span />
            )}
            {intake ? (
              <button
                type="button"
                className="button primary"
                onClick={() => void goToStep(1)}
              >
                Continuă la cont <ArrowRight size={17} />
              </button>
            ) : publicationStep ? (
              property.status === "published" ? (
                <Link
                  className="button primary"
                  href={
                    demo ? paths.preview(property.id) : publicPath(property)
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={16} /> Vezi site-ul publicat
                </Link>
              ) : (
                <button
                  type="button"
                  className="button primary"
                  data-guide-publish
                  disabled={busy || uploading || Boolean(stepRequirement)}
                  aria-describedby={
                    stepRequirement ? "editor-step-requirement" : undefined
                  }
                  onClick={() => void startPublication()}
                >
                  <Globe2 size={16} />
                  {preparing ? preparingPresentation : "Publică prezentarea"}
                </button>
              )
            ) : step < 2 ? (
              <button
                className="button dark"
                data-guide-editor-next
                disabled={busy || uploading || Boolean(stepRequirement)}
                aria-describedby={
                  stepRequirement ? "editor-step-requirement" : undefined
                }
                onClick={() => goToStep(step + 1)}
              >
                {preparing
                  ? preparingPresentation
                  : step === 0
                    ? "Adaugă fotografiile"
                    : "Alege designul"}
                <ArrowRight size={17} />
              </button>
            ) : (
              <button
                className="button primary"
                data-guide-preview
                disabled={busy || uploading}
                onClick={() => void openPreview()}
              >
                <Globe2 size={16} />
                {preparing
                  ? preparingPresentation
                  : agencyProperty
                    ? "Previzualizează proprietatea"
                    : "Deschide editorul site-ului"}
              </button>
            )}
            {!intake && step < 2 && stepRequirement && (
              <small
                id="editor-step-requirement"
                className="editor-step-requirement"
              >
                {stepRequirement}
              </small>
            )}
          </div>
        </fieldset>
        <aside className="editor-aside">
          <div className="editor-preview-card">
            <span className="eyebrow">SITE-UL TĂU PRINDE CONTUR</span>
            <TemplateMiniature
              template={property.template}
              image={property.images[0]}
            />
            <h3>{property.title || "Următoarea ta proprietate"}</h3>
            <p>{property.location || "Un loc căruia să-i spui acasă"}</p>
            <div className="editor-site-link">
              <Globe2 size={14} />
              <span>
                {PLATFORM_DOMAIN}
                {property.address_slug
                  ? publicPath(property)
                  : "/adresa-proprietatii-tale"}
              </span>
            </div>
            {saved && !busy && (
              <Link
                href={paths.preview(property.id)}
                target="_blank"
                className="button secondary full-button"
              >
                <Eye size={15} />
                Previzualizează site-ul salvat
              </Link>
            )}
            {!agencyProperty &&
              !demo &&
              !busy &&
              existing?.status === "published" && (
                <PropertySharing property={existing} ownerId={managedOwnerId} />
              )}
            {!intake && dirty && (
              <small className="unsaved-hint">
                Salvează modificările pentru a actualiza previzualizarea
                completă.
              </small>
            )}
          </div>
          {profile && (
            <div className="agent-sync-card">
              <span className="eyebrow">{t.contact}</span>
              <div>
                <span className="avatar">
                  <AgentAvatar profile={profile} />
                </span>
                <strong>
                  {profile.name}
                  <small>{profile.agency}</small>
                </strong>
                <CheckCircle2 size={17} />
              </div>
              <span>
                <Phone size={14} />
                {profile.phone}
              </span>
              <span>
                <Mail size={14} />
                {profile.email}
              </span>
              {managedOwnerId && profileErrors(profile).length > 0 && (
                <small>
                  Profilul de contact trebuie completat înainte de publicare.
                </small>
              )}
              {!agencyProperty && (
                <Link href={paths.profile}>
                  Editează datele de contact <ExternalLink size={12} />
                </Link>
              )}
            </div>
          )}
          {property.status === "published" && (
            <div className="published-card">
              <span>
                <CheckCircle2 size={19} />
                {demo ? "Publicat în demo" : "Site-ul tău este publicat"}
              </span>
              <p>
                {demo
                  ? "Salvat în acest browser. Distribuirea online este disponibilă după conectarea Supabase și a găzduirii."
                  : "Următorul tău client este la un link distanță."}
              </p>
              {!demo && (
                <>
                  <button
                    className="button secondary full-button"
                    onClick={copyLink}
                  >
                    <Copy size={14} />
                    Copiază linkul public
                  </button>
                  <Link
                    className="text-button"
                    href={publicPath(property)}
                    target="_blank"
                  >
                    Deschide site-ul publicat <ExternalLink size={14} />
                  </Link>
                </>
              )}
              {!agencyProperty && (
                <button
                  className="unpublish-button"
                  disabled={busy}
                  onClick={() => persist({ unpublish: true })}
                >
                  Șterge site-ul publicat
                </button>
              )}
            </div>
          )}
        </aside>
      </div>
      {published && (
        <p className="inline-notice success" role="status">
          {demo ? t.demoPublished : t.published}
        </p>
      )}
    </>
  );
}
