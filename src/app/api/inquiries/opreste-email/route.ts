import { createLeadEmailDb } from "@/lib/lead-notifications";

export const runtime = "nodejs";

const tokenPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
    <style>body{margin:0;padding:24px;background:#f7f7f1;color:#253c30;font:16px/1.6 system-ui,sans-serif}main{max-width:540px;margin:10vh auto}h1{line-height:1.25}button{font:inherit;color:white;background:#253c30;border:0;border-radius:6px;padding:10px 18px;cursor:pointer}</style></head>
    <body><main><p>Următoarea Proprietate</p><h1>${title}</h1>${body}</main></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      },
    },
  );
}

const invalidLink = () =>
  page(
    "Link nevalid",
    "<p>Deschide linkul de oprire din emailul de confirmare.</p>",
    400,
  );

export function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("cod") || "";
  if (!tokenPattern.test(code)) return invalidLink();
  // GET only shows the form. Email scanners must not cancel a follow-up.
  return page(
    "Oprește emailul suplimentar",
    `<p>Poți opri mesajul suplimentar despre această proprietate. Cererea ta rămâne înregistrată.</p>
    <form method="post" action="/api/inquiries/opreste-email"><input type="hidden" name="cod" value="${code}"><button type="submit">Oprește emailul</button></form>`,
  );
}

export async function POST(request: Request) {
  const content = await request.text();
  if (content.length > 128) return invalidLink();
  const code = new URLSearchParams(content).get("cod") || "";
  if (!tokenPattern.test(code)) return invalidLink();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (supabaseUrl && serviceKey) {
    const { error } = await createLeadEmailDb({ supabaseUrl, serviceKey }).rpc(
      "cancel_inquiry_followup",
      { token: code },
    );
    if (!error)
      return page(
        "Preferința ta a fost salvată",
        "<p>Emailul suplimentar va fi oprit dacă este încă programat.</p>",
      );
  }
  return page(
    "Preferința nu a putut fi salvată",
    "<p>Deschide din nou linkul din email și încearcă încă o dată.</p>",
    503,
  );
}
