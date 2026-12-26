"use client";

import { useEffect, useRef, useState } from "react";
import {
  loadStripe,
  type Stripe,
  type StripeElements,
  type StripePaymentElement,
} from "@stripe/stripe-js";
import { LockKeyhole } from "lucide-react";

export function FeaturedPaymentForm({
  clientSecret,
  publishableKey,
  billingDetails,
  returnUrl,
  onComplete,
  onBusyChange,
}: {
  clientSecret: string;
  publishableKey: string;
  billingDetails: { name: string; email: string; phone: string };
  returnUrl: string;
  onComplete: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const stripe = useRef<Stripe | null>(null);
  const elements = useRef<StripeElements | null>(null);
  const submitting = useRef(false);
  const callbacks = useRef({ onComplete, onBusyChange });
  callbacks.current = { onComplete, onBusyChange };
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let payment: StripePaymentElement | undefined;
    setReady(false);
    setError("");
    void (async () => {
      try {
        const sdk = await loadStripe(publishableKey);
        if (!active) return;
        if (!sdk)
          throw new Error("Formularul de plată nu a putut fi încărcat.");
        stripe.current = sdk;
        elements.current = sdk.elements({
          clientSecret,
          locale: "ro",
          appearance: {
            theme: "stripe",
            variables: {
              colorPrimary: "#1c4736",
              borderRadius: "10px",
              fontFamily: "Arial, sans-serif",
            },
          },
        });
        payment = elements.current.create("payment", {
          // With card as the only method, tabs omit the accordion's "Card" header.
          layout: "tabs",
          wallets: { applePay: "never", googlePay: "never", link: "never" },
          fields: {
            billingDetails: {
              name: "never",
              email: "never",
              phone: "never",
              address: "if_required",
            },
          },
        });
        payment.on("ready", () => {
          if (active) setReady(true);
        });
        payment.on("loaderror", () => {
          if (active)
            setError(
              "Formularul securizat nu a putut fi încărcat. Reîncearcă în câteva momente.",
            );
        });
        if (root.current) payment.mount(root.current);
      } catch (reason) {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Plata nu este disponibilă momentan.",
          );
      }
    })();
    return () => {
      active = false;
      payment?.destroy();
      stripe.current = null;
      elements.current = null;
    };
  }, [clientSecret, publishableKey]);

  return (
    <form
      className="featured-payment"
      onSubmit={async (event) => {
        event.preventDefault();
        if (
          !ready ||
          !stripe.current ||
          !elements.current ||
          submitting.current
        )
          return;
        submitting.current = true;
        setBusy(true);
        setError("");
        callbacks.current.onBusyChange(true);
        try {
          const result = await stripe.current.confirmPayment({
            elements: elements.current,
            confirmParams: {
              return_url: returnUrl,
              payment_method_data: { billing_details: billingDetails },
            },
            redirect: "if_required",
          });
          if (result.error)
            throw new Error(
              result.error.message || "Cardul nu a putut fi autorizat.",
            );
          callbacks.current.onComplete();
        } catch (reason) {
          setError(
            reason instanceof Error
              ? reason.message
              : "Plata nu a putut fi confirmată.",
          );
        } finally {
          submitting.current = false;
          setBusy(false);
          callbacks.current.onBusyChange(false);
        }
      }}
    >
      <p className="featured-payment-security">
        <LockKeyhole size={15} aria-hidden="true" /> Plată securizată prin
        Stripe
      </p>
      <div ref={root} className="featured-card-fields" />
      {!ready && !error && <p role="status">Se încarcă formularul de plată…</p>}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="button primary featured-pay-button"
        disabled={!ready || busy}
      >
        {busy ? "Se confirmă plata…" : "Plătește 95 lei · Promovează 24 de ore"}
      </button>
      <p className="featured-payment-note">
        Fără abonament. Activare după confirmarea plății.
      </p>
    </form>
  );
}
