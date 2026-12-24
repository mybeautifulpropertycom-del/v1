import { whatsappPhoneNumber } from "@/lib/whatsapp";

export function WhatsAppContactLink({
  phone,
  message,
  children,
  className,
}: {
  phone: string;
  message: string;
  children: string;
  className?: string;
}) {
  const number = whatsappPhoneNumber(phone);
  if (!number) return null;
  return (
    <a
      className={["whatsapp-contact-link", className].filter(Boolean).join(" ")}
      href={`https://wa.me/${number}?text=${encodeURIComponent(message)}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      <img src="/images/whatsapp-mark.svg" width={18} height={18} alt="" />
      <span>{children}</span>
    </a>
  );
}
