# Șabloane de autentificare în română

Aceste fișiere se copiază în proiectul Supabase existent, la Authentication →
Emails → șablonul dorit → Body → Source. Publicarea lor în GitHub/Vercel nu
modifică automat configurația Supabase găzduită.

| Șablon Supabase | Subject | Body |
| --- | --- | --- |
| Reset password | Resetează parola | reset-password.html |
| Confirm sign up | Confirmă adresa de e-mail | confirm-signup.html |
| Change email address | Confirmă adresa de e-mail | confirm-email-change.html |

## Acces imediat la panou

1. Rulați integral [migrarea pentru înregistrare](../sql-editor-immediate-signup-workspace.sql)
   în SQL Editor. Rezultatul este `MBP_IMMEDIATE_SIGNUP_WORKSPACE_READY`.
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
`{{ .TokenHash }}` cu pagina `/confirma-email`. Persoana poate lucra în panou și
salva ciorne. Confirmarea prin e-mail activează publicarea și păstrează același
cont și aceleași ciorne. Ramura pentru schimbarea adresei unui cont existent și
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
