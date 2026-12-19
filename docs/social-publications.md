# Automatic social publication

New first publications are queued transactionally in `social_publication_jobs`. Property edits, repeated publication requests, video upgrades and unpublish/republish cycles do not create another event. Installing the migration does not enqueue historical properties.

The queue sends the tested Make payload: the property facts and saved presentation introduction, the owner's name, agency and telephone/WhatsApp number, the canonical platform link and every photo in gallery order. Email is not selected or sent. The Make LinkedIn branch selects the first 20 photos; Facebook retains the complete gallery. No additional AI request is made.

## Production setup

1. Deploy this code on the main platform with `SOCIAL_AUTOPUBLISH_ENABLED=false` or unset. The ordinary publication routes continue working without the social configuration.
2. In the intended Supabase project, run the complete `supabase/sql-editor-social-publications.sql`. It creates the private queue and reuses the existing notification scheduler and its Vault credentials. It does not publish previous properties or contact Make.
3. The final SQL result must be `MBP_SOCIAL_PUBLICATIONS_READY` with `worker_programat=true`. If false, the existing notification scheduler/Vault configuration must be completed before activation; immediate publication hooks alone are not a durable scheduler.
4. In the main Vercel project's Production environment, set `MAKE_SOCIAL_WEBHOOK_URL` to the protected custom webhook and `MAKE_SOCIAL_WEBHOOK_API_KEY` to its key. Enter these privately in Vercel; neither belongs in a client variable, Git, screenshots or a public blueprint.
5. The existing server variables `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SITE_URL=https://urmatoarea-proprietate.ro` and `CRON_SECRET` must already be configured. The scheduler uses the same CRON_SECRET stored in the existing Supabase Vault setup. A White Label project must not enable this worker.
6. Activate the tested Make scenario. Set `SOCIAL_AUTOPUBLISH_ENABLED=true` only on the main project and redeploy. An explicit switch and a valid main-platform origin are required before any webhook call is possible.
7. Publish one genuine new property. The immediate `after` hook wakes the worker; the shared minute scheduler also picks up durable queued events. Confirm the Make execution and each network's resulting post. Changing the price afterwards must not create another queue row or post.

The Make scenario must retain its tested acknowledgement: HTTP 200 with the literal body `Accepted`. The blueprint accepts `event_type=property.published` for both networks. `post_text_json` is `JSON.stringify(post_text)` and is required by the LinkedIn POST body to preserve quotes, newlines and diacritics.

## Delivery semantics and manual review

The worker reserves a job in `preparing`, builds or reuses its frozen payload, then commits the exclusive `sending` marker before making the external request. A stale preparation can be recovered because no send was authorized. A stale send becomes `uncertain` and is never automatically replayed.

- `queued`: waiting for the worker. Temporary property/profile reads may return here before a send starts.
- `preparing`: exclusively reserved, not authorized to call Make yet.
- `sending`: the durable send marker has been committed; Make may have received it.
- `accepted`: Make acknowledged the webhook. This is **not** proof that Facebook or LinkedIn published a post.
- `rejected`: Make returned an explicit 4xx rejection. Investigate configuration or quota before a deliberate retry.
- `uncertain`: timeout, 5xx, an unexpected acknowledgement, or a lost send acknowledgement. Check Make History and the social pages before any manual retry.
- `skipped`: the property was removed/unpublished or the content could not be prepared safely.

Inspect privately in Supabase:

```sql
select id, property_id, status, attempts, last_error, created_at, accepted_at
from public.social_publication_jobs
order by created_at desc
limit 50;
```

Only service-role workers can read/update jobs or execute queue RPCs; anonymous and signed-in property owners cannot operate the queue. Frozen payloads contain public post content, never the webhook key. Property deletion cascades queue data.

If the authenticated notification worker returns `social.configured=false`, its `configuration_issues` array identifies each missing or invalid environment setting by name. It never contains setting values, credentials or URLs. A scheduler HTTP 200 confirms the worker answered; it does not mean the social worker is configured. Check the named variables in the main Vercel project's **Production** environment and redeploy. `SOCIAL_AUTOPUBLISH_ENABLED` must be exactly `true`; `NEXT_PUBLIC_SITE_URL` must be `https://urmatoarea-proprietate.ro`. Once configuration is valid, still-queued jobs are picked up by the existing scheduler without a manual Make replay.

This integration intentionally does not automatically resubmit an accepted or uncertain whole Make event. A whole-scenario replay could duplicate a Facebook post when LinkedIn failed later. Make History and the network post IDs are required for reconciliation. The Make blueprint withholds LinkedIn publication if all selected images are not AVAILABLE after its two checks; its overall execution can still show Success in that case. Per-network publication callbacks and automatic reconciliation are not included.

## Validation and cost

The first successful LinkedIn gallery test created `urn:li:ugcPost:7539971416293720064` with HTTP 201 and nine photos. Facebook's earlier test was independently confirmed by the user. Local queue tests exercise first-publication capture, rollback, private access, reservation races, frozen content and ambiguous delivery.

The verified Make flow uses approximately `9 + 3 × N` credits for both networks when the first availability check passes, where N is at most 20. Nine photos are about 36 credits; 20 are about 69. The second check adds about two credits. Confirm real usage in Make History. The Free plan's 1,000 monthly credits do not cover the expected volume of more than 20 new properties per day with galleries; activation requires sufficient Make capacity, without purchasing anything automatically.
