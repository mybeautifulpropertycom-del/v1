"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ExternalLink,
  Film,
  Globe2,
  LockKeyhole,
  X,
} from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { trackFirstPublication } from "@/lib/ad-conversions";
import { publicPath, type Property } from "@/lib/model";
import { canOfferPropertyVideo } from "@/lib/property-video-upgrade";
import { adminRequest } from "@/lib/admin-client";
import {
  publicationPackages,
  type PublicationPackage,
} from "@/lib/publication-packages";
import {
  StripePaymentForm as PaymentForm,
  type BillingDetails,
} from "./stripe-payment-form";
import {
  PropertyVideoProgressPanel,
  PropertyVideoStatus,
} from "./property-video-progress";

type PublicationStatus = {
  enabled?: boolean;
  mode?: string;
  canPurchase?: boolean;
  paid?: boolean;
  allowed?: boolean;
  published?: boolean;
  publicPath?: string;
  publicationError?: string | null;
  videoStatus?: string | null;
  videoNeedsReview?: boolean;
  videoAttempts?: number;
  videoError?: string | null;
  videoProgress?: { completed: number; total: number } | null;
  canRetryVideo?: boolean;
  film?: { src: string; poster?: string } | null;
  package?: PublicationPackage | null;
  videoIncluded?: boolean;
  pendingVideoUpgrade?: boolean;
  upgradeAvailable?: boolean;
};
async function adminPublicationStatus(
  id: string,
  owner?: string,
): Promise<PublicationStatus> {
  const params = new URLSearchParams({ id, ...(owner ? { owner } : {}) });
  const details = await adminRequest(`properties?${params}`);
  const allowed = Boolean(
    details.packageLocked || details.grant || details.video,
  );
  return {
    allowed,
    published: details.property?.status === "published",
    videoIncluded: details.videoIncluded ?? true,
    package: allowed
      ? details.videoIncluded === false
        ? "photos"
        : "video"
      : null,
    videoStatus: details.video?.status,
    videoProgress: details.video?.total
      ? { completed: details.video.completed, total: details.video.total }
      : null,
    videoError: details.video?.error,
    canRetryVideo: false,
    film: details.video?.film,
  };
}
async function request(
  id: string,
  method: "GET" | "POST",
  retryVideo = false,
  selected: PublicationPackage = "video",
  ownerId?: string,
) {
  const { data } = await getSupabase()!.auth.getSession();
  if (!data.session) throw new Error("Autentifică-te din nou.");
  const response = await fetch(
    retryVideo
      ? "/api/video/retry"
      : `/api/billing/checkout${method === "GET" ? `?propertyId=${id}&workflow=publish${ownerId ? `&ownerId=${encodeURIComponent(ownerId)}` : ""}` : ""}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        "Content-Type": "application/json",
      },
      ...(method === "POST"
        ? {
            body: JSON.stringify({
              propertyId: id,
              ...(ownerId ? { ownerId } : {}),
              embedded: true,
              package: selected,
              ...(selected === "video" && { videoOnly: true }),
              ...(selected === "photos" && { publishFree: true }),
            }),
          }
        : {}),
      signal: AbortSignal.timeout(55000),
    },
  );
  const body = await response.json();
  if (!response.ok)
    throw new Error(
      body.error || "Publicarea este temporar indisponibilă. Încearcă din nou.",
    );
  return body;
}

export function publishFreePresentation(
  id: string,
): Promise<PublicationStatus> {
  return request(id, "POST", false, "photos");
}

function publicationConversionKey(propertyId: string) {
  return `google-ads:publication:${propertyId}`;
}

export function rememberPublicationAttempt(property: Property) {
  if (property.status !== "draft" || property.first_published_at) return;
  try {
    sessionStorage.setItem(publicationConversionKey(property.id), "pending");
  } catch {
    // Continue with publication when browser storage is unavailable.
  }
}

export async function reportPublicationConversion(propertyId: string) {
  try {
    const key = publicationConversionKey(propertyId);
    if (sessionStorage.getItem(key) !== "pending") return;
    sessionStorage.removeItem(key);

    const { data } = await getSupabase()!.auth.getSession();
    if (!data.session) return;
    const response = await fetch(
      `/api/properties/first-publication?propertyId=${encodeURIComponent(propertyId)}`,
      {
        headers: { Authorization: `Bearer ${data.session.access_token}` },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (response.ok && (await response.json()).firstPublication === true)
      trackFirstPublication(data.session.user.id);
  } catch {
    // Tracking is best effort.
  }
}

function Modal({
  onClose,
  children,
  video = false,
}: {
  onClose: () => void;
  children: React.ReactNode;
  video?: boolean;
}) {
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const focus = document.activeElement as HTMLElement | null;
    const previous = document.body.style.overflow;
    element.current?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      element.current?.close();
      document.body.style.overflow = previous;
      focus?.focus();
    };
  }, []);
  // Native dialog focus containment also handles Stripe's cross-origin iframe.
  return (
    <dialog
      className={`publish-dialog${video ? " video-generation-dialog" : ""}`}
      ref={element}
      aria-labelledby="publish-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <button
        className="publish-dialog-close"
        type="button"
        onClick={onClose}
        aria-label="Închide fereastra de publicare"
      >
        <X size={22} />
      </button>
      {children}
    </dialog>
  );
}
type Publish = (
  selected?: PublicationPackage,
  prepared?: Property,
) => Promise<void>;

export function usePropertyPublication(options: {
  property: Property | undefined;
  demo: boolean;
  isAdmin?: boolean;
  managedOwnerId?: string;
  agencyOwnerId?: string;
  disabled: boolean;
  prepare: () => Promise<Property | null>;
  returnUrl?: string;
  onPublished: (propertyId: string) => Promise<void>;
  onPublicationComplete?: (propertyId: string) => void;
  packageInEditor?: boolean;
  lazyStatus?: boolean;
  publishDemo?: () => Promise<void>;
}) {
  const { isAdmin = false, managedOwnerId } = options;
  const administrator = useRef(isAdmin);
  administrator.current = isAdmin;
  const current = useRef(options);
  current.current = options;
  const [open, setOpen] = useState(false),
    [status, setStatus] = useState<PublicationStatus>({}),
    [phase, setPhase] = useState<
      | "loading"
      | "video"
      | "payment"
      | "confirming"
      | "success"
      | "demo"
      | "error"
    >("loading"),
    [error, setError] = useState("");
  const [payment, setPayment] = useState<{
    clientSecret: string;
    publishableKey: string;
    billingDetails: BillingDetails;
    amount: number;
  } | null>(null);
  const [selectedPackage, setSelectedPackage] =
    useState<PublicationPackage>("photos");
  const [preparingPayment, setPreparingPayment] = useState(false);
  const preparedProperty = useRef<Property | null>(null);
  const attemptedPackage = useRef<PublicationPackage | undefined>(undefined);
  const resumedCheckout = useRef(false);
  const [retrying, setRetrying] = useState(false);
  const [videoError, setVideoError] = useState("");
  const pending = useRef(false),
    generation = useRef(0),
    reported = useRef(false);
  const id = options.property?.id;
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const refresh = useCallback(async () => {
    if (!id || current.current.demo) return;
    const result: PublicationStatus = managedOwnerId
      ? await adminPublicationStatus(id, managedOwnerId)
      : await request(id, "GET", false, "video", current.current.agencyOwnerId);
    if (result.published && !managedOwnerId && !administrator.current)
      void reportPublicationConversion(id);
    setStatus(result);
    if (
      result.published &&
      current.current.property?.status !== "published" &&
      !reported.current
    ) {
      reported.current = true;
      try {
        await current.current.onPublished(id);
      } catch (e) {
        reported.current = false;
        throw e;
      }
    }
    if (result.publicationError) throw new Error(result.publicationError);
    return result;
  }, [id, managedOwnerId]);
  useEffect(() => {
    reported.current = options.property?.status === "published";
  }, [options.property?.status, id]);
  useEffect(() => {
    if (!options.demo && id && !options.lazyStatus)
      void refresh().catch(() => {});
  }, [id, options.demo, options.lazyStatus, refresh]);
  useEffect(() => {
    if (!options.returnUrl || !id || options.demo || resumedCheckout.current)
      return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("checkout") !== "return") return;
    resumedCheckout.current = true;
    const failed = ["failed", "canceled"].includes(
      url.searchParams.get("redirect_status") ?? "",
    );
    for (const key of [
      "checkout",
      "payment_intent",
      "payment_intent_client_secret",
      "redirect_status",
    ])
      url.searchParams.delete(key);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    setSelectedPackage("video");
    attemptedPackage.current = "video";
    setOpen(true);
    if (failed)
      setError(
        "Verificarea cardului nu a fost finalizată. Ciorna este salvată.",
      );
    setPhase(failed ? "error" : "confirming");
  }, [id, options.demo, options.returnUrl]);
  useEffect(() => {
    if (!open || phase !== "confirming") return;
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    async function poll() {
      try {
        const result = await refresh();
        if (!active) return;
        if (
          result?.published &&
          (attemptedPackage.current !== "video" ||
            (result.videoIncluded !== false && result.allowed))
        ) {
          setPhase("success");
          if (id) current.current.onPublicationComplete?.(id);
          return;
        }
        if (result?.mode !== "live" && result?.paid) {
          setError(
            "Plata de test a fost confirmată. Proprietatea rămâne o ciornă privată.",
          );
          setPhase("error");
          return;
        }
        if (attempts++ < 30) timer = setTimeout(poll, 2000);
        else {
          setError(
            current.current.property?.status === "published"
              ? "Plata este în curs de confirmare. Prezentarea cu fotografii rămâne publicată. Verifică starea în câteva momente; nu trebuie să plătești din nou."
              : "Plata este în curs de confirmare. Ciorna este salvată. Verifică starea în câteva momente; nu trebuie să plătești din nou.",
          );
          setPhase("error");
        }
      } catch (e) {
        if (active) {
          setError(
            e instanceof Error ? e.message : "Confirmarea este indisponibilă.",
          );
          setPhase("error");
        }
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, open, phase, refresh]);
  useEffect(() => {
    if (
      !id ||
      options.demo ||
      !["queued", "processing", "failed"].includes(status.videoStatus || "")
    )
      return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible")
        void refresh().catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [id, options.demo, status.videoStatus, refresh]);
  const publish: Publish = useCallback(async (selected, prepared) => {
    if (pending.current || (!prepared && current.current.disabled)) return;
    pending.current = true;
    const attempt = ++generation.current;
    setOpen(true);
    setPreparingPayment(selected === "video");
    setPhase(selected === "video" ? "video" : "loading");
    setError("");
    setPayment(null);
    try {
      selected = selected ?? "photos";
      attemptedPackage.current = selected;
      if (selected) setSelectedPackage(selected);
      if (prepared || !selected) preparedProperty.current = prepared ?? null;
      const property =
        preparedProperty.current || (await current.current.prepare());
      if (!property)
        throw new Error(
          "Verifică detaliile proprietății și salvează modificările, apoi încearcă din nou.",
        );
      if (attempt !== generation.current) return;
      preparedProperty.current = property;
      if (current.current.demo) {
        setPhase("demo");
        return;
      }
      const offer = publicationPackages[selected];
      const publishAsAdmin = administrator.current;
      if (!publishAsAdmin) rememberPublicationAttempt(property);
      const result = publishAsAdmin
        ? await adminRequest("publish", {
            propertyId: property.id,
            ownerId: managedOwnerId,
            reason:
              "Publicare de către administrator din editorul proprietății",
            package: selected,
            ...(selected === "video" && { videoOnly: true }),
          })
        : await request(
            property.id,
            "POST",
            false,
            selected,
            current.current.agencyOwnerId,
          );
      if (!publishAsAdmin && result.published && !result.publicationError)
        void reportPublicationConversion(property.id);
      if (attempt !== generation.current) return;
      if (result.publicationError) throw new Error(result.publicationError);
      if (
        result.published &&
        selected === "video" &&
        result.videoIncluded === false
      )
        throw new Error(
          "Pachetul existent necesită verificare înainte de adăugarea videoclipului. Nu s-a efectuat nicio plată.",
        );
      if (result.published) {
        await current.current.onPublished(property.id);
        reported.current = true;
        setStatus((s) => ({
          ...s,
          published: true,
          allowed: true,
          paid: result.paid ?? s.paid,
          package: result.package ?? selected,
          videoIncluded: result.videoIncluded ?? offer.includesVideo,
          publicPath: result.publicPath || publicPath(property),
          videoStatus:
            (result.videoIncluded ?? offer.includesVideo)
              ? s.videoStatus || (administrator.current ? "queued" : null)
              : null,
        }));
        setPhase("success");
        current.current.onPublicationComplete?.(property.id);
      } else if (result.processing) {
        setPhase("confirming");
      } else if (result.testPaid) {
        setError(
          "Plata de test a fost confirmată. Proprietatea rămâne o ciornă privată.",
        );
        setPhase("error");
      } else if (result.clientSecret && result.publishableKey) {
        if (
          (result.package && result.package !== selected) ||
          (result.amount && result.amount !== offer.amount)
        )
          throw new Error(
            "Varianta de plată s-a schimbat. Verifică alegerea înainte de a continua.",
          );
        setStatus((s) => ({
          ...s,
          mode: result.mode,
          allowed: false,
          videoIncluded: offer.includesVideo,
          package: selected,
        }));
        setPayment({ ...result, amount: result.amount ?? offer.amount });
        setPhase("payment");
      } else
        throw new Error("Formularul securizat de plată nu a putut fi deschis.");
    } catch (e) {
      if (attempt === generation.current) {
        setError(
          e instanceof Error ? e.message : "Publicarea nu este disponibilă.",
        );
        setPhase("error");
      }
    } finally {
      pending.current = false;
      setPreparingPayment(false);
    }
  }, []);
  const offerVideo = useCallback(async () => {
    if (pending.current || current.current.disabled) return;
    preparedProperty.current = null;
    attemptedPackage.current = "video";
    setSelectedPackage("video");
    setPayment(null);
    setError("");
    setOpen(true);
    setPhase("video");
    if (!current.current.demo) {
      try {
        const latest = await refresh();
        if (
          latest?.allowed &&
          latest.videoIncluded !== false &&
          (latest.film || latest.videoStatus)
        )
          setPhase("success");
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Starea videoclipului nu a putut fi verificată.",
        );
      }
    }
  }, [refresh]);
  const close = () => {
    generation.current++;
    preparedProperty.current = null;
    setOpen(false);
    setPayment(null);
  };
  const videoStatus = (
    <PropertyVideoStatus
      status={status.videoStatus}
      progress={status.videoProgress}
      needsReview={status.videoNeedsReview}
    />
  );
  const videoPanel =
    status.videoStatus === "completed" &&
    status.film?.src ? null : status.videoStatus ? (
      <PropertyVideoProgressPanel
        status={status.videoStatus}
        progress={status.videoProgress}
        needsReview={status.videoNeedsReview}
      >
        {status.videoStatus === "failed" &&
          !status.videoNeedsReview &&
          status.canRetryVideo !== false && (
            <button
              type="button"
              className="button secondary"
              disabled={retrying}
              onClick={async () => {
                if (!id || retrying) return;
                setRetrying(true);
                setVideoError("");
                try {
                  await request(
                    id,
                    "POST",
                    true,
                    "video",
                    current.current.agencyOwnerId,
                  );
                  setStatus((s) => ({ ...s, videoStatus: "queued" }));
                } catch (e) {
                  setVideoError(
                    e instanceof Error ? e.message : "Încearcă din nou.",
                  );
                } finally {
                  setRetrying(false);
                }
              }}
            >
              {retrying
                ? "Filmul este adăugat în coadă…"
                : "Reîncearcă filmul · Fără cost suplimentar"}
            </button>
          )}
        {videoError && <p role="alert">{videoError}</p>}
      </PropertyVideoProgressPanel>
    ) : (
      <div className="property-video-prompt">
        <Film size={30} strokeWidth={1.3} />
        <h3>Dă viață proprietății tale.</h3>
        <p>
          {options.property?.status === "published"
            ? "Filmul va apărea automat aici când este gata."
            : "Generează un videoclip de prezentare din fotografiile tale."}
        </p>
        {options.property?.status !== "published" && (
          <button
            type="button"
            className="button primary"
            disabled={options.disabled}
            onClick={() => void publish()}
          >
            <Globe2 size={16} />
            Publică proprietatea
          </button>
        )}
      </div>
    );
  const freePublication =
    isAdmin || status.allowed || selectedPackage === "photos";
  const dialog = open ? (
    <Modal onClose={close} video={selectedPackage === "video"}>
      <div className="publish-dialog-heading">
        <span className="eyebrow">
          {status.mode === "test" && !freePublication
            ? "MOD DE TEST STRIPE"
            : selectedPackage === "video"
              ? "VIDEO DIN FOTOGRAFIILE PROPRIETĂȚII"
              : "O PRIMĂ IMPRESIE MEMORABILĂ"}
        </span>
        <h2
          id="publish-dialog-title"
          className={
            selectedPackage === "video"
              ? "publication-choice-heading"
              : undefined
          }
        >
          {phase === "success"
            ? selectedPackage === "video"
              ? "Videoclipul proprietății"
              : "Proprietatea este publicată."
            : phase === "video"
              ? "Generează video"
              : phase === "payment"
                ? "Plată securizată"
                : selectedPackage === "video"
                  ? "Generează video"
                  : "Pregătită pentru următorul capitol."}
        </h2>
        <p>{options.property?.title || "Site-ul proprietății tale"}</p>
      </div>
      {phase === "video" && (
        <div className="video-generation-offer">
          <p className="video-generation-example-label">Exemplu de videoclip</p>
          <video
            className="publication-example-video"
            src="/videos/publication-video-example.mp4"
            poster="/videos/publication-video-example-poster.webp"
            aria-label="Exemplu de videoclip de prezentare"
            controls
            playsInline
            preload="none"
          />
          <p>
            Vom genera un videoclip de prezentare din fotografiile pe care le-ai
            adăugat proprietății. După finalizare, videoclipul va apărea în
            prezentare și îl vei putea descărca.
          </p>
          <div className="video-generation-price">
            <strong>{isAdmin ? "Gratuit" : "175 RON"}</strong>
            <span>Plată unică · Fără abonament</span>
          </div>
          {options.property?.status !== "published" && (
            <p>
              Publică mai întâi prezentarea gratuită cu fotografii, apoi poți
              genera videoclipul.
            </p>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button
            type="button"
            className="button primary publish-choice-continue"
            disabled={
              options.property?.status !== "published" || preparingPayment
            }
            onClick={() => void publish("video")}
          >
            {preparingPayment
              ? isAdmin
                ? "Se pregătește videoclipul…"
                : "Se încarcă formularul…"
              : isAdmin
                ? "Generează video · Administrator"
                : "Continuă la plată · 175 RON"}
          </button>
        </div>
      )}
      {phase === "error" && (
        <div className="publish-offer">
          <div>
            <strong>
              {freePublication ? (
                "Gratuit"
              ) : (
                <>
                  {publicationPackages[selectedPackage].price}{" "}
                  <small>RON</small>
                </>
              )}
            </strong>
            <span>
              {isAdmin
                ? "Publicare de către administrator · Gratuit"
                : status.allowed
                  ? "Fără o plată suplimentară pentru publicare"
                  : selectedPackage === "photos"
                    ? "Publicare cu fotografii · Fără card"
                    : "Plată unică · Fără abonament"}
            </span>
          </div>
          <ul>
            <li>
              <Check size={16} />
              Site-ul publicat al proprietății
            </li>
            {publicationPackages[selectedPackage].includesVideo && (
              <li>
                <Check size={16} />
                Un film de prezentare din fotografiile tale
              </li>
            )}
            <li>
              <Check size={16} />
              Posibilitatea de a edita în continuare site-ul proprietății
            </li>
          </ul>
          <p>
            {!publicationPackages[selectedPackage].includesVideo
              ? "Prezentarea cu fotografii se publică gratuit."
              : freePublication
                ? "Site-ul va fi publicat gratuit. Filmul inclus va fi adăugat când este gata."
                : "Videoclipul se generează după confirmarea plății. Prezentarea cu fotografii rămâne publicată."}
          </p>
        </div>
      )}
      {phase === "loading" && (
        <p className="publish-status" role="status">
          {isAdmin
            ? "Se salvează și se publică gratuit proprietatea…"
            : selectedPackage === "video"
              ? "Se pregătește generarea videoclipului…"
              : "Se salvează site-ul și se pregătește publicarea…"}
        </p>
      )}
      {phase === "payment" && payment && (
        <>
          <p className="publish-selected-package">
            {publicationPackages[selectedPackage].name} · {payment.amount / 100}{" "}
            RON
          </p>
          <PaymentForm
            returnUrl={options.returnUrl}
            {...payment}
            onComplete={() => {
              setPayment(null);
              setPhase("confirming");
            }}
            onError={(message) => {
              setError(message);
              setPhase("error");
            }}
          />
          <p className="publish-secure">
            <LockKeyhole size={14} />
            Plată securizată prin Stripe
          </p>
        </>
      )}
      {phase === "confirming" && (
        <p className="publish-status" role="status">
          Se confirmă plata și se pregătește videoclipul…
        </p>
      )}
      {phase === "error" && (
        <div className="publish-error">
          <p role="alert">{error}</p>
          {selectedPackage === "video" && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setError("");
                setPhase("confirming");
              }}
            >
              Verifică starea plății
            </button>
          )}
          <button
            type="button"
            className="text-button"
            onClick={() => void publish(attemptedPackage.current)}
          >
            Încearcă din nou
          </button>
        </div>
      )}
      {phase === "demo" && (
        <div className="publish-status">
          <p>
            Aceasta este o demonstrație în browser. Nu se efectuează plăți și nu
            se generează filme.
          </p>
          <button
            className="button primary"
            onClick={async () => {
              try {
                if (selectedPackage === "video") {
                  close();
                  return;
                }
                await current.current.publishDemo?.();
                setPhase("success");
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : "Publicarea a eșuat.",
                );
                setPhase("error");
              }
            }}
          >
            {selectedPackage === "video"
              ? "Înapoi la editare"
              : "Publică în demo"}
          </button>
        </div>
      )}
      {phase === "success" && (
        <div className="publish-success">
          {selectedPackage === "video" && status.film?.src && (
            <video
              className="publication-example-video"
              src={status.film.src}
              poster={status.film.poster}
              controls
              playsInline
              preload="none"
            />
          )}
          <Check size={32} />
          {status.videoIncluded !== false && status.videoStatus ? (
            <>
              <p role="status">
                {status.film?.src
                  ? "Videoclipul este gata."
                  : "Generarea videoclipului este pregătită."}
              </p>
              <p>Filmul inclus va apărea pe site când este gata.</p>
            </>
          ) : (
            <p role="status">
              Site-ul proprietății a fost publicat și pregătit de distribuire.
            </p>
          )}
          {!options.demo && (
            <a
              className="button primary"
              href={status.publicPath || publicPath(options.property!)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Vezi site-ul publicat <ExternalLink size={16} />
            </a>
          )}
          <button type="button" className="button secondary" onClick={close}>
            Înapoi la editare
          </button>
        </div>
      )}
    </Modal>
  ) : null;
  const canUpgradeVideo = canOfferPropertyVideo({
    status: options.property?.status || "draft",
    videoIncluded: options.demo ? false : status.videoIncluded,
    film: status.film,
    videoStatus: status.videoStatus,
    pendingVideoUpgrade: status.pendingVideoUpgrade,
    upgradeAvailable: status.upgradeAvailable,
  });
  return {
    publish,
    offerVideo,
    dialog,
    canUpgradeVideo,
    videoEntitled: Boolean(status.allowed && status.videoIncluded !== false),
    videoPanel:
      canUpgradeVideo ||
      status.videoIncluded === false ||
      status.pendingVideoUpgrade
        ? null
        : videoPanel,
    videoStatus: status.videoIncluded === false ? null : videoStatus,
    videoIncluded: status.videoIncluded !== false,
    film:
      status.videoIncluded === false ? undefined : (status.film ?? undefined),
  };
}
