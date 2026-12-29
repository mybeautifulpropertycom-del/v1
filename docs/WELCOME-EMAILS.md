# Emailul de bun venit

Subiectul este „Bine ai venit la Următoarea Proprietate!”. Scrisoarea folosește același antet, paletă, tipografie, buton și cadru ca emailurile de confirmare a publicării, prin `src/lib/transactional-email.ts`. Are preheader ascuns, HTML cu tabele și stiluri inline și alternativă text. Butonul „Publică primul tău anunț” și linkul complet duc la `/panou/proprietati/noua`, cu autentificarea normală, fără tokenuri de acces în email.

## Momentul trimiterii

Emailul devine eligibil la **5 ore după trimiterea primului email cu linkul de confirmare a contului**, inclusiv dacă adresa nu este confirmată. Reperul este timestampul privat Supabase Auth `confirmation_sent_at` pentru înregistrarea obișnuită sau `email_change_sent_at` pentru înregistrarea publică începută cu o sesiune anonimă. O sesiune anonimă fără adresă și fără email inițial nu creează un job. Nu este necesar ca browserul să rămână deschis.

Retrimiterea linkului către aceeași adresă nu schimbă termenul și nu creează un al doilea mesaj. Confirmarea adresei nu repornește termenul. Pentru o adresă corectată înainte de prima încercare, termenul de cinci ore pornește de la emailul inițial către noua adresă. Schimbările obișnuite de email ale conturilor deja confirmate nu creează un mesaj de bun venit. Instalarea nu înscrie conturile istorice; nici retrimiterea ulterioară a unui link istoric nu le înscrie.

La preluarea jobului se actualizează numele și starea confirmării. Pentru un cont neconfirmat scrisoarea spune „Contul tău este pregătit”, cu un scurt îndemn de a folosi linkul din primul email. Pentru un cont confirmat spune „Contul tău este activ”. Restul scrisorii este identic. Destinatarul provine exclusiv din Auth privat, nu din emailul public al profilului.

Schedulerul existent verifică mesajele în fiecare minut. În condiții normale trimiterea începe la prima verificare după cele cinci ore; nu se promite livrare la secundă. Volumele mari, indisponibilitatea serviciilor sau reîncercările pot adăuga întârziere.

## Activare

Publică mai întâi codul, apoi rulează integral `supabase/sql-editor-welcome-emails.sql` în Supabase SQL Editor. Rezultatul așteptat este `MBP_WELCOME_EMAILS_READY`, cu `worker_programat=true`. Installerul este repetabil și reutilizează jobul existent `mbp-lead-email-worker`, endpointul autentificat `/api/notifications/worker` și secretele existente Vault `mbp_higgsfield_site` / `mbp_higgsfield_worker`. Nu creează un scheduler suplimentar și nu schimbă programarea video. Dacă programarea nu poate fi confirmată, apare `worker_programat=false`; vezi `docs/lead-notifications.md` și configurația deja folosită de confirmările de publicare.

Nu sunt necesare alte variabile sau chei: se reutilizează configurația Resend, Supabase și `CRON_SECRET` deja instalată. Codul este compatibil cu perioada dintre publicare și instalarea SQL: coada inexistentă este ignorată, celelalte notificări continuă să funcționeze. Nu se rulează doar o porțiune din installer și nu se introduc secrete în SQL sau în browser.

## Fiabilitate și verificare

Coada privată `welcome_email_jobs` are un singur job per cont, RLS și funcții de livrare numai pentru `service_role`. Ștergerea contului șterge jobul; conturile în curs de ștergere, blocate sau fără aceeași adresă privată sunt excluse. Eligibilitatea se verifică din nou imediat înainte de livrare. Lease-ul este de două minute, cu token nou la fiecare preluare; un worker expirat nu poate confirma jobul altui worker.

Payloadul este înghețat înainte de apelarea Resend și se reutilizează împreună cu cheia `welcome-email/{job UUID}`. Erorile de rețea, 408, 429 și 5xx pot fi reîncercate cu backoff, cel mult opt încercări și în limita a 20 de ore de la prima încercare. Confirmarea pierdută a unui apel nu produce o cheie nouă. Nu relansa manual un mesaj incert după această fereastră fără verificarea logurilor providerului.

Testele folosesc o bază PGlite și un provider simulat: nu trimit emailuri reale. Acoperă intervalul de cinci ore, ambele fluxuri de înregistrare, destinatarii neconfirmați, retrimiterile, confirmarea ulterioară, lipsa înscrierii istorice, adresele corectate, ștergerea și blocarea conturilor, accesul privat, expirarea lease-urilor și payloadul stabil la reîncercare. Expeditorul verificat și autentificarea DNS existente rămân valabile; destinația Inbox este decisă de furnizorul destinatarului.
