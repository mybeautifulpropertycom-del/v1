import { writeFile } from "node:fs/promises";
import { authEmailTemplates } from "../src/lib/auth-email-templates";

for (const template of authEmailTemplates())
  await writeFile(
    new URL(`../supabase/email-templates/${template.id}.html`, import.meta.url),
    template.html,
  );
console.log(
  "Prepared three branded Supabase Auth email templates. No hosted settings changed.",
);
