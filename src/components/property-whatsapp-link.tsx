import { ArrowUpRight, MessageCircle } from "lucide-react";
import Image from "next/image";
import { whatsappPhoneNumber } from "@/lib/whatsapp";
import { usePropertyContactConversion } from "./property-contact-conversions";

export { whatsappPhoneNumber } from "@/lib/whatsapp";

export function PropertyWhatsAppLink({
  phone,
  location,
  variant = "standard",
  className,
}: {
  phone: string;
  location: string;
  variant?: "standard" | "compact" | "button";
  className?: string;
}) {
  const trackContact = usePropertyContactConversion();
  const number = whatsappPhoneNumber(phone);
  if (!number) return null;
  const compact = variant === "compact";

  const address = location.trim().replace(/\s+/gu, " ").replace(/\.+$/u, "");
  const road =
    /^(str(?:ada)?\.?|bulevardul|b-dul|bd\.?|[șs]oseaua|calea|aleea|intrarea|splaiul|pia[țt]a)\s+/iu.exec(
      address,
    );
  const roadName = road
    ? `${/^str/iu.test(road[1]) ? "strada" : road[1].toLocaleLowerCase("ro-RO")} ${address.slice(road[0].length)}`
    : "";
  const property = roadName
    ? `proprietatea de pe ${roadName}`
    : address
      ? `proprietatea de la adresa ${address}`
      : "această proprietate";
  const text = encodeURIComponent(`Bună ziua! Sunt interesat de ${property}.`);

  return (
    <a
      href={`https://wa.me/${number}?text=${text}`}
      target="_blank"
      rel="noopener noreferrer"
      className={
        [compact && "property-mobile-whatsapp", className]
          .filter(Boolean)
          .join(" ") || undefined
      }
      aria-label={compact ? "Trimite mesaj pe WhatsApp" : undefined}
      onClick={() => trackContact("whatsapp")}
    >
      {variant === "standard" ? (
        <MessageCircle size={17} aria-hidden="true" />
      ) : (
        <Image src="/images/whatsapp-mark.svg" width={18} height={18} alt="" />
      )}
      {!compact && <span>Trimite mesaj pe WhatsApp</span>}
      {variant === "standard" && <ArrowUpRight size={15} aria-hidden="true" />}
    </a>
  );
}
