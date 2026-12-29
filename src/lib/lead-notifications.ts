import { PLATFORM_CONTACT_EMAIL, PLATFORM_NAME } from "./platform-brand";
// Server routes only. Resend and Supabase service credentials never reach clients.
import { createClient } from "@supabase/supabase-js";
import { escapeHtml } from "./email-format";
import {
  emailActionButton,
  transactionalEmailLayout,
  transactionalEmailSite,
} from "./transactional-email";
export { escapeHtml } from "./email-format";

// The new domain is verified. Frozen retry payloads keep their original sender.

type Details = {
  agentName: string;
  propertyTitle: string;
  name: string;
  email: string;
  phone: string;
  message: string;
};
export type LeadEmailPayload = {
  from: string;
  to: string[];
  reply_to?: string;
  subject: string;
  html: string;
  text: string;
};
type Job = {
  inquiry_id: string;
  recipient: string;
  details: Details;
  lease_token: string;
  email_payload: LeadEmailPayload | null;
};
export const emailAddressPattern = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

export function leadEmailConfiguration(
  env: Partial<NodeJS.ProcessEnv> = process.env,
) {
  const apiKey = env.RESEND_API_KEY?.trim();
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const senderEmail = env.RESEND_FROM_EMAIL?.trim() || PLATFORM_CONTACT_EMAIL;
  if (senderEmail.length > 254 || !emailAddressPattern.test(senderEmail))
    return null;
  if (!apiKey || !serviceKey || !supabaseUrl) return null;
  try {
    const site = new URL(env.NEXT_PUBLIC_SITE_URL || "");
    if (
      site.protocol !== "https:" ||
      site.username ||
      site.password ||
      site.pathname !== "/" ||
      site.search ||
      site.hash
    )
      return null;
    return {
      apiKey,
      serviceKey,
      supabaseUrl,
      senderEmail,
      siteOrigin: site.origin,
      inboxUrl: `${site.origin}/panou/mesaje`,
    };
  } catch {
    return null;
  }
}

export function leadEmailPayload(
  job: Pick<Job, "inquiry_id" | "recipient" | "details">,
  inboxUrl: string,
  senderEmail = PLATFORM_CONTACT_EMAIL,
): LeadEmailPayload {
  const d = job.details;
  // A per-inquiry link keeps repeated Gmail notifications from sharing an
  // identical action block. This remains an authenticated inbox URL.
  const messageUrl = new URL(inboxUrl);
  const site = transactionalEmailSite(messageUrl.origin);
  messageUrl.searchParams.set("solicitare", job.inquiry_id);
  const inboxLink = messageUrl.toString();
  const visitorEmail = d.email.trim() || "Nu a fost furnizată";
  const subject = `Solicitare nouă: ${d.propertyTitle}`
    .replace(/[\r\n]/g, " ")
    .slice(0, 180);
  const text = `Bună, ${d.agentName || ""},\n\nAi o solicitare nouă pentru ${d.propertyTitle}.\n\nNume: ${d.name}\nEmail: ${visitorEmail}\nTelefon: ${d.phone || "Necompletat"}\n\n${d.message}\n\nDeschide mesajele: ${inboxLink}\n\nUrmătoarea Proprietate`;
  return {
    from: `${PLATFORM_NAME} <${senderEmail}>`,
    to: [job.recipient],
    ...(emailAddressPattern.test(d.email) ? { reply_to: d.email } : {}),
    subject,
    text,
    html: transactionalEmailLayout({
      siteOrigin: site.origin,
      subject,
      preheader: `Ai primit o solicitare nouă pentru ${d.propertyTitle}.`,
      kicker: "SOLICITARE NOUĂ",
      heading: "Un mesaj nou. O nouă posibilitate.",
      introHtml: `<p style="margin:0 0 12px;font-size:15px;line-height:1.7;overflow-wrap:anywhere">Bună, ${escapeHtml(d.agentName || "")},</p><p style="margin:0;font-size:15px;line-height:1.7;overflow-wrap:anywhere">Ai o solicitare nouă pentru <strong>${escapeHtml(d.propertyTitle)}</strong>.</p>`,
      bodyRows: `<tr><td style="padding:0 28px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1e8;border:1px solid #e4e9dc;border-radius:12px"><tr><td style="padding:18px 20px;font-size:14px;line-height:1.9;word-break:break-word;overflow-wrap:anywhere"><strong>Nume:</strong> ${escapeHtml(d.name)}<br><strong>Email:</strong> ${escapeHtml(visitorEmail)}<br><strong>Telefon:</strong> ${escapeHtml(d.phone || "Necompletat")}</td></tr></table><p style="margin:20px 0 0;font-size:14px;line-height:1.8;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere">${escapeHtml(d.message)}</p></td></tr>
<tr><td style="padding:0 28px 30px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${emailActionButton(inboxLink, "Deschide mesajele", false, { wrapLabel: true })}</tr></table></td></tr>`,
      footer:
        "Ai primit această notificare deoarece cineva te-a contactat prin site-ul proprietății.",
    }),
  };
}

