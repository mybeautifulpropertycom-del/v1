"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Phone } from "lucide-react";
import type { PublicProfile } from "@/lib/model";
import { usePropertyContactConversion } from "./property-contact-conversions";
import {
  PropertyWhatsAppLink,
  whatsappPhoneNumber,
} from "./property-whatsapp-link";
import "@/styles/property-mobile-contact.css";

export function PropertyMobileContact({
  phone,
  location,
  profileRole,
  startSection = "details",
  onOpenForm,
}: {
  phone: string;
  location: string;
  profileRole: PublicProfile["profile_role"];
  startSection?: "details" | "details-gallery";
  onOpenForm?: () => void;
}) {
  const trackContact = usePropertyContactConversion();
  const number = whatsappPhoneNumber(phone);
  const hasForm = Boolean(onOpenForm);
  const available = Boolean(number || hasForm);
  const bar = useRef<HTMLElement>(null);
  const [position, setPosition] = useState<"hidden" | "content" | "footer">(
    "hidden",
  );

  useEffect(() => {
    if (!available) return;
    const page = bar.current?.parentElement;
    const start = page?.querySelector(`#${startSection}`);
    const contact = page?.querySelector("#contact");
    const footer = page?.querySelector(".property-footer");
    if (!page || !start || !contact || !footer) return;

    const mobile = window.matchMedia("(max-width: 767px)");
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!mobile.matches) {
        setPosition("hidden");
        return;
      }
      const bottom = window.innerHeight;
      const footerRect = footer.getBoundingClientRect();
      const browsing =
        start.getBoundingClientRect().top < bottom &&
        contact.getBoundingClientRect().top >= bottom;
      // A tall phone may still show the end of the contact form above the footer.
      const atFooter = footerRect.top < bottom && footerRect.bottom > 0;
      setPosition(
        atFooter
          ? hasForm
            ? "hidden"
            : "footer"
          : browsing
            ? "content"
            : "hidden",
      );
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    const observer = new ResizeObserver(schedule);
    observer.observe(page);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [available, hasForm, startSection]);

  if (!available) return null;

  const callLabel =
    profileRole === "owner" ? "Apelează proprietarul" : "Apelează vânzătorul";

  return (
    <aside
      ref={bar}
      className="property-mobile-contact"
      aria-label="Contact rapid"
      hidden={position === "hidden"}
      data-position={position}
      data-has-form={hasForm || undefined}
      data-has-phone={Boolean(number) || undefined}
    >
      {number && (
        <>
          <PropertyWhatsAppLink
            phone={phone}
            location={location}
            variant="compact"
          />
          <a
            className="property-mobile-call"
            href={`tel:+${number}`}
            aria-label={callLabel}
            onClick={() => trackContact("phone")}
          >
            <Phone size={16} aria-hidden="true" />
            {!hasForm && callLabel}
          </a>
        </>
      )}
      {onOpenForm && (
        <button
          className="property-mobile-form"
          type="button"
          aria-haspopup="dialog"
          onClick={onOpenForm}
        >
          <CalendarDays size={16} aria-hidden="true" />
          Programează vizionarea
        </button>
      )}
    </aside>
  );
}
