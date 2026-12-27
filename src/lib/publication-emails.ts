// Server-only transactional publication receipts. No provider credentials reach clients.
import {
  createLeadEmailDb,
  emailAddressPattern,
  escapeHtml,
  leadEmailConfiguration,
  sendLeadEmail,
  type LeadEmailPayload,
  type LeadEmailWorkerOptions,
} from "./lead-notifications";
import {
  formatPrice,
  propertyExtraDetail,
  propertyTypeLabel,
  publicPath,
  type Property,
  type Profile,
} from "./model";
import { legacyPropertySlug } from "./property-url";
import { propertyShareSource, shareImageVersion } from "./property-share-image";
import { PLATFORM_CONTACT_EMAIL, PLATFORM_NAME } from "./platform-brand";

export type PublicationEmailListing = Pick<
  Property,
  | "id"
  | "slug"
  | "address_slug"
  | "title"
  | "description"
  | "location"
  | "city"
  | "county"
  | "type"
  | "transaction"
  | "price"
  | "currency"
  | "area"
  | "area_unit"
  | "land_area"
  | "floor"
  | "total_floors"
  | "construction_year"
  | "bedrooms"
  | "bathrooms"
  | "amenities"
  | "images"
  | "template"
>;
export type PublicationEmailJob = {
  id: string;
  recipient: string;
  kind: "confirmation" | "agency_notice";
  lease_token: string;
  email_payload: LeadEmailPayload | null;
  details: {
    recipientName: string;
    agencyName?: string | null;
    publishedAt: string;
    property: PublicationEmailListing;
    contact: Pick<Profile, "name" | "agency" | "phone" | "email"> & {
      role?: Profile["profile_role"];
    };
  };
};

const normalized = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const singleLine = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

