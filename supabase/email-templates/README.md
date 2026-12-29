# Șabloane de autentificare în română

Aceste fișiere se copiază în proiectul Supabase existent, la Authentication →
Emails → șablonul dorit → Body → Source. Publicarea lor în GitHub/Vercel nu
modifică automat configurația Supabase găzduită.

Cele trei șabloane folosesc acum cadrul comun al emailurilor de bun venit,
promovare și confirmare a publicării: antet verde, fundal crem, card alb,
titlu de 24px pe desktop și 22px pe telefon, textul siglei de 16px / 15px și
textul butonului portocaliu de 13px. Sunt generate cu
`npm run emails:prepare-auth` din `src/lib/auth-email-templates.ts` și
`src/lib/transactional-email.ts`. Actualizează sursa, apoi regenerează HTML-ul.
Variabilele Go și ramurile de autentificare sunt păstrate.

Actualizează **toate cele trei** șabloane din tabel. **Change email address**
este folosit și la crearea unui cont nou în fluxul public `/adauga-anunt`, nu
doar la schimbarea adresei unui cont existent. Păstrează integral ramurile
`{{ if .Email }}`, `{{ else }}` și `{{ end }}` când copiezi acest șablon.

| Șablon Supabase | Subject | Body |
| --- | --- | --- |
| Reset password | Resetează parola | reset-password.html |
| Confirm sign up | Confirmă adresa de e-mail | confirm-signup.html |
| Change email address | Confirmă adresa de e-mail | confirm-email-change.html |

## Acces imediat la panou

1. Rulați integral [migrarea pentru înregistrare](../sql-editor-immediate-signup-workspace.sql)
   în SQL Editor. Rezultatul este `MBP_IMMEDIATE_SIGNUP_WORKSPACE_READY`. Rulați
   apoi [migrarea pentru publicare din prima sesiune](../sql-editor-publish-during-registration.sql)
   și verificați `MBP_PUBLISH_DURING_REGISTRATION_READY`. Pentru un proiect cu
   acces imediat deja activ, rulați doar migrarea pentru publicare.
2. În Authentication → URL Configuration, setați Site URL la
   `https://urmatoarea-proprietate.ro` și adăugați
   `https://urmatoarea-proprietate.ro/confirma-email` în Redirect URLs.
   Păstrați intrările de resetare și cele necesare linkurilor deja trimise.
3. Salvați cele două șabloane de confirmare din tabel. Lăsați **Confirm email**
   activ și setați **Email OTP expiry** la **86400 secunde**. Apoi activați
   **Allow anonymous sign-ins** în configurarea Authentication.

Supabase folosește aceeași durată pentru toate linkurile și codurile OTP de
e-mail, inclusiv pentru resetarea parolei.

Supabase deschide o sesiune pentru înregistrare, salvează adresa de confirmat și
trimite șablonul **Change email address**. Ramura pentru contul nou folosește
`{{ .TokenHash }}` cu pagina `/confirma-email`. După înscriere, persoana poate
publica din prima sesiune, iar administratorul poate publica în numele ei.
Confirmarea permite autentificarea ulterioară cu e-mailul și parola în același
cont. Ramura pentru schimbarea adresei unui cont existent și
șablonul de resetare păstrează linkul standard `{{ .ConfirmationURL }}`.

Pentru o înregistrare mai veche, linkul **Cere un link nou** apare la
autentificare când contul încă așteaptă confirmarea. Dacă expiră linkul unei
înregistrări noi, clientul poate cere altul în browserul în care a început-o.

Sender email: contact@urmatoarea-proprietate.ro. Sender name: Următoarea
Proprietate. Site URL și Redirect URLs se configurează separat conform ghidului
`docs/DOMAIN-MIGRATION.md`. Salvați fiecare șablon în Supabase. Setările se aplică
mesajelor noi; e-mailurile deja primite își păstrează textul original. Nu este
necesar un redeploy Vercel pentru schimbarea unui șablon în Supabase.

## Livrare

În Supabase → Authentication → SMTP Settings, folosiți SMTP-ul Resend al
domeniului verificat. Verificați în Resend SPF și DKIM și în DNS politica DMARC.
Dezactivați urmărirea clicurilor pentru mesajele de autentificare, ca adresa de
confirmare să nu fie rescrisă. Folderul Inbox sau Spam este decis de furnizorul
destinatarului.

Testați cu o adresă nouă pe care o controlați. Verificați intrarea directă în
panou, expeditorul și confirmarea linkului într-un browser separat. Verificați
prezența aceleiași ciorne după confirmare. Păstrați tokenul și linkul complet
în e-mail.
