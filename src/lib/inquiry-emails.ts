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
  cancel_token: string | null;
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
    | "recipient"
    | "preferred_date"
    | "cancel_token"
    | "sequence_step"
    | "details"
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
      ? `Detalii despre cererea ta de vizionare pentru ${title}`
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
  const intro = followup
    ? `Revenim cu detaliile cererii de vizionare pentru proprietatea ${propertyReference}. Pentru a discuta ora și disponibilitatea, puteți lua legătura cu persoana de contact.`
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
  const cancelUrl =
    job.cancel_token && !followup
      ? new URL(
          `/api/inquiries/opreste-email?cod=${job.cancel_token}`,
          siteOrigin,
        ).href
      : "";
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
    cancelUrl && `Oprește mesajul de reamintire pentru vizionare: ${cancelUrl}`,
    PLATFORM_NAME,
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = `<div lang="ro" style="font:16px/1.6 Arial,sans-serif;color:#253c30;max-width:600px;margin:auto;padding:24px">
    <p style="font-size:12px;letter-spacing:2px">${escapeHtml(PLATFORM_NAME.toLocaleUpperCase("ro-RO"))}</p>
    <h1 style="font-size:26px;line-height:1.25">${escapeHtml(subject)}</h1>
    <p>Bună ziua,</p><p>${escapeHtml(intro)}</p>
    ${preferredDate ? `<p><strong>Data preferată pentru vizionare</strong> · ${escapeHtml(preferredDate)}</p>` : ""}
    ${
      followup
        ? ""
        : `<div style="background:#f7f7f1;padding:18px;border-radius:8px">
      <h2 style="font-size:20px;margin:0 0 12px">${escapeHtml(title)}</h2>
      <table cellpadding="5" cellspacing="0" width="100%" style="font-size:15px">
        ${listedFacts.map(([label, value]) => `<tr><th scope="row" align="left">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join("")}
      </table>
      ${amenities.length ? `<h3 style="font-size:16px">Dotări și facilități</h3><ul>${amenities.map((value) => `<li>${escapeHtml(value)}</li>`).join("")}</ul>` : ""}
    </div>`
    }
    <h2 style="font-size:20px">${contactTitle}</h2>
    <p>${contactRows.map(escapeHtml).join("<br>")}</p>
    ${followup ? "" : `<p><a href="${escapeHtml(url)}" style="display:inline-block;background:#253c30;color:#fff;padding:12px 20px;text-decoration:none;border-radius:6px">Vezi proprietatea</a></p>`}
    <p>Vă mulțumim!</p>
    ${cancelUrl ? `<p style="font-size:13px"><a href="${escapeHtml(cancelUrl)}" style="color:#253c30">Oprește mesajul de reamintire pentru vizionare</a></p>` : ""}
    </div>`;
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
      if (
        job.sequence_step === "followup" &&
        (job.consented_at || !job.preferred_date)
      ) {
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
