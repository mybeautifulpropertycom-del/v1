import {
  createLeadEmailDb,
  emailAddressPattern,
  escapeHtml,
  leadEmailConfiguration,
  runLeadEmailWorker,
  sendLeadEmail,
  type LeadEmailPayload,
  type LeadEmailWorkerOptions,
} from "./lead-notifications";
import {
  formatPrice,
  propertyExtraDetail,
  propertyTypeLabel,
  publicPath,
  type PublicProperty,
} from "./model";
import { PLATFORM_CONTACT_EMAIL, PLATFORM_NAME } from "./platform-brand";
import { viewingDateLabel } from "./viewing-date";
import {
  emailActionButton,
  transactionalEmailLayout,
} from "./transactional-email";

type Listing = Pick<
  PublicProperty,
  | "title"
  | "slug"
  | "address_slug"
  | "type"
  | "transaction"
  | "location"
  | "city"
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
>;

type Contact = {
  name: string;
  agency: string;
  phone: string;
  email: string;
  role: "owner" | "agent" | null;
};

type InquiryEmailJob = {
  inquiry_id: string;
  recipient: string;
  preferred_date: string | null;
  consented_at: string | null;
  sequence_step: "confirmation" | "followup";
  status: string;
  details: { property: Listing; contact: Contact };
  email_payload: LeadEmailPayload | null;
  lease_token: string;
};