export function publicationEmailPayload(
  job: Pick<PublicationEmailJob, "recipient" | "kind" | "details">,
  siteOrigin: string,
  senderEmail = PLATFORM_CONTACT_EMAIL,
): LeadEmailPayload {
  const { property: p, contact, recipientName, agencyName } = job.details;
  if (
    !emailAddressPattern.test(job.recipient) ||
    !emailAddressPattern.test(senderEmail)
  )
    throw new Error("Publication email address is invalid.");
  const site = new URL(siteOrigin);
  const url = new URL(publicPath(p), site);
  if (
    site.protocol !== "https:" ||
    site.username ||
    site.password ||
    site.pathname !== "/" ||
    site.search ||
    site.hash ||
    url.origin !== site.origin
  )
    throw new Error("Publication email URL is invalid.");
  const link = url.href;
  const dashboardLink = new URL("/panou", site).href;
  const agencyNotice = job.kind === "agency_notice";
  const agentName = singleLine(contact.name) || "Agentul agenției";
  const subject = singleLine(
    agencyNotice
      ? `Agentul ${agentName} a postat un anunț`
      : "Anunțul a fost publicat cu succes",
  ).slice(0, 200);
  const title = p.title.trim() || propertyTypeLabel(p.type);
  const preheader = agencyNotice
    ? `${agentName} a publicat „${title}” în contul agenției ${agencyName || contact.agency}.`
    : `Anunțul „${title}” este online. Găsești mai jos detaliile și linkul public.`;
  const heading = agencyNotice
    ? "Un nou anunț în agenția ta."
    : "Anunțul a fost publicat cu succes.";
  const greeting = recipientName.trim()
    ? `Bună, ${recipientName.trim()},`
    : "Bună ziua,";
  const introduction = agencyNotice
    ? `Agentul ${agentName} a postat un anunț imobiliar în contul agenției ${agencyName || contact.agency}.`
    : "Anunțul imobiliar a fost publicat cu succes.";
  let address = p.location.trim();
  for (const part of [p.city, p.county]) {
    if (
      part?.trim() &&
      !` ${normalized(address)} `.includes(` ${normalized(part)} `)
    )
      address = [address, part.trim()].filter(Boolean).join(", ");
  }
  const extra = propertyExtraDetail(p);
  const facts = (
    [
      ["Tipul proprietății", propertyTypeLabel(p.type)],
      ["Tipul ofertei", p.transaction === "rent" ? "Închiriere" : "Vânzare"],
      ["Adresă", address],
      [
        p.transaction === "rent" ? "Chirie lunară" : "Preț de vânzare",
        formatPrice(p),
      ],
      [
        p.type === "Land" ? "Suprafață teren" : "Suprafață utilă",
        p.area > 0
          ? `${p.area.toLocaleString("ro-RO")} ${p.area_unit === "sqft" ? "ft²" : "m²"}`
          : "",
      ],
      [extra?.label || "", extra?.value || ""],
      ["Anul construcției", p.construction_year?.toString() || ""],
      [
        "Dormitoare",
        p.type === "Land" ? "" : p.bedrooms.toLocaleString("ro-RO"),
      ],
      ["Băi", p.type === "Land" ? "" : p.bathrooms.toLocaleString("ro-RO")],
      ["Fotografii", p.images.length.toLocaleString("ro-RO")],
    ] satisfies [string, string][]
  ).filter(([label, value]) => label && value);
  const amenities = [
    ...new Set(p.amenities.map((value) => value.trim()).filter(Boolean)),
  ];
  const contactFacts = (
    [
      ["Nume", contact.name],
      ["Agenție", agencyName || contact.agency || ""],
      ["Telefon", contact.phone],
      ["Email", contact.email],
    ] satisfies [string, string][]
  ).filter(([, value]) => value?.trim());
  const contactHeading =
    contact.role === "owner" ? "Datele proprietarului" : "Datele de contact";
  const footer = agencyNotice
    ? "Primești acest email deoarece administrezi agenția în care a fost publicat anunțul."
    : "Primești acest email deoarece anunțul a fost publicat din contul tău pe Următoarea Proprietate.";
  const text = [
    greeting,
    introduction,
    title,
    ...facts.map(([label, value]) => `${label}: ${value}`),
    p.description.trim() && `Descriere\n${p.description.trim()}`,
    amenities.length > 0 &&
      `Dotări și facilități\n${amenities.map((value) => `• ${value}`).join("\n")}`,
    [
      contactHeading,
      ...contactFacts.map(([label, value]) => `${label}: ${value}`),
    ].join("\n"),
    `Vezi detalii: ${link}`,
    `Intră în cont: ${dashboardLink}`,
    `Linkul complet al anunțului:\n${link}`,
    footer,
    PLATFORM_NAME,
  ]
    .filter(Boolean)
    .join("\n\n");
  const rows = (items: [string, string][]) =>
    items
      .map(
        ([label, value]) =>
          `<tr><td valign="top" style="padding:11px 0;border-bottom:1px solid #e8e9e1;color:#788174;font-size:13px;width:42%">${escapeHtml(label)}</td><td valign="top" style="padding:11px 0 11px 14px;border-bottom:1px solid #e8e9e1;color:#253d32;font-size:14px;font-weight:600;word-break:break-word">${escapeHtml(value)}</td></tr>`,
      )
      .join("");
  const source = propertyShareSource(p.images[0]);
  const cover =
    source && legacyPropertySlug.test(p.slug)
      ? new URL(`/p/${p.slug}/coperta.jpg?v=${shareImageVersion(source)}`, site)
          .href
      : null;
  const html = `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f3ed;color:#253d32;font-family:'Nunito Sans',Arial,sans-serif;-webkit-text-size-adjust:100%">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(singleLine(preheader))}${"&zwnj;&nbsp;".repeat(30)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f3ed"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:auto;background:#ffffff;border:1px solid #e5e7df;border-radius:20px;overflow:hidden">
<tr><td style="padding:25px 28px;background:#193f31;border-radius:20px 20px 0 0">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="44"><img src="${escapeHtml(new URL("/icon.png", site).href)}" alt="" width="40" height="40" style="display:block;border:0;border-radius:10px"></td><td style="padding-left:12px;color:#ffffff;font-size:18px;font-weight:600;line-height:1.2">Următoarea<br>Proprietate</td></tr></table></td></tr>
<tr><td style="padding:30px 28px 20px"><p style="margin:0 0 12px;color:#73816e;font-size:10px;line-height:1.5;letter-spacing:1.8px;font-weight:600">${agencyNotice ? "ACTIVITATEA AGENȚIEI" : "CONFIRMARE DE PUBLICARE"}</p>
<h1 style="margin:0 0 22px;font-family:'Nunito Sans',Arial,sans-serif;font-size:29px;font-weight:600;line-height:1.2;letter-spacing:-0.8px;color:#253d32">${escapeHtml(heading)}</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.7">${escapeHtml(greeting)}</p><p style="margin:0;font-size:15px;line-height:1.7">${escapeHtml(introduction)}</p></td></tr>
${cover ? `<tr><td style="padding:4px 28px 0"><a href="${escapeHtml(link)}"><img src="${escapeHtml(cover)}" alt="${escapeHtml(title)}" width="582" style="display:block;width:100%;max-width:582px;height:auto;border:0;border-radius:12px"></a></td></tr>` : ""}
<tr><td style="padding:24px 28px"><h2 style="margin:0 0 14px;font-size:22px;font-weight:600;line-height:1.35;letter-spacing:-0.4px">${escapeHtml(title)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows(facts)}</table>
${p.description.trim() ? `<h3 style="margin:25px 0 10px;font-size:16px;font-weight:600">Descrierea proprietății</h3><p style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:14px;line-height:1.8;color:#59695e">${escapeHtml(p.description.trim())}</p>` : ""}
${amenities.length ? `<h3 style="margin:25px 0 10px;font-size:16px;font-weight:600">Dotări și facilități</h3><p style="margin:0;font-size:14px;line-height:1.9;color:#59695e;word-break:break-word">${amenities.map(escapeHtml).join(" &nbsp;·&nbsp; ")}</p>` : ""}
</td></tr>
<tr><td style="padding:0 28px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1e8;border:1px solid #e4e9dc;border-radius:12px"><tr><td style="padding:18px 20px"><h3 style="margin:0 0 8px;font-size:15px;font-weight:600">${escapeHtml(contactHeading)}</h3><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows(contactFacts)}</table></td></tr></table></td></tr>
<tr><td style="padding:0 28px 30px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" bgcolor="#d96947" style="border-radius:8px;text-align:center;mso-padding-alt:14px 16px"><a href="${escapeHtml(link)}" style="display:inline-block;padding:14px 16px;border:1px solid #d96947;border-radius:8px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;white-space:nowrap">Vezi detalii</a></td><td width="10" style="width:10px;font-size:0;line-height:0">&nbsp;</td><td valign="middle" bgcolor="#ffffff" style="border-radius:8px;text-align:center;mso-padding-alt:14px 16px"><a href="${escapeHtml(dashboardLink)}" style="display:inline-block;padding:14px 16px;border:1px solid #d6dfd6;border-radius:8px;color:#264c39;text-decoration:none;font-size:14px;font-weight:600;white-space:nowrap">Intră în cont</a></td></tr></table>
<p style="margin:20px 0 5px;color:#788174;font-size:12px;line-height:1.6">Poți deschide anunțul și folosind linkul complet:</p><p style="margin:0;font-size:12px;line-height:1.7;word-break:break-all;overflow-wrap:anywhere"><a href="${escapeHtml(link)}" style="color:#264c39;text-decoration:underline;word-break:break-all">${escapeHtml(link)}</a></p></td></tr>
</table><p style="max-width:580px;margin:20px auto 0;color:#7a8275;font-size:11px;line-height:1.7;text-align:center">${escapeHtml(footer)}<br>${PLATFORM_NAME} · ${escapeHtml(site.hostname)}</p>
</td></tr></table></body></html>`;
  return {
    from: `${PLATFORM_NAME} <${senderEmail}>`,
    to: [job.recipient],
    reply_to:
      agencyNotice && emailAddressPattern.test(contact.email.trim())
        ? contact.email.trim()
        : senderEmail,
    subject,
    html,
    text,
  };
}

export async function runPublicationEmailWorker(
  options: LeadEmailWorkerOptions = {},
) {
  const config = leadEmailConfiguration(options.env);
  if (!config) return { configured: false, processed: 0, sent: 0 };
  const fetcher = options.fetcher || fetch;
  const db = createLeadEmailDb(config, fetcher);
  const { data, error } = await db.rpc("claim_publication_emails", {
    batch_size: 2,
  });
  // Deploy safely before the database installer is applied.
  if (error?.code === "PGRST202")
    return { configured: false, processed: 0, sent: 0 };
  if (error) throw new Error("Publication email queue unavailable.");
  const jobs = (data || []) as PublicationEmailJob[];
  const results = await Promise.all(
    jobs.map(async (job) => {
      const finish = async (
        providerId: string | null,
        failure: string | null,
        retryable: boolean,
      ) => {
        const saved = await db.rpc("finish_publication_email", {
          job_id: job.id,
          job_lease: job.lease_token,
          delivered_id: providerId,
          failure_code: failure,
          retryable,
        });
        if (saved.error || saved.data !== true) {
          console.warn(
            JSON.stringify({
              event: "publication_email_acknowledgement_failed",
            }),
          );
          return false;
        }
        return Boolean(providerId);
      };
      let payload: LeadEmailPayload;
      try {
        payload =
          job.email_payload ||
          publicationEmailPayload(job, config.siteOrigin, config.senderEmail);
      } catch {
        return finish(null, "invalid_publication_details", false);
      }
      const frozen = await db.rpc("begin_publication_email", {
        job_id: job.id,
        job_lease: job.lease_token,
        delivery_payload: payload,
      });
      if (frozen.error || !frozen.data) return false;
      const { providerId, failure, retryable } = await sendLeadEmail(
        config.apiKey,
        `publication-email/${job.id}`,
        frozen.data as LeadEmailPayload,
        fetcher,
      );
      return finish(providerId, failure, retryable);
    }),
  );
  return {
    configured: true,
    processed: jobs.length,
    sent: results.filter(Boolean).length,
  };
}

export async function wakePublicationEmailWorker() {
  try {
    return await runPublicationEmailWorker();
  } catch {
    console.warn(JSON.stringify({ event: "publication_email_worker_failed" }));
  }
}
