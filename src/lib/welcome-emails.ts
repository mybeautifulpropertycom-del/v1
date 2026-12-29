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

export type WelcomeEmailJob = {
  id: string;
  recipient: string;
  lease_token: string;
  email_payload: LeadEmailPayload | null;
  details: { fullName: string; emailConfirmed: boolean };
};

export function welcomeEmailPayload(
  job: Pick<WelcomeEmailJob, "recipient" | "details">,
  siteOrigin: string,
  senderEmail = PLATFORM_CONTACT_EMAIL,
): LeadEmailPayload {
  if (
    !emailAddressPattern.test(job.recipient) ||
    !emailAddressPattern.test(senderEmail)
  )
    throw new Error("Welcome email address is invalid.");
  const site = transactionalEmailSite(siteOrigin);
  const link = new URL("/panou/proprietati/noua", site).href;
  const subject = "Bine ai venit la Următoarea Proprietate!";
  const preheader =
    "Trei modele de prezentare și un nou început pentru proprietatea ta.";
  const fullName = job.details.fullName
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 100);
  const greeting = fullName ? `Bună, ${fullName},` : "Bună,";
  const introduction =
    "Ne bucurăm că ești aici și îți mulțumim că ai ales Următoarea Proprietate.";
  const paragraphs = [
    "Credem că în spatele fiecărei proprietăți se află mai mult decât un preț, o adresă și câțiva metri pătrați.",
    "Se află un loc în care cineva și-ar putea întemeia o familie, și-ar putea începe o viață independentă sau ar putea face primul pas către un nou capitol.",
    "Din această convingere a luat naștere Următoarea Proprietate.",
    "Ne-am dorit să creăm o platformă în care proprietarii și agenții imobiliari să aibă libertatea de a prezenta fiecare locuință într-un mod care să îi reflecte personalitatea. Un loc în care cei care caută o proprietate să poată descoperi nu doar detaliile acesteia, ci și cum ar putea arăta viața lor acolo.",
    "De astăzi, ai la dispoziție trei stiluri de prezentare, fiecare oferind o perspectivă diferită asupra proprietății tale, cu posibilitatea de a schimba oricând stilul ales.",
    `${job.details.emailConfirmed ? "Contul tău este activ" : "Contul tău este pregătit"}, iar noi suntem bucuroși să facem parte din povestea următoarei tale proprietăți.`,
  ];
  const reminder = job.details.emailConfirmed
    ? ""
    : "Dacă nu ai confirmat încă adresa de email, găsești linkul de confirmare în primul mesaj primit.";
  const footer =
    "Primești acest email deoarece ai început crearea unui cont pe Următoarea Proprietate.";
  const text = [
    greeting,
    introduction,
    ...paragraphs,
    reminder,
    "Publică primul tău anunț.",
    `Publică primul tău anunț: ${link}`,
    "Cu drag,\nEchipa Următoarea Proprietate",
    footer,
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = transactionalEmailLayout({
    siteOrigin: site.origin,
    subject,
    preheader,
    kicker: job.details.emailConfirmed
      ? "CONTUL TĂU ESTE ACTIV"
      : "CONTUL TĂU ESTE PREGĂTIT",
    heading: "Bine ai venit!",
    introHtml: `<p style="margin:0 0 12px;font-size:15px;line-height:1.7;word-break:break-word;overflow-wrap:anywhere">${escapeHtml(greeting)}</p><p style="margin:0;font-size:15px;line-height:1.7">${escapeHtml(introduction)}</p>`,
    bodyRows: `<tr><td style="padding:0 28px 6px">${paragraphs.map((paragraph) => `<p style="margin:0 0 18px;font-size:15px;line-height:1.8;color:#59695e">${escapeHtml(paragraph)}</p>`).join("")}
${reminder ? `<p style="margin:3px 0 22px;padding:14px 16px;border:1px solid #e4e9dc;border-radius:10px;background:#eef1e8;color:#59695e;font-size:13px;line-height:1.7">${escapeHtml(reminder)}</p>` : ""}
<p style="margin:6px 0 16px;font-size:17px;font-weight:600;line-height:1.5;color:#253d32">Publică primul tău anunț.</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${emailActionButton(link, "Publică primul tău anunț")}</tr></table>
<p style="margin:20px 0 5px;color:#788174;font-size:12px;line-height:1.6">Poți deschide formularul și folosind linkul complet:</p><p style="margin:0 0 25px;font-size:12px;line-height:1.7;word-break:break-all;overflow-wrap:anywhere"><a href="${escapeHtml(link)}" style="color:#264c39;text-decoration:underline;word-break:break-all">${escapeHtml(link)}</a></p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.7;color:#253d32">Cu drag,<br><strong style="font-weight:600">Echipa Următoarea Proprietate</strong></p></td></tr>`,
    footer,
  });
  return {
    from: `${PLATFORM_NAME} <${senderEmail}>`,
    to: [job.recipient],
    reply_to: senderEmail,
    subject,
    html,
    text,
  };
}

export async function runWelcomeEmailWorker(
  options: LeadEmailWorkerOptions = {},
) {
  const config = leadEmailConfiguration(options.env);
  if (!config) return { configured: false, processed: 0, sent: 0 };
  const fetcher = options.fetcher || fetch;
  const db = createLeadEmailDb(config, fetcher);
  const { data, error } = await db.rpc("claim_welcome_emails", {
    batch_size: 2,
  });
  if (error?.code === "PGRST202")
    return { configured: false, processed: 0, sent: 0 };
  if (error) throw new Error("Welcome email queue unavailable.");
  const jobs = (data || []) as WelcomeEmailJob[];
  const results = await Promise.all(
    jobs.map(async (job) => {
      const finish = async (
        providerId: string | null,
        failure: string | null,
        retryable: boolean,
      ) => {
        const saved = await db.rpc("finish_welcome_email", {
          job_id: job.id,
          job_lease: job.lease_token,
          delivered_id: providerId,
          failure_code: failure,
          retryable,
        });
        if (saved.error || saved.data !== true) {
          console.warn(
            JSON.stringify({ event: "welcome_email_acknowledgement_failed" }),
          );
          return false;
        }
        return Boolean(providerId);
      };
      let payload: LeadEmailPayload;
      try {
        payload =
          job.email_payload ||
          welcomeEmailPayload(job, config.siteOrigin, config.senderEmail);
      } catch {
        return finish(null, "invalid_welcome_details", false);
      }
      const frozen = await db.rpc("begin_welcome_email", {
        job_id: job.id,
        job_lease: job.lease_token,
        delivery_payload: payload,
      });
      if (frozen.error || !frozen.data) return false;
      const { providerId, failure, retryable } = await sendLeadEmail(
        config.apiKey,
        `welcome-email/${job.id}`,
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
