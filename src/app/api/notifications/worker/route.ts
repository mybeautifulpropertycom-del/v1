import { runInquiryEmailWorkers } from "@/lib/inquiry-emails";
import { safeEqual, workerSecret } from "@/lib/higgsfield-security";
import { runSocialPublicationWorker } from "@/lib/social-publications";
import { runPublicationEmailWorker } from "@/lib/publication-emails";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request: Request) {
  try {
    if (
      !safeEqual(
        request.headers.get("authorization") || "",
        `Bearer ${workerSecret()}`,
      )
    )
      return Response.json({ error: "Unauthorized." }, { status: 401 });
    // Independent queues share the existing authenticated minute scheduler.
    const [emails, social, publication] = await Promise.allSettled([
      runInquiryEmailWorkers(),
      runSocialPublicationWorker(),
      runPublicationEmailWorker(),
    ]);
    if (social.status === "rejected")
      console.warn(
        JSON.stringify({ event: "social_publication_worker_failed" }),
      );
    if (publication.status === "rejected")
      console.warn(
        JSON.stringify({ event: "publication_email_worker_failed" }),
      );
    if (emails.status === "rejected") throw emails.reason;
    const result = emails.value;
    return Response.json(
      {
        ...result,
        social:
          social.status === "fulfilled"
            ? social.value
            : { error: "queue_unavailable" },
        publication:
          publication.status === "fulfilled"
            ? publication.value
            : { error: "queue_unavailable" },
      },
      {
        status: result.configured && result.inquiry?.configured ? 200 : 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    console.warn(JSON.stringify({ event: "lead_notification_worker_failed" }));
    return Response.json(
      { error: "Lead notifications are not available." },
      { status: 503 },
    );
  }
}
export const GET = POST;
