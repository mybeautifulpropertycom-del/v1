import { after, NextResponse } from "next/server";
import { runInquiryEmailWorkers } from "@/lib/inquiry-emails";
import { serverSupabase } from "@/lib/supabase";
import { validateInquiry } from "@/lib/validation";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request: Request) {
  try {
    const body = await request.text();
    if (body.length > 12000)
      return NextResponse.json(
        { error: "Mesajul este prea lung." },
        { status: 413 },
      );
    const result = validateInquiry(JSON.parse(body));
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: 400 });
    const supabase = serverSupabase();
    if (!supabase)
      return NextResponse.json(
        {
          error:
            "Formularele de contact nu sunt încă activate. Contactează direct agentul.",
        },
        { status: 503 },
      );
    const inquiry = {
      property_slug: result.value.slug,
      sender_name: result.value.name,
      sender_email: result.value.email,
      sender_phone: result.value.phone,
      sender_message: result.value.message,
    };
    const viewing = { ...inquiry, viewing_date: result.value.preferredDate };
    let submission = await supabase.rpc(
      "submit_property_inquiry_with_automatic_followup",
      viewing,
    );
    if (submission.error?.code === "PGRST202")
      submission = await supabase.rpc(
        "submit_property_inquiry_with_viewing_reminder",
        viewing,
      );
    // Older databases can still save the inquiry and send its confirmation.
    if (submission.error?.code === "PGRST202")
      submission = await supabase.rpc(
        "submit_property_inquiry_with_confirmation",
        { ...viewing, wants_followup: false },
      );
    const emailsAvailable = submission.error?.code !== "PGRST202";
    if (!emailsAvailable)
      submission = await supabase.rpc("submit_property_inquiry", inquiry);
    const { data, error } = submission;
    if (error)
      return NextResponse.json(
        {
          error: "Mesajul nu a putut fi livrat. Contactează direct agentul.",
        },
        { status: 503 },
      );
    if (data === "invalid")
      return NextResponse.json(
        { error: "Verifică datele cererii și încearcă din nou." },
        { status: 400 },
      );
    if (data !== "received")
      return NextResponse.json(
        {
          error:
            data === "rate_limited"
              ? "Ai trimis deja câteva mesaje. Încearcă mai târziu sau contactează direct agentul."
              : "Această proprietate nu mai acceptă mesaje.",
        },
        { status: data === "rate_limited" ? 429 : 404 },
      );
    after(async () => {
      try {
        const delivery = await runInquiryEmailWorkers();
        if (!delivery.configured)
          console.warn(
            JSON.stringify({ event: "lead_notification_not_configured" }),
          );
      } catch {
        console.warn(
          JSON.stringify({ event: "lead_notification_worker_failed" }),
        );
      }
    });
    return NextResponse.json({
      success: true,
      ...(emailsAvailable ? {} : { emailsAvailable: false }),
    });
  } catch {
    return NextResponse.json(
      { error: "Verifică mesajul și încearcă din nou." },
      { status: 400 },
    );
  }
}
