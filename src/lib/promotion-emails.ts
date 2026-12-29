import {
  createLeadEmailDb,
  emailAddressPattern,
  escapeHtml,
  leadEmailConfiguration,
  sendLeadEmail,
  type LeadEmailPayload,
  type LeadEmailWorkerOptions,
} from "./lead-notifications";
import { PLATFORM_CONTACT_EMAIL, PLATFORM_NAME } from "./platform-brand";
import {
  emailActionButton,
  transactionalEmailLayout,
  transactionalEmailSite,
} from "./transactional-email";

export type PromotionEmailJob = {
  id: string;
  recipient: string;
  lease_token: string;
  email_payload: LeadEmailPayload | null;
  details: { fullName: string };
};

export function promotionEmailPayload(
  job: Pick<PromotionEmailJob, "recipient" | "details">,
  siteOrigin: string,
  senderEmail = PLATFORM_CONTACT_EMAIL,
): LeadEmailPayload {
  if (
    !emailAddressPattern.test(job.recipient) ||
    !emailAddressPattern.test(senderEmail)
  )
    throw new Error("Promotion email address is invalid.");
  const site = transactionalEmailSite(siteOrigin);
  const link = new URL("/panou", site).href;
  const subject = "O proprietate frumoasă merită să fie descoperită";
  const preheader =
    "Oferă anunțurilor tale mai multă vizibilitate pe Următoarea Proprietate.";
  const name = job.details.fullName
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 100);
  const greeting = name ? `Bună, ${name},` : "Bună,";
  const paragraphs = [
    "Chiar și o proprietate care are multe de oferit poate trece neobservată atunci când este prezentată alături de sute de alte anunțuri.",
    "Undeva, cineva caută poate exact locuința pe care tu o vinzi sau o închiriezi. Tot ce lipsește este oportunitatea de a o descoperi.",
    "De aceea, pe Următoarea Proprietate ai posibilitatea de a-ți promova anunțurile și de a le oferi mai multă vizibilitate.",
    "Pentru că fiecare proprietate merită șansa de a fi descoperită de persoana potrivită.",
  ];
  const button = "Descoperă opțiunile de promovare";
  const footer =
    "Primești acest email ca parte a mesajelor de bun venit pe Următoarea Proprietate.";
  const html = transactionalEmailLayout({
    siteOrigin: site.origin,
    subject,
    preheader,
    kicker: "MAI MULTĂ VIZIBILITATE",
    heading: subject,
    introHtml: `<p style="margin:0;font-size:15px;line-height:1.7;word-break:break-word;overflow-wrap:anywhere">${escapeHtml(greeting)}</p>`,
    bodyRows: `<tr><td style="padding:0 28px 6px">${paragraphs.map((paragraph, index) => `<p style="margin:0 0 ${index === 3 ? 24 : 18}px;font-size:15px;line-height:1.8;color:${index === 3 ? "#253d32;font-weight:600" : "#59695e"}">${escapeHtml(paragraph)}</p>`).join("")}
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${emailActionButton(link, button, false, { wrapLabel: true })}</tr></table>
<p style="margin:20px 0 5px;color:#788174;font-size:12px;line-height:1.6">Poți deschide anunțurile tale și folosind linkul complet:</p><p style="margin:0 0 25px;font-size:12px;line-height:1.7;word-break:break-all;overflow-wrap:anywhere"><a href="${escapeHtml(link)}" style="color:#264c39;text-decoration:underline;word-break:break-all">${escapeHtml(link)}</a></p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.7;color:#253d32">Cu drag,<br><strong style="font-weight:600">Echipa Următoarea Proprietate</strong></p></td></tr>`,
    footer,
  });
  return {
    from: `${PLATFORM_NAME} <${senderEmail}>`,
    to: [job.recipient],
    reply_to: senderEmail,
    subject,
    html,
    text: [
      greeting,
      ...paragraphs,
      `${button}: ${link}`,
      "Cu drag,\nEchipa Următoarea Proprietate",
      footer,
    ].join("\n\n"),
  };
}

export async function runPromotionEmailWorker(
  options: LeadEmailWorkerOptions = {},
) {
  const config = leadEmailConfiguration(options.env);
  if (!config) return { configured: false, processed: 0, sent: 0 };
  const fetcher = options.fetcher || fetch;
  const db = createLeadEmailDb(config, fetcher);
  const { data, error } = await db.rpc("claim_promotion_emails", {
    batch_size: 2,
  });
  if (error?.code === "PGRST202")
    return { configured: false, processed: 0, sent: 0 };
  if (error) throw new Error("Promotion email queue unavailable.");
  const jobs = (data || []) as PromotionEmailJob[];
  const results = await Promise.all(
    jobs.map(async (job) => {
      const finish = async (
        providerId: string | null,
        failure: string | null,
        retryable: boolean,
      ) => {
        const saved = await db.rpc("finish_promotion_email", {
          job_id: job.id,
          job_lease: job.lease_token,
          delivered_id: providerId,
          failure_code: failure,
          retryable,
        });
        if (saved.error || saved.data !== true) {
          console.warn(
            JSON.stringify({ event: "promotion_email_acknowledgement_failed" }),
          );
          return false;
        }
        return Boolean(providerId);
      };
      let payload: LeadEmailPayload;
      try {
        payload =
          job.email_payload ||
          promotionEmailPayload(job, config.siteOrigin, config.senderEmail);
      } catch {
        return finish(null, "invalid_promotion_details", false);
      }
      const frozen = await db.rpc("begin_promotion_email", {
        job_id: job.id,
        job_lease: job.lease_token,
        delivery_payload: payload,
      });
      if (frozen.error || !frozen.data) return false;
      const { providerId, failure, retryable } = await sendLeadEmail(
        config.apiKey,
        `promotion-email/${job.id}`,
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
