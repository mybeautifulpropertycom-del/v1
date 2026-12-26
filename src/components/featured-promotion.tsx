"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  Check,
  Clock3,
  MapPin,
  Megaphone,
  Sparkles,
  X,
} from "lucide-react";
import { accountRequest } from "@/lib/admin-client";
import { formatPrice } from "@/lib/model";
import {
  FEATURED_CAPACITY,
  featuredCountdown,
  featuredSegmentLabel,
  type FeaturedPayment,
  type FeaturedProperty,
  type FeaturedQuote,
} from "@/lib/featured-promotions";
import { FeaturedPaymentForm } from "./featured-payment-form";
import { useWorkspace } from "./workspace-provider";
import "@/styles/featured-promotions.css";

type State = { propertyId: string; endsAt: string; source: "paid" | "admin" };
type Context = {
  states: Record<string, State>;
  now: number;
  register: (id: string) => () => void;
  refresh: () => void;
};
const FeaturedContext = createContext<Context | null>(null);

export function FeaturedPromotionsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { demo, profile } = useWorkspace();
  const watched = useRef(new Map<string, number>());
  const scheduled = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchor = useRef({ server: Date.now(), local: 0 });
  const [states, setStates] = useState<Record<string, State>>({});
  const [now, setNow] = useState(Date.now());
  const refresh = useCallback(() => {
    if (demo) return;
    const ids = [...watched.current.keys()];
    void (async () => {
      for (let index = 0; index < ids.length; index += 200) {
        const batch = ids.slice(index, index + 200);
        try {
          const result = await accountRequest("/api/featured", {
            action: "states",
            propertyIds: batch,
          });
          anchor.current = {
            server: Date.parse(result.serverNow),
            local: performance.now(),
          };
          setStates((previous) => {
            const next = { ...previous };
            for (const id of batch) delete next[id];
            for (const state of result.states as State[])
              next[state.propertyId] = state;
            return next;
          });
        } catch {
          /* The property remains usable while promotion availability loads. */
        }
      }
    })();
  }, [demo, profile.id]);
  const register = useCallback(
    (id: string) => {
      watched.current.set(id, (watched.current.get(id) ?? 0) + 1);
      if (scheduled.current) clearTimeout(scheduled.current);
      scheduled.current = setTimeout(refresh, 60);
      return () => {
        const count = (watched.current.get(id) ?? 1) - 1;
        if (count) watched.current.set(id, count);
        else watched.current.delete(id);
      };
    },
    [refresh],
  );
  useEffect(() => {
    setStates({});
    anchor.current = { server: Date.now(), local: performance.now() };
    const timer = setInterval(
      () =>
        setNow(
          anchor.current.server + performance.now() - anchor.current.local,
        ),
      1000,
    );
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 30000);
    const focus = () => refresh();
    window.addEventListener("focus", focus);
    return () => {
      clearInterval(timer);
      clearInterval(poll);
      if (scheduled.current) clearTimeout(scheduled.current);
      window.removeEventListener("focus", focus);
    };
  }, [refresh]);
  return (
    <FeaturedContext.Provider value={{ states, now, register, refresh }}>
      {children}
    </FeaturedContext.Provider>
  );
}

export function FeaturedPromotionButton({
  property,
}: {
  property: FeaturedProperty;
}) {
  const { demo } = useWorkspace();
  const context = useContext(FeaturedContext);
  const [open, setOpen] = useState(false);
  useEffect(
    () => context?.register(property.id),
    [context?.register, property.id],
  );
  const active = context?.states[property.id];
  const remaining = active
    ? featuredCountdown(active.endsAt, context?.now ?? Date.now())
    : null;
  return (
    <>
      <button
        type="button"
        className={`featured-promote-button${active && remaining !== "00:00:00" ? " is-active" : ""}`}
        data-featured-promote={property.id}
        disabled={property.status !== "published"}
        title={
          property.status !== "published"
            ? "Publică anunțul înainte de promovare"
            : "Promovare în căutările platformei"
        }
        onClick={() => setOpen(true)}
      >
        {active && remaining !== "00:00:00" ? (
          <>
            <Sparkles size={15} /> Promovat <span>{remaining}</span>
          </>
        ) : (
          <>
            <Megaphone size={15} /> Promovează <ArrowUpRight size={14} />
          </>
        )}
      </button>
      {open && (
        <FeaturedPromotionDialog
          property={property}
          demo={demo}
          onClose={() => setOpen(false)}
          onUpdated={() => context?.refresh()}
        />
      )}
    </>
  );
}

