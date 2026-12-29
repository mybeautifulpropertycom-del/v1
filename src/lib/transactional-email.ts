import { escapeHtml } from "./email-format";
import { PLATFORM_NAME } from "./platform-brand";

export function transactionalEmailSite(origin: string) {
  const site = new URL(origin);
  if (
    site.protocol !== "https:" ||
    site.username ||
    site.password ||
    site.pathname !== "/" ||
    site.search ||
    site.hash
  )
    throw new Error("Email URL is invalid.");
  return site;
}

export function emailActionButton(
  href: string,
  label: string,
  secondary = false,
  { wrapLabel = false }: { wrapLabel?: boolean } = {},
) {
  const url = new URL(href);
  if (url.protocol !== "https:" || url.username || url.password)
    throw new Error("Email action URL is invalid.");
  const background = secondary ? "#ffffff" : "#d96947";
  const border = secondary ? "#d6dfd6" : "#d96947";
  const color = secondary ? "#264c39" : "#ffffff";
  return `<td valign="middle" bgcolor="${background}" style="border-radius:8px;text-align:center;mso-padding-alt:14px 16px"><a href="${escapeHtml(url.href)}" style="display:inline-block;padding:14px 16px;border:1px solid ${border};border-radius:8px;color:${color};text-decoration:none;font-size:13px;font-weight:600;${wrapLabel ? "white-space:normal;line-height:1.5" : "white-space:nowrap"}">${escapeHtml(label)}</a></td>`;
}

// introHtml and bodyRows are server-rendered, escaped fragments from the email builders.
export function transactionalEmailLayout({
  siteOrigin,
  subject,
  preheader,
  kicker,
  heading,
  introHtml,
  bodyRows,
  footer,
}: {
  siteOrigin: string;
  subject: string;
  preheader: string;
  kicker: string;
  heading: string;
  introHtml: string;
  bodyRows: string;
  footer: string;
}) {
  const site = transactionalEmailSite(siteOrigin);
  const preview = preheader.replace(/[\r\n]+/g, " ").trim();
  return `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title><style>@media only screen and (max-width:480px){.email-brand{font-size:15px!important}.email-heading{font-size:22px!important}}</style></head>
<body style="margin:0;padding:0;background:#f4f3ed;color:#253d32;font-family:'Nunito Sans',Arial,sans-serif;-webkit-text-size-adjust:100%">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(preview)}${"&zwnj;&nbsp;".repeat(30)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f3ed"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:auto;background:#ffffff;border:1px solid #e5e7df;border-radius:20px;overflow:hidden">
<tr><td style="padding:25px 28px;background:#193f31;border-radius:20px 20px 0 0">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="44"><img src="${escapeHtml(new URL("/icon.png", site).href)}" alt="" width="40" height="40" style="display:block;border:0;border-radius:10px"></td><td class="email-brand" style="padding-left:12px;color:#ffffff;font-size:18px;font-weight:600;line-height:1.25">Următoarea<br>Proprietate</td></tr></table></td></tr>
<tr><td style="padding:30px 28px 20px"><p style="margin:0 0 12px;color:#73816e;font-size:10px;line-height:1.5;letter-spacing:1.8px;font-weight:600">${escapeHtml(kicker)}</p>
<h1 class="email-heading" style="margin:0 0 22px;font-family:'Nunito Sans',Arial,sans-serif;font-size:24px;font-weight:600;line-height:1.25;letter-spacing:-0.5px;color:#253d32;word-break:break-word;overflow-wrap:anywhere">${escapeHtml(heading)}</h1>
${introHtml}</td></tr>
${bodyRows}
</table><p style="max-width:580px;margin:20px auto 0;color:#7a8275;font-size:11px;line-height:1.7;text-align:center">${escapeHtml(footer)}<br>${PLATFORM_NAME} · ${escapeHtml(site.hostname)}</p>
</td></tr></table></body></html>`;
}
