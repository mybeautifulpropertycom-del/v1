import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, Check, Inbox, Mail, Phone } from "lucide-react";
import { inquiryPropertyTitle, type Inquiry } from "@/lib/inquiry-crm";
import { safePhone } from "@/lib/model";
import { DeleteAction } from "./delete-action";

export function InquiryInboxList<T extends Inquiry>({
  inquiries,
  titles,
  busy,
  demo = false,
  agent = false,
  onRead,
  onDelete,
  renderAction,
  propertyHref = (id) => `/panou/proprietati/${id}`,
}: {
  inquiries: T[];
  titles: Map<string, string>;
  busy: string | null;
  demo?: boolean;
  agent?: boolean;
  onRead?: (id: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  renderAction?: (inquiry: T) => ReactNode;
  propertyHref?: (id: string) => string | null;
}) {
  return inquiries.length ? (
    <div className="inquiries-list">
      {inquiries.map((item) => {
        const href = item.property_id && propertyHref(item.property_id);
        return (
          <article
            className={`inquiry-card${!item.read_at ? " inquiry-unread" : ""}`}
            key={item.id}
          >
            <div className="inquiry-card-head">
              <div>
                <h3>{item.name}</h3>
                {item.is_demo && (
                  <span className="inquiry-demo-label">Demonstrativ</span>
                )}
                {!item.read_at && <span className="lead-new-label">Nou</span>}
                <small>{inquiryPropertyTitle(item, titles)}</small>
              </div>
              <small>
                {new Date(item.created_at).toLocaleString("ro-RO", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </small>
            </div>
            <p>{item.message}</p>
            <div className="inquiry-card-links">
              {onRead && !item.read_at && (
                <button
                  type="button"
                  className="lead-mark-read"
                  disabled={busy !== null}
                  onClick={() => void onRead(item.id)}
                  aria-label={`Marchează mesajul de la ${item.name} ca citit`}
                >
                  <Check size={14} />
                  {busy === item.id ? "Se salvează…" : "Marchează ca citit"}
                </button>
              )}
              <a href={item.is_demo ? undefined : `mailto:${item.email}`}>
                <Mail size={14} />
                {item.email}
              </a>
              {item.phone && (
                <a
                  href={
                    item.is_demo ? undefined : `tel:${safePhone(item.phone)}`
                  }
                >
                  <Phone size={14} />
                  {item.phone}
                </a>
              )}
              {renderAction?.(item)}
              {href && (
                <Link href={href}>
                  Vezi proprietatea <ArrowUpRight size={14} />
                </Link>
              )}
              {onDelete && (
                <DeleteAction
                  label={`Șterge mesajul de la ${item.name}`}
                  confirmation={
                    agent
                      ? `Ștergi solicitarea de la ${item.name} din Mesaje, Calendar și CRM? Datele de contact și mesajul vor fi eliminate definitiv.`
                      : `Ștergi mesajul de la ${item.name}? Datele de contact și mesajul vor fi eliminate definitiv. Acțiunea nu poate fi anulată.`
                  }
                  onDelete={() => onDelete(item.id)}
                  disabled={busy !== null}
                />
              )}
            </div>
          </article>
        );
      })}
      <p className="form-intro">
        {!agent && "Sunt afișate cele mai recente 100 de mesaje. "}
        Răspunsurile se deschid în aplicația de e-mail sau telefon.
      </p>
    </div>
  ) : (
    <div className="empty-state">
      <Inbox size={37} />
      <h3>Niciun mesaj. Deocamdată.</h3>
      <p>
        {!onRead
          ? "Agentul nu a primit încă solicitări."
          : demo
            ? "Acestea sunt mesaje demonstrative. După conectarea Supabase, mesajele de pe site-urile publicate vor apărea aici."
            : "Când cineva te contactează printr-un site publicat, mesajul apare aici."}
      </p>
      {onRead && (
        <Link className="button secondary" href="/panou">
          Înapoi la proprietățile mele <ArrowUpRight size={16} />
        </Link>
      )}
    </div>
  );
}
