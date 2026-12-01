# Lead notifications

New contact forms and tour requests are saved through the existing rate-limited inquiry RPC. A database trigger creates a private email job in the same transaction. No request can choose the recipient: it is the property's owner's **Supabase login email**, not the editable public contact email.

The app attempts delivery after returning the successful form response. A scheduled worker retries eligible jobs every minute, including inquiries submitted directly through the public RPC. The lead remains saved if Resend is unavailable. Existing leads become unread at installation, but no historical emails are queued.

## Activate on the existing deployment

1. On the existing installation, run the read-only `supabase/diagnose-lead-notifications.sql` first. If the queue or trigger is absent, run **all** of `supabase/sql-editor-lead-notifications.sql` and expect `MBP_LEAD_NOTIFICATIONS_READY`. Existing leads are not replayed by installation.
2. In Vercel → pucioasa-premium → Environment Variables → **Production**, add `RESEND_API_KEY` as **Secret**. Create/use a Resend API key with sending permission for the verified sending domain (verify `urmatoarea-proprietate.ro` before switching the sender). The key used as the Supabase SMTP password can be reused if it has the appropriate sending permission. Never put it in chat or prefix it with `NEXT_PUBLIC_`.
3. The existing `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SITE_URL=https://urmatoarea-proprietate.ro`, and `CRON_SECRET` are also required. No Stripe or Higgsfield credentials are used by this worker. Redeploy after adding the Resend key.
4. Run `supabase/configure-lead-notifications.sql`. Expect `MBP_LEAD_EMAILS_SCHEDULED`. It reuses the site origin and worker secret already stored in Supabase Vault for the video scheduler; it creates a separate minute-based email job and does not alter the video schedule. The Vault worker secret must match the current Vercel `CRON_SECRET`.
5. From a published property, submit one contact/tour request. Verify the lead appears in the owner's inbox, a red badge appears, and the owner receives an email. Use **Mark as read**, then refresh to confirm persistence.

Sender name: **Următoarea Proprietate**. The new domain is verified and the default sender for new notifications is `contact@urmatoarea-proprietate.ro`; server-side `RESEND_FROM_EMAIL` can explicitly override it. Previously frozen payloads retain their original sender during a retry. See [domain migration](DOMAIN-MIGRATION.md). Reply-To is the buyer's email. The notification includes buyer contact details, the message/viewing request, property title and a link to the authenticated inbox. Resend SMTP configured within Supabase Auth alone does not send application lead notifications. This feature does not change authentication email templates.

On 17 November 2026 the owner reported that `RESEND_API_KEY` existed in the old `v1` Vercel project but was missing from `pucioasa-premium`, then added the saved key to the new project. Their Resend screenshot shows **Full access / All domains**, so this key covers the verified new domain regardless of its old display name. The owner subsequently confirmed receiving a lead notification.

The inbox action remains after the contact details and message, grouped with the message in a presentation table, with a stable per-inquiry `solicitare` query parameter. This reduces Gmail's tendency to collapse identical trailing content in a conversation. The link opens the existing authenticated inbox and does not grant access or mark a lead as read. Email clients ultimately control collapsing; verify with a new notification, since already-delivered emails and frozen retries retain their original markup.

## Inbox behavior

- `My inbox` shows a red count (99+ above 99) of the current owner's unread leads.
- New cards have a red accent and a `New` label. Explicit **Mark as read** removes that lead from the badge; simply opening the inbox does not silently clear other leads.
- Counts and the open inbox refresh every 30 seconds while the tab is visible and immediately when returning to it. No Supabase Realtime publication configuration is needed.
- Delete and mark-read actions refresh the badge. Read state survives browser/device changes and is protected by the authenticated owner ID in SQL.
- The standard inbox shows the most recent 100 messages. The unread badge counts all unread leads.

## Agent calendar and CRM

Existing installations with the inquiry email sequence can enable the agent workspace by running [sql-editor-agent-inquiries-crm.sql](../supabase/sql-editor-agent-inquiries-crm.sql). Expect `MBP_AGENT_INQUIRIES_CRM_READY`. Agents can open Mesaje, Calendar, or CRM. The three tabs share the same inquiry history. Viewing requests appear on their preferred dates, and saving the appointment moves the same lead to the scheduled stage. Times are in Europe/Bucharest. The agent contacts the client to confirm the time. Owner profiles use the standard inbox.

The [test-client and CRM removal installer](../supabase/sql-editor-test-client-and-crm-removal.sql) enrolls new profiles. Their first publication creates one unread example with a preferred viewing date of the following day. It bypasses both email queues. Removing a lost lead from the CRM preserves the message in the inbox.

## Delivery semantics and troubleshooting

Private outbox rows are not readable or writable by anonymous users or agents. Service-only workers claim rows with `FOR UPDATE SKIP LOCKED`, a two-minute lease, and a fresh fencing token. The exact Resend payload is persisted before sending. Retries use `lead-notification/<inquiry UUID>` as the stable idempotency key; provider acknowledgement is committed only under the matching lease.

Network failures, HTTP 408/429 and server errors retry with backoff, up to eight attempts. Other provider 4xx errors fail for manual review. Because Resend retains idempotency keys for 24 hours, uncertain sends stop retrying after 20 hours. A response accepted by the provider means queued/sent, not a guarantee of delivery to the recipient's inbox. Check Resend Logs for bounces or delivery status.

Database administrators can inspect `lead_email_jobs.status`, `attempts`, `last_error`, `provider_id`, and `sent_at`. Do not publicly expose this table: it contains buyer information. Application logs contain generic error codes only. A failed/unconfigured mail system does not discard the lead or clear its unread status. No real external email is sent by the automated tests.

For a missing badge or inbox schema error, confirm `MBP_LEAD_NOTIFICATIONS_READY` was installed. For queued jobs that never send, check Vercel key/environment/redeploy, the Resend verified sending domain, `cron.job` entry `mbp-lead-email-worker`, and the Vault/CRON_SECRET match. Avoid replaying uncertain expired jobs manually without checking Resend for an existing send.

## Emails to the person who submitted a request

On an existing installation with lead notifications working, run **all** of [sql-editor-inquiry-email-sequence.sql](../supabase/sql-editor-inquiry-email-sequence.sql) if the email queue is absent. Apply [sql-editor-automatic-inquiry-followup.sql](../supabase/sql-editor-automatic-inquiry-followup.sql) and expect `MBP_AUTOMATIC_INQUIRY_FOLLOWUP_READY`. The same result reports `worker_programat`. The installer creates or reactivates the existing minute schedule using the site origin and worker secret already in Supabase Vault. If it reports `false`, the scheduler prerequisites are missing. See [configure-lead-notifications.sql](../supabase/configure-lead-notifications.sql) after configuring the scheduler site origin and worker secret. An active minute schedule still requires the Vault worker secret to match Vercel's `CRON_SECRET`.

A new contact or viewing request queues its confirmation in the same transaction as the inquiry. The confirmation shows public listing details and public contact information. The second message is scheduled automatically 16 hours after Resend accepts the confirmation. It recaps either the contact request or the viewing request, including the preferred date where applicable, plus public contact information. A listing withdrawn before the follow-up is claimed cancels it. Previous confirmations and delivery history are retained. The installer does not replay historical inquiries.

Both steps use separate provider idempotency keys based on the inquiry ID. Their frozen payloads are cleared when there is no further retry. Inspect `inquiry_email_sequences` as an administrator for the stage, `confirmed_at`, `available_at`, `followup_sent_at` and failure details. Automated tests use mock provider responses.