const normalizedAddress = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function inquiryEmailPayload(
  job: Pick<
    InquiryEmailJob,
    "recipient" | "preferred_date" | "sequence_step" | "details"
  >,
  siteOrigin: string,
  senderEmail = PLATFORM_CONTACT_EMAIL,
): LeadEmailPayload {
  const { property, contact } = job.details;
  const viewing = Boolean(job.preferred_date);
  const followup = job.sequence_step === "followup";
  const city = property.city?.trim();
  const location = property.location.trim();
  const address =
    city &&
    location &&
    !` ${normalizedAddress(location)} `.includes(` ${normalizedAddress(city)} `)
      ? `${location}, ${city}`
      : location || city || "";
  const title = property.title.trim() || propertyTypeLabel(property.type);
  const subject = (
    followup
      ? `Detalii despre ${viewing ? "cererea ta de vizionare" : "mesajul tău"} pentru ${title}`
      : viewing
        ? "Am primit cererea de vizionare"
        : "Am primit mesajul dumneavoastră"
  )
    .replace(/[\r\n]+/g, " ")
    .slice(0, 200);
  const receipt = viewing
    ? "Am primit cererea dumneavoastră de vizionare"
    : "Am primit mesajul dumneavoastră";
  const reply = viewing
    ? "Veți fi contactat pentru confirmarea orei și a disponibilității."
    : "Persoana de contact poate răspunde folosind datele pe care le-ați lăsat.";
  const propertyReference = address ? `de la adresa ${address}` : `„${title}”`;
  const request = viewing ? "cererii de vizionare" : "mesajului transmis";
  const nextStep = viewing
    ? "Pentru a discuta ora și disponibilitatea, puteți lua legătura cu persoana de contact."
    : "Dacă aveți întrebări despre mesajul trimis, puteți răspunde la acest email sau folosi datele de contact de mai jos.";
  const intro = followup
    ? `Revenim cu detaliile ${request} pentru proprietatea ${propertyReference}. ${nextStep}`
    : `${receipt} pentru proprietatea ${propertyReference}. ${reply}`;
  const extra = propertyExtraDetail(property);
  const facts: [string, string][] = [
    ["Tipul proprietății", propertyTypeLabel(property.type)],
    ["Oferta", property.transaction === "rent" ? "Închiriere" : "Vânzare"],
    ["Preț", formatPrice(property)],
    ["Adresă", address],
    [
      "Suprafață utilă",
      property.area > 0
        ? `${property.area.toLocaleString("ro-RO")} ${property.area_unit === "sqft" ? "ft²" : "m²"}`
        : "",
    ],
    [extra?.label ?? "", extra?.value ?? ""],
    ["Anul construcției", property.construction_year?.toString() || ""],
    [
      "Dormitoare",
      property.type !== "Land" ? property.bedrooms.toLocaleString("ro-RO") : "",
    ],
    [
      "Băi",
      property.type !== "Land"
        ? property.bathrooms.toLocaleString("ro-RO")
        : "",
    ],
  ];
  const listedFacts = facts.filter(([, value]) => value);
  const amenities = [
    ...new Set(property.amenities.map((value) => value.trim()).filter(Boolean)),
  ];
  const publicEmail = emailAddressPattern.test(contact.email.trim())
    ? contact.email.trim()
    : "";
  const contactRows = [contact.name, contact.agency, contact.phone, publicEmail]
    .map((value) => value.trim())
    .filter(Boolean);
  const contactTitle =
    contact.role === "owner"
      ? "Contact proprietar"
      : contact.role === "agent"
        ? "Contact agent imobiliar"
        : "Date de contact";
  const preferredDate = job.preferred_date
    ? viewingDateLabel(job.preferred_date)
    : "";
  const url = new URL(publicPath(property), siteOrigin).href;
  const text = [
    "Bună ziua,",
    intro,
    preferredDate && `Data preferată pentru vizionare: ${preferredDate}`,
    !followup &&
      [
        title,
        ...listedFacts.map(([label, value]) => `${label}: ${value}`),
      ].join("\n"),
    !followup &&
      amenities.length > 0 &&
      ["Dotări și facilități", ...amenities.map((value) => `• ${value}`)].join(
        "\n",
      ),
    [contactTitle, ...contactRows].join("\n"),
    !followup && `Vezi proprietatea: ${url}`,
    "Vă mulțumim!",
    PLATFORM_NAME,
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = transactionalEmailLayout({
    siteOrigin,
    subject,
    preheader: intro,
    kicker: followup ? "DETALIILE SOLICITĂRII TALE" : "CONFIRMAREA SOLICITĂRII",
    heading: subject,
    introHtml: `<p style="margin:0 0 12px;font-size:15px;line-height:1.7">Bună ziua,</p><p style="margin:0;font-size:15px;line-height:1.7;overflow-wrap:anywhere">${escapeHtml(intro)}</p>`,
    bodyRows: `<tr><td style="padding:0 28px 24px">
${preferredDate ? `<p style="margin:0 0 20px;padding:14px 16px;background:#eef1e8;border:1px solid #e4e9dc;border-radius:10px;font-size:14px;line-height:1.7"><strong>Data preferată pentru vizionare</strong> · ${escapeHtml(preferredDate)}</p>` : ""}
${
  followup
    ? ""
    : `<h2 style="margin:0 0 14px;font-size:22px;font-weight:600;line-height:1.35;overflow-wrap:anywhere">${escapeHtml(title)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.7;table-layout:fixed">${listedFacts.map(([label, value]) => `<tr><th scope="row" align="left" width="46%" style="padding:9px 10px 9px 0;color:#788174;font-size:13px;font-weight:400;border-bottom:1px solid #eef0e9;overflow-wrap:anywhere">${escapeHtml(label)}</th><td style="padding:9px 0;color:#253d32;border-bottom:1px solid #eef0e9;overflow-wrap:anywhere">${escapeHtml(value)}</td></tr>`).join("")}</table>
${amenities.length ? `<h3 style="margin:25px 0 10px;font-size:16px;font-weight:600">Dotări și facilități</h3><p style="margin:0;font-size:14px;line-height:1.9;color:#59695e;overflow-wrap:anywhere">${amenities.map(escapeHtml).join(" &nbsp;·&nbsp; ")}</p>` : ""}`
}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;background:#eef1e8;border:1px solid #e4e9dc;border-radius:12px;table-layout:fixed"><tr><td style="padding:18px 20px"><h3 style="margin:0 0 8px;font-size:15px;font-weight:600">${escapeHtml(contactTitle)}</h3><p style="margin:0;font-size:14px;line-height:1.9;overflow-wrap:anywhere">${contactRows.map(escapeHtml).join("<br>")}</p></td></tr></table>
${followup ? "" : `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px"><tr>${emailActionButton(url, "Vezi proprietatea", false, { wrapLabel: true })}</tr></table>`}
<p style="margin:24px 0 0;font-size:15px;line-height:1.7">Vă mulțumim!</p></td></tr>`,
    footer:
      "Ai primit acest email deoarece ai trimis o solicitare prin pagina proprietății.",
  });
  return {
    from: `${PLATFORM_NAME} <${senderEmail}>`,
    to: [job.recipient],
    reply_to: publicEmail || senderEmail,
    subject,
    text,
    html,
  };
}

export async function runInquiryEmailWorker(
  options: LeadEmailWorkerOptions = {},
) {
  const config = leadEmailConfiguration(options.env);
  if (!config) return { configured: false, processed: 0, sent: 0 };
  const fetcher = options.fetcher || fetch;
  const db = createLeadEmailDb(config, fetcher);
  const { data, error } = await db.rpc("claim_inquiry_emails", {
    batch_size: 2,
  });
  if (error?.code === "PGRST202")
    return { configured: false, processed: 0, sent: 0 };
  if (error) throw new Error("Inquiry email queue unavailable.");
  const jobs = (data || []) as InquiryEmailJob[];
  const results = await Promise.all(
    jobs.map(async (job) => {
      if (job.sequence_step === "followup" && job.consented_at) {
        // Do not deliver frozen promotional emails left in the queue during rollout.
        const skipped = await db.rpc("finish_inquiry_email", {
          job_id: job.inquiry_id,
          job_lease: job.lease_token,
          delivered_id: null,
          failure_code: "followup_replaced",
          retryable: false,
        });
        if (skipped.error || skipped.data !== true)
          console.warn(
            JSON.stringify({ event: "inquiry_email_acknowledgement_failed" }),
          );
        return false;
      }
      let payload = job.email_payload;
      if (!payload) {
        payload = inquiryEmailPayload(
          job,
          config.siteOrigin,
          config.senderEmail,
        );
        const saved = await db
          .from("inquiry_email_sequences")
          .update({ email_payload: payload })
          .eq("inquiry_id", job.inquiry_id)
          .eq("lease_token", job.lease_token)
          .eq("status", "processing")
          .select("email_payload")
          .maybeSingle();
        if (saved.error || !saved.data) return false;
        payload = saved.data.email_payload as LeadEmailPayload;
      }
      const { providerId, failure, retryable } = await sendLeadEmail(
        config.apiKey,
        `inquiry-${job.sequence_step}/${job.inquiry_id}`,
        payload,
        fetcher,
      );
      const finished = await db.rpc("finish_inquiry_email", {
        job_id: job.inquiry_id,
        job_lease: job.lease_token,
        delivered_id: providerId,
        failure_code: failure,
        retryable,
      });
      if (finished.error || finished.data !== true) {
        console.warn(
          JSON.stringify({ event: "inquiry_email_acknowledgement_failed" }),
        );
        return false;
      }
      if (!providerId)
        console.warn(
          JSON.stringify({ event: "inquiry_email_deferred", code: failure }),
        );
      return Boolean(providerId);
    }),
  );
  return {
    configured: true,
    processed: jobs.length,
    sent: results.filter(Boolean).length,
  };
}

export async function runInquiryEmailWorkers() {
  const [owner, inquiry] = await Promise.allSettled([
    runLeadEmailWorker(),
    runInquiryEmailWorker(),
  ]);
  if (inquiry.status === "rejected")
    console.warn(JSON.stringify({ event: "inquiry_email_worker_failed" }));
  if (owner.status === "rejected") throw owner.reason;
  return {
    ...owner.value,
    inquiry: inquiry.status === "fulfilled" ? inquiry.value : null,
  };
}
