import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { authEmailTemplates } from "../src/lib/auth-email-templates";

test("Supabase Auth templates use the shared design and remain synchronized with their copyable HTML", async () => {
  const templates = authEmailTemplates();
  assert.equal(templates.length, 3);
  for (const template of templates) {
    assert.equal(
      await readFile(
        new URL(
          `../supabase/email-templates/${template.id}.html`,
          import.meta.url,
        ),
        "utf8",
      ),
      template.html,
    );
    for (const style of [
      "background:#193f31",
      "background:#f4f3ed",
      "max-width:640px",
      "font-size:29px",
      'bgcolor="#d96947"',
      "Următoarea<br>Proprietate",
      "mso-hide:all",
    ])
      assert.ok(template.html.includes(style), `${template.id}: ${style}`);
    assert.doesNotMatch(
      template.html,
      /<script|<iframe|fonts\.google|auth-template\.invalid|Dacă butonul nu se deschide|folosește linkul complet/,
    );
    assert.ok(Buffer.byteLength(template.html) < 100 * 1024);
  }
});

test("signup, anonymous conversion, email change and recovery keep their original authentication links", () => {
  const templates = Object.fromEntries(
    authEmailTemplates().map((t) => [t.id, t.html]),
  );
  const signup =
    "{{ .SiteURL }}/confirma-email#token_hash={{ .TokenHash }}&amp;type=signup";
  assert.equal(templates["confirm-signup"].split(signup).length - 1, 1); // button only
  assert.doesNotMatch(templates["confirm-signup"], /ConfirmationURL/);
  const change = templates["confirm-email-change"];
  assert.ok(change.startsWith("{{ if .Email }}"));
  const branches = change.match(
    /^{{ if \.Email }}([\s\S]*){{ else }}([\s\S]*){{ end }}\s*$/,
  );
  assert.ok(branches);
  assert.ok(branches[1].includes("{{ .ConfirmationURL }}"));
  assert.doesNotMatch(branches[1], /token_hash/);
  assert.ok(
    branches[2].includes(
      "{{ .SiteURL }}/confirma-email#token_hash={{ .TokenHash }}&amp;type=email_change",
    ),
  );
  assert.doesNotMatch(branches[2], /ConfirmationURL/);
  assert.ok(templates["reset-password"].includes("{{ .ConfirmationURL }}"));
  assert.doesNotMatch(templates["reset-password"], /token_hash|type=signup/);
});
