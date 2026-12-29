import { escapeHtml } from "./email-format";
import { PLATFORM_ORIGIN } from "./platform-brand";
import {
  emailActionButton,
  transactionalEmailLayout,
} from "./transactional-email";

export type AuthEmailTemplate = {
  id: string;
  supabaseName: string;
  subject: string;
  html: string;
};

function authEmail({
  heading,
  introduction,
  action,
  label,
  notice,
}: {
  heading: string;
  introduction: string;
  action: string;
  label: string;
  notice: string;
}) {
  // Only these server-owned Go template expressions replace this URL; no user HTML is accepted.
  const placeholder = "https://auth-template.invalid/action";
  return transactionalEmailLayout({
    siteOrigin: PLATFORM_ORIGIN,
    subject: heading,
    preheader: introduction,
    kicker: "CONTUL TĂU",
    heading: heading.replaceAll("e-mail", "e‑mail"),
    introHtml: `<p style="margin:0;font-size:15px;line-height:1.7">${escapeHtml(introduction)}</p>`,
    bodyRows: `<tr><td style="padding:0 28px 30px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${emailActionButton(placeholder, label, false, { wrapLabel: true })}</tr></table>
<p style="margin:20px 0 5px;color:#788174;font-size:12px;line-height:1.6">Dacă butonul nu se deschide, folosește linkul complet:</p><p style="margin:0 0 24px;font-size:12px;line-height:1.7;word-break:break-all;overflow-wrap:anywhere"><a href="${placeholder}" style="color:#264c39;text-decoration:underline;word-break:break-all">${placeholder}</a></p>
<p style="margin:0 0 20px;font-size:13px;line-height:1.7;color:#788174">${escapeHtml(notice)}</p>
<p style="margin:0;font-size:15px;line-height:1.7">Cu drag,<br><strong style="font-weight:600">Echipa Următoarea Proprietate</strong></p></td></tr>`,
    footer:
      "Acesta este un mesaj despre contul tău de pe Următoarea Proprietate.",
  }).replaceAll(placeholder, action);
}

export function authEmailTemplates(): AuthEmailTemplate[] {
  const signup = authEmail({
    heading: "Confirmă adresa de e-mail",
    introduction:
      "Bine ai venit la Următoarea Proprietate. Confirmă adresa în următoarele 24 de ore.",
    action:
      "{{ .SiteURL }}/confirma-email#token_hash={{ .TokenHash }}&amp;type=signup",
    label: "Confirmă adresa de e-mail",
    notice: "Dacă nu ai creat acest cont, poți ignora acest e-mail.",
  });
  const anonymousSignup = authEmail({
    heading: "Confirmă adresa de e-mail",
    introduction:
      "Bine ai venit la Următoarea Proprietate. Confirmă adresa în următoarele 24 de ore pentru a te putea autentifica ulterior cu e-mailul și parola.",
    action:
      "{{ .SiteURL }}/confirma-email#token_hash={{ .TokenHash }}&amp;type=email_change",
    label: "Confirmă adresa de e-mail",
    notice: "Dacă nu ai creat acest cont, poți ignora acest e-mail.",
  });
  const emailChange = authEmail({
    heading: "Confirmă schimbarea adresei de e-mail",
    introduction:
      "Pentru a continua schimbarea adresei din contul tău Următoarea Proprietate, deschide linkul de mai jos.",
    action: "{{ .ConfirmationURL }}",
    label: "Confirmă schimbarea adresei",
    notice: "Dacă nu ai solicitat această schimbare, poți ignora e-mailul.",
  });
  const reset = authEmail({
    heading: "Resetează parola",
    introduction:
      "Am primit o cerere de resetare a parolei pentru contul tău de pe Următoarea Proprietate. Apasă pe linkul de mai jos pentru a alege o parolă nouă.",
    action: "{{ .ConfirmationURL }}",
    label: "Resetează parola",
    notice: "Dacă nu ai cerut resetarea parolei, poți ignora acest e-mail.",
  });
  return [
    {
      id: "confirm-signup",
      supabaseName: "Confirm sign up",
      subject: "Confirmă adresa de e-mail",
      html: signup,
    },
    {
      id: "confirm-email-change",
      supabaseName: "Change email address",
      subject: "Confirmă adresa de e-mail",
      html: `{{ if .Email }}\n${emailChange}\n{{ else }}\n${anonymousSignup}\n{{ end }}\n`,
    },
    {
      id: "reset-password",
      supabaseName: "Reset password",
      subject: "Resetează parola",
      html: reset,
    },
  ];
}