export type LeadEmailConfig = NonNullable<
  ReturnType<typeof leadEmailConfiguration>
>;
export type LeadEmailWorkerOptions = {
  env?: Partial<NodeJS.ProcessEnv>;
  fetcher?: typeof fetch;
};

export function createLeadEmailDb(
  config: Pick<LeadEmailConfig, "supabaseUrl" | "serviceKey">,
  fetcher: typeof fetch = fetch,
) {
  return createClient(config.supabaseUrl, config.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) =>
        fetcher(input, { ...init, signal: AbortSignal.timeout(8000) }),
    },
  });
}

export async function sendLeadEmail(
  apiKey: string,
  idempotencyKey: string,
  payload: LeadEmailPayload,
  fetcher: typeof fetch,
) {
  let providerId: string | null = null;
  let failure: string | null = null;
  let retryable = true;
  try {
    const response = await fetcher("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      const result = await response.json();
      if (typeof result.id === "string" && result.id.length < 200)
        providerId = result.id;
      else failure = "invalid_provider_response";
    } else {
      failure = `provider_http_${response.status}`;
      retryable =
        response.status === 429 ||
        response.status >= 500 ||
        response.status === 408;
    }
  } catch {
    failure = "provider_unavailable";
  }
  return { providerId, failure, retryable };
}

export async function runLeadEmailWorker(options: LeadEmailWorkerOptions = {}) {
  const config = leadEmailConfiguration(options.env);
  if (!config) return { configured: false, processed: 0, sent: 0 };
  const fetcher = options.fetcher || fetch;
  const db = createLeadEmailDb(config, fetcher);
  const { data, error } = await db.rpc("claim_lead_emails", { batch_size: 2 });
  if (error) throw new Error("Lead notification queue unavailable.");
  const jobs = (data || []) as Job[];
  const sent = await Promise.all(
    jobs.map(async (job) => {
      let payload = job.email_payload;
      if (!payload) {
        payload = leadEmailPayload(job, config.inboxUrl, config.senderEmail);
        // Freeze the provider payload before the first send. Retries use precisely
        // the same body and idempotency key, even after profile/config edits.
        const saved = await db
          .from("lead_email_jobs")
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
        `lead-notification/${job.inquiry_id}`,
        payload,
        fetcher,
      );
      const finished = await db.rpc("finish_lead_email", {
        job_id: job.inquiry_id,
        job_lease: job.lease_token,
        delivered_id: providerId,
        failure_code: failure,
        retryable,
      });
      if (finished.error || finished.data !== true) {
        // A lost acknowledgement leaves the lease recoverable, never a new key.
        console.warn(
          JSON.stringify({ event: "lead_email_acknowledgement_failed" }),
        );
        return false;
      }
      if (!providerId)
        console.warn(
          JSON.stringify({ event: "lead_email_deferred", code: failure }),
        );
      return Boolean(providerId);
    }),
  );
  return {
    configured: true,
    processed: jobs.length,
    sent: sent.filter(Boolean).length,
  };
}