function useServerClock(serverNow?: string) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const server = serverNow ? Date.parse(serverNow) : Date.now();
    const local = performance.now();
    setNow(server);
    const timer = setInterval(
      () => setNow(server + performance.now() - local),
      1000,
    );
    return () => clearInterval(timer);
  }, [serverNow]);
  return now;
}

export function FeaturedPromotionDialog({
  property,
  demo = false,
  onClose,
  onUpdated,
  returnedOrder,
}: {
  property: FeaturedProperty;
  demo?: boolean;
  onClose: () => void;
  onUpdated: () => void;
  returnedOrder?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [quote, setQuote] = useState<FeaturedQuote | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [payment, setPayment] = useState<FeaturedPayment | null>(null);
  const [checking, setChecking] = useState<string | null>(
    returnedOrder ?? null,
  );
  const [delayed, setDelayed] = useState(false);
  const callbacks = useRef({ onUpdated, onClose });
  callbacks.current = { onUpdated, onClose };
  const refresh = useCallback(async () => {
    if (demo) return;
    const result = await accountRequest(
      `/api/featured?property=${property.id}`,
    );
    setQuote(result);
    setError("");
  }, [demo, property.id]);
  const now = useServerClock(quote?.serverNow);
  const refreshedExpiry = useRef<string | null>(null);
  useEffect(() => {
    const expiry = quote?.active?.endsAt ?? quote?.nextAvailableAt;
    if (
      !expiry ||
      Date.parse(expiry) > now ||
      refreshedExpiry.current === expiry ||
      demo
    )
      return;
    refreshedExpiry.current = expiry;
    void refresh()
      .then(() => callbacks.current.onUpdated())
      .catch(() => {});
  }, [now, quote?.active?.endsAt, quote?.nextAvailableAt, demo, refresh]);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      element?.close();
      document.body.style.overflow = overflow;
      previous?.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    let active = true;
    const load = () => {
      if (active)
        void refresh().catch((reason) => {
          if (active) setError(reason.message);
        });
    };
    load();
    const timer = setInterval(load, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    if (!checking) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    setDelayed(false);
    const check = async () => {
      try {
        const result = await accountRequest(`/api/featured?order=${checking}`);
        if (!active) return;
        if (result.receipt.state !== "pending") {
          setChecking(null);
          setPayment(null);
          setNotice(
            result.receipt.state === "active"
              ? result.receipt.live
                ? "Promovarea este activă. Anunțul tău beneficiază de 24 de ore de vizibilitate prioritară."
                : "Plata de test este confirmată. Anunțul nu este promovat în căutările publice."
              : result.receipt.state === "refunded"
                ? "Plata a fost rambursată. Promovarea nu este activă."
                : result.receipt.state === "ended"
                  ? "Cele 24 de ore de promovare s-au încheiat."
                  : "Promovarea nu este activă. Verifică starea plății înainte de a continua.",
          );
          callbacks.current.onUpdated();
          await refresh();
          return;
        }
      } catch (reason) {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Confirmarea plății întârzie.",
          );
      }
      if (!active) return;
      if (Date.now() - started < 60000)
        timer = setTimeout(() => void check(), 3000);
      else setDelayed(true);
    };
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [checking, refresh]);

  function close() {
    if (busy) return;
    if (payment && !checking)
      void accountRequest("/api/featured", {
        action: "cancel",
        orderId: payment.orderId,
      })
        .then(() => callbacks.current.onUpdated())
        .catch(() => {});
    callbacks.current.onClose();
  }
  const occupied = quote?.occupied ?? 0;
  const activePromotion =
    quote?.active && Date.parse(quote.active.endsAt) > now;
  const full = occupied >= FEATURED_CAPACITY && !quote?.pending;
  async function begin() {
    if (busy || !quote || full || activePromotion || !quote.segment) return;
    setBusy(true);
    setError("");
    try {
      const result = await accountRequest("/api/featured", {
        action: quote.isAdmin ? "grant" : "checkout",
        propertyId: property.id,
      });
      if (quote.isAdmin) {
        setQuote(result.quote);
        setNotice(
          "Promovare activată de administrator pentru 24 de ore. Nu s-a efectuat nicio plată.",
        );
        callbacks.current.onUpdated();
      } else if (result.processing) setChecking(result.orderId);
      else {
        setPayment(result);
        await refresh();
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Promovarea nu a putut fi pregătită.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="featured-dialog"
      aria-labelledby="featured-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <button
        className="featured-dialog-close"
        type="button"
        aria-label="Închide promovarea"
        disabled={busy}
        onClick={close}
      >
        <X size={20} />
      </button>
      <div className="featured-dialog-intro">
        <span className="featured-eyebrow">
          <Sparkles size={15} /> VIZIBILITATE PENTRU PROPRIETATEA TA
        </span>
        <h2 id="featured-dialog-title">Un loc printre primele.</h2>
        <p>
          Oferă anunțului tău o poziție prioritară în căutările relevante de pe
          Următoarea Proprietate.
        </p>
      </div>
      <div className="featured-dialog-columns">
        <section className="featured-details" aria-label="Detaliile promovării">
          <div className="featured-property-preview">
            {property.images[0] && <img src={property.images[0]} alt="" />}
            <div>
              <h3>{property.title || "Proprietate fără titlu"}</h3>
              <p>
                <MapPin size={14} />
                {property.location}
              </p>
              <strong>{formatPrice(property)}</strong>
            </div>
          </div>
          <div className="featured-benefits">
            <span>
              <strong>5</strong> poziții promovate
            </span>
            <span>
              <strong>24 h</strong> vizibilitate prioritară
            </span>
            <span>
              <strong>95 lei</strong> o singură plată
            </span>
          </div>
          <ul className="featured-inclusions">
            <li>
              <Check size={16} /> Prioritate în segmentul anunțului
            </li>
            <li>
              <Check size={16} /> Badge „Recomandat” în căutările platformei
            </li>
            <li>
              <Check size={16} /> Mai multă vizibilitate pentru potențiali
              clienți
            </li>
          </ul>
          {quote?.segment && (
            <div className="featured-segment">
              <span>SEGMENTUL PROPRIETĂȚII</span>
              <p>{featuredSegmentLabel(quote.segment)}</p>
            </div>
          )}
          <p className="featured-scope">
            Poziționarea se aplică orașului, tipului, ofertei și segmentului de
            preț al anunțului. În căutările generale, recomandările se rotesc.
            Paginile White Label păstrează ordinea lor obișnuită. Orașul,
            oferta, categoria și segmentul de preț rămân cele rezervate pe
            durata promovării.
          </p>
        </section>
        <section
          className="featured-checkout"
          aria-label="Disponibilitate și plată"
        >
          {quote?.mode === "test" && (
            <p className="featured-test-notice">
              Mod de test · Nu se încasează bani și nu se ocupă locuri în
              căutările publice.
            </p>
          )}
          {demo ? (
            <div className="featured-availability">
              <h3>Promovare în platformă</h3>
              <p>
                Conectează-te într-un cont real pentru a verifica locurile
                disponibile și a promova anunțul.
              </p>
            </div>
          ) : activePromotion ? (
            <div className="featured-availability is-active" role="status">
              <Sparkles size={23} />
              <h3>Promovare activă</h3>
              <p>Timp rămas în promovare</p>
              <strong className="featured-countdown">
                {featuredCountdown(quote!.active!.endsAt, now)}
              </strong>
            </div>
          ) : checking ? (
            <div className="featured-availability" role="status">
              <h3>{delayed ? "Confirmarea întârzie" : "Confirmăm plata…"}</h3>
              <p>
                {delayed
                  ? "Poți închide fereastra. Promovarea se va actualiza după confirmarea plății."
                  : "Activarea se face după verificarea plății pe server."}
              </p>
            </div>
          ) : full && !payment ? (
            <div className="featured-availability is-full">
              <Clock3 size={23} />
              <h3>Cele 5 locuri sunt ocupate</h3>
              <p>
                {quote?.nextAvailableAt
                  ? "Următorul loc se poate elibera în"
                  : "Se verifică o plată. Disponibilitatea se actualizează automat."}
              </p>
              {quote?.nextAvailableAt && (
                <strong className="featured-countdown">
                  {featuredCountdown(quote.nextAvailableAt, now)}
                </strong>
              )}
            </div>
          ) : !payment && quote?.pending ? (
            <div className="featured-availability">
              <h3>Locul tău este rezervat</h3>
              <p>Poți continua aceeași plată. Rezervarea temporară expiră în</p>
              <strong className="featured-countdown">
                {featuredCountdown(quote.pending.reservedUntil, now)}
              </strong>
            </div>
          ) : !payment && quote ? (
            <div className="featured-availability">
              <span className="featured-places">
                {Math.max(0, FEATURED_CAPACITY - occupied)} din 5 locuri
                disponibile
              </span>
              <h3>Pregătit să fii mai vizibil?</h3>
              <p>Promovarea începe după activare și durează 24 de ore.</p>
            </div>
          ) : null}
          {!demo && !quote && !error && (
            <p role="status">Verificăm disponibilitatea…</p>
          )}
          {notice && (
            <p className="featured-notice" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {quote && !quote.segment && (
            <p>
              Completează localitatea și prețul proprietății pentru a verifica
              segmentul de promovare.
            </p>
          )}
          {payment && !checking && !activePromotion && (
            <>
              <h3>Promovează pentru 24 de ore</h3>
              <p className="featured-reservation">
                Locul este rezervat temporar pentru finalizarea plății.
              </p>
              <FeaturedPaymentForm
                {...payment}
                onBusyChange={setBusy}
                onComplete={() => setChecking(payment.orderId)}
              />
            </>
          )}
          {quote && !payment && !checking && !activePromotion && !full && (
            <button
              className="button primary featured-pay-button"
              type="button"
              onClick={() => void begin()}
              disabled={
                busy ||
                !quote.segment ||
                quote.property.status !== "published" ||
                (!quote.enabled && !quote.isAdmin)
              }
            >
              {busy
                ? "Se pregătește…"
                : quote.isAdmin
                  ? "Activează 24 de ore · Administrator"
                  : quote.pending
                    ? "Continuă plata · 95 lei"
                    : "Promovează acum · 95 lei"}
            </button>
          )}
          {quote && !quote.enabled && !quote.isAdmin && !activePromotion && (
            <p className="featured-payment-note">
              Plata promovării nu este disponibilă momentan.
            </p>
          )}
          {quote?.isAdmin && !activePromotion && (
            <p className="featured-payment-note">
              Activarea de administrator este gratuită și folosește un loc din
              aceleași 5 poziții.
            </p>
          )}
        </section>
      </div>
    </dialog>
  );
}

export function FeaturedPaymentReturn() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const context = useContext(FeaturedContext);
  const orderId = params.get("featured_order");
  const [property, setProperty] = useState<FeaturedProperty | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!orderId) {
      setProperty(null);
      return;
    }
    let active = true;
    void accountRequest(`/api/featured?order=${encodeURIComponent(orderId)}`)
      .then((result) => {
        if (active) setProperty(result.property);
      })
      .catch((reason) => {
        if (active) setError(reason.message);
      });
    return () => {
      active = false;
    };
  }, [orderId]);
  function close() {
    const next = new URLSearchParams(params.toString());
    next.delete("featured_order");
    router.replace(`${path}${next.size ? `?${next}` : ""}`);
    context?.refresh();
  }
  if (!orderId) return null;
  if (error)
    return (
      <p className="form-error" role="alert">
        {error}
        <button className="text-button" onClick={close}>
          Închide
        </button>
      </p>
    );
  return property ? (
    <FeaturedPromotionDialog
      key={orderId}
      property={property}
      returnedOrder={orderId}
      onClose={close}
      onUpdated={() => context?.refresh()}
    />
  ) : (
    <p role="status">Verificăm promovarea…</p>
  );
}
