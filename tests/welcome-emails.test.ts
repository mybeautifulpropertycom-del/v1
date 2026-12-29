import assert from "node:assert/strict";
import { test } from "node:test";
import {
  welcomeEmailPayload,
  runWelcomeEmailWorker,
  type WelcomeEmailJob,
} from "../src/lib/welcome-emails";
import type { LeadEmailPayload } from "../src/lib/lead-notifications";
import {
  emailActionButton,
  transactionalEmailLayout,
} from "../src/lib/transactional-email";

const site = "https://urmatoarea-proprietate.ro";
const env = {
  RESEND_API_KEY: "test-resend-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  NEXT_PUBLIC_SUPABASE_URL: "https://welcome-test.supabase.co",
  NEXT_PUBLIC_SITE_URL: site,
};
const job: WelcomeEmailJob = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  recipient: "private-login@example.com",
  lease_token: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  email_payload: null,
  details: { fullName: "Maria Alexandra Ionescu", emailConfirmed: true },
};

test("welcome letter keeps the requested story, personal greeting, branded frame and publishing action", () => {
  const payload = welcomeEmailPayload(job, site);
  assert.equal(payload.subject, "Bine ai venit la Următoarea Proprietate!");
  assert.deepEqual(payload.to, [job.recipient]);
  assert.equal(
    payload.from,
    "Următoarea Proprietate <contact@urmatoarea-proprietate.ro>",
  );
  assert.equal(payload.reply_to, "contact@urmatoarea-proprietate.ro");
  for (const paragraph of [
    "Bună, Maria Alexandra Ionescu,",
    "Ne bucurăm că ești aici și îți mulțumim că ai ales Următoarea Proprietate.",
    "Credem că în spatele fiecărei proprietăți se află mai mult decât un preț, o adresă și câțiva metri pătrați.",
    "Se află un loc în care cineva și-ar putea întemeia o familie, și-ar putea începe o viață independentă sau ar putea face primul pas către un nou capitol.",
    "Din această convingere a luat naștere Următoarea Proprietate.",
    "Ne-am dorit să creăm o platformă în care proprietarii și agenții imobiliari să aibă libertatea de a prezenta fiecare locuință într-un mod care să îi reflecte personalitatea. Un loc în care cei care caută o proprietate să poată descoperi nu doar detaliile acesteia, ci și cum ar putea arăta viața lor acolo.",
    "De astăzi, ai la dispoziție trei stiluri de prezentare, fiecare oferind o perspectivă diferită asupra proprietății tale, cu posibilitatea de a schimba oricând stilul ales.",
    "Contul tău este activ, iar noi suntem bucuroși să facem parte din povestea următoarei tale proprietăți.",
    "Publică primul tău anunț:",
    "Cu drag,\nEchipa Următoarea Proprietate",
  ])
    assert.ok(payload.text.includes(paragraph), paragraph);
  assert.match(payload.html, /mso-hide:all/);
  assert.match(payload.html, /background:#193f31/);
  assert.match(payload.html, /max-width:640px/);
  assert.match(payload.html, /bgcolor="#d96947"/);
  assert.ok(payload.html.includes(`href="${site}/panou/proprietati/noua"`));
  assert.ok(payload.text.includes(`${site}/panou/proprietati/noua`));
  assert.doesNotMatch(
    payload.html,
    /<script|<iframe|fonts\.google|access_token|token_hash|payment_intent/,
  );
  assert.ok(Buffer.byteLength(payload.html) < 100 * 1024);
});

test("an unconfirmed signup receives a truthful account-ready message and the original-email reminder", () => {
  const payload = welcomeEmailPayload(
    { ...job, details: { ...job.details, emailConfirmed: false } },
    site,
  );
  assert.match(payload.text, /Contul tău este pregătit/);
  assert.match(payload.text, /linkul de confirmare în primul mesaj primit/);
  assert.doesNotMatch(payload.text, /Contul tău este activ/);
  assert.doesNotMatch(payload.html, /CONTUL TĂU ESTE ACTIV/);
  assert.equal(payload.subject, "Bine ai venit la Următoarea Proprietate!");
});

test("names are escaped and welcome links remain ordinary secure platform links", () => {
  const payload = welcomeEmailPayload(
    {
      ...job,
      details: {
        fullName: '<img src=x onerror="bad">\r\nNume',
        emailConfirmed: false,
      },
    },
    site,
  );
  assert.match(payload.html, /&lt;img/);
  assert.doesNotMatch(payload.html, /<img src=x/);
  assert.match(
    welcomeEmailPayload(
      { ...job, details: { fullName: "", emailConfirmed: true } },
      site,
    ).text,
    /^Bună,/,
  );
  for (const origin of [
    "http://example.com",
    "https://user:pass@example.com",
    "https://example.com/path",
    "https://example.com/?key=secret",
    "https://example.com/#token",
  ])
    assert.throws(() => welcomeEmailPayload(job, origin));
  assert.throws(() =>
    welcomeEmailPayload(
      { ...job, recipient: "a@example.com\r\nBcc: other@example.com" },
      site,
    ),
  );
  assert.throws(() =>
    welcomeEmailPayload(job, site, "bad@example.com\r\nCc: other@example.com"),
  );
  assert.throws(() => emailActionButton("javascript:alert(1)", "Open"));
});

test("welcome and publication share the same shell and action styles", () => {
  const payload = welcomeEmailPayload(job, site);
  const frame = transactionalEmailLayout({
    siteOrigin: site,
    subject: "Test",
    preheader: "Preview",
    kicker: "CONFIRMARE DE PUBLICARE",
    heading: "Publicat",
    introHtml: "<p>Bună</p>",
    bodyRows: "",
    footer: "Test",
  });
  for (const token of [
    "background:#f4f3ed",
    "background:#193f31",
    "max-width:640px",
    "border-radius:20px",
    "font-size:24px",
    "/icon.png",
  ])
    assert.ok(frame.includes(token) && payload.html.includes(token));
  assert.ok(
    payload.html.includes(
      emailActionButton(
        `${site}/panou/proprietati/noua`,
        "Publică primul tău anunț",
      ),
    ),
  );
});

test("welcome delivery freezes its body and reuses the same provider key across retry and configuration changes", async () => {
  let frozen: LeadEmailPayload | null = null;
  const sends: { key: string | null; body: string }[] = [];
  const finishes: Record<string, unknown>[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/rpc/claim_welcome_emails"))
      return Response.json([{ ...job, email_payload: frozen }]);
    if (url.includes("/rpc/begin_welcome_email")) {
      frozen ??= JSON.parse(String(init?.body)).delivery_payload;
      return Response.json(frozen);
    }
    if (url.includes("/rpc/finish_welcome_email")) {
      finishes.push(JSON.parse(String(init?.body)));
      return Response.json(true);
    }
    if (url === "https://api.resend.com/emails") {
      sends.push({
        key: new Headers(init?.headers).get("Idempotency-Key"),
        body: String(init?.body),
      });
      return sends.length === 1
        ? Response.json({}, { status: 429 })
        : Response.json({ id: "welcome-delivered" });
    }
    throw new Error("Unexpected request");
  };
  assert.equal((await runWelcomeEmailWorker({ env, fetcher })).sent, 0);
  assert.equal(
    (
      await runWelcomeEmailWorker({
        env: {
          ...env,
          RESEND_FROM_EMAIL: "changed@example.com",
          NEXT_PUBLIC_SITE_URL: "https://changed.example",
        },
        fetcher,
      })
    ).sent,
    1,
  );
  assert.deepEqual(sends[0], sends[1]);
  assert.equal(sends[0].key, `welcome-email/${job.id}`);
  assert.equal(finishes[0].failure_code, "provider_http_429");
  assert.equal(finishes[1].delivered_id, "welcome-delivered");
});

test("unconfigured, uninstalled and lost-lease welcome workers never send", async () => {
  let providerCalls = 0;
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/rpc/claim_welcome_emails")) return Response.json([job]);
    if (url.includes("/rpc/begin_welcome_email")) return Response.json(null);
    providerCalls++;
    throw new Error("Unexpected provider request");
  };
  assert.equal(
    (await runWelcomeEmailWorker({ env: {}, fetcher })).configured,
    false,
  );
  assert.equal((await runWelcomeEmailWorker({ env, fetcher })).sent, 0);
  assert.equal(
    (
      await runWelcomeEmailWorker({
        env,
        fetcher: async () =>
          Response.json({ code: "PGRST202" }, { status: 404 }),
      })
    ).configured,
    false,
  );
  assert.equal(providerCalls, 0);
});

test("invalid job details fail without sending", async () => {
  const finishes: Record<string, unknown>[] = [];
  let providerCalls = 0;
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/rpc/claim_welcome_emails"))
      return Response.json([{ ...job, details: null }]);
    if (url.includes("/rpc/finish_welcome_email")) {
      finishes.push(JSON.parse(String(init?.body)));
      return Response.json(true);
    }
    providerCalls++;
    throw new Error("Unexpected provider request");
  };
  assert.equal((await runWelcomeEmailWorker({ env, fetcher })).sent, 0);
  assert.equal(finishes[0].failure_code, "invalid_welcome_details");
  assert.equal(finishes[0].retryable, false);
  assert.equal(providerCalls, 0);
});
