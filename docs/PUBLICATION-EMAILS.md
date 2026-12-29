# Confirmări de publicare

La o tranziție viitoare de la ciornă la publicat, baza de date creează emailurile în aceeași tranzacție. Salvările unui anunț publicat, actualizarea fotografiilor, plățile sau generările video nu produc o nouă confirmare. Republicarea după retragere creează un eveniment nou. Instalarea nu trimite emailuri pentru anunțurile deja publicate.

Autorul anunțului primește „Anunțul a fost publicat cu succes”. Dacă autorul este membrul unei agenții White Label active, proprietarul agenției primește separat „Agentul {nume complet} a postat un anunț”. Dacă proprietarul agenției își publică propriul anunț, primește o singură confirmare. Autorul este contul de care aparține proprietatea, inclusiv atunci când un manager sau administrator o publică în numele lui.

Destinatarii provin din adresele private de autentificare Supabase, nu din emailul public editabil al profilului. În fluxul public de înregistrare, o adresă încă în confirmare este preluată numai din `auth.users.email_change` pentru înregistrarea anonimă deja trimisă. Datele de contact afișate în corpul emailului provin din profilul public al autorului.

## Activare

Rulează integral `supabase/sql-editor-publication-emails.sql` în Supabase SQL Editor. Rezultatul este `MBP_PUBLICATION_EMAILS_READY`, împreună cu `worker_programat=true` dacă programarea existentă a putut fi confirmată. Scriptul reutilizează jobul `mbp-lead-email-worker` și secretele existente din Vault; nu creează al doilea scheduler și nu modifică programarea video. Dacă `worker_programat=false`, verifică instalarea din `docs/lead-notifications.md` / `supabase/configure-lead-notifications.sql`.

Sunt reutilizate `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (implicit `contact@urmatoarea-proprietate.ro`), `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SITE_URL` și `CRON_SECRET` deja configurate pentru notificările existente. Nu se introduc secrete în SQL sau în browser. Publicarea încearcă livrarea după răspuns, iar schedulerul reîncearcă mesajele eligibile în fiecare minut.

## Conținut și livrabilitate

Antetul, cadrul și butoanele sunt partajate cu emailul de bun venit prin `src/lib/transactional-email.ts`, pentru o identitate vizuală consecventă. Conținutul și regulile de trimitere ale fiecărei notificări rămân independente.

Emailul are subiect, preheader ascuns, corp HTML cu tabele și stiluri inline, variantă text simplu, copertă JPEG, detalii și dotări, date de contact și două butoane alăturate: „Vezi detalii” și „Intră în cont”. Primul buton și linkul complet de sub butoane duc la aceeași pagină publică a proprietății. „Intră în cont” duce la `/panou`, cu autentificarea normală a platformei. Modelul de prezentare nu este afișat în email. Nu se includ date de card, informații de autentificare sau parametri de acces privat. Textele utilizatorilor sunt escapate, iar URL-ul public trebuie să rămână pe originea configurată a platformei.

Se folosește expeditorul verificat deja în Resend; confirmarea este tranzacțională și nu conține reclamă, scripturi, fonturi externe sau pixeli de urmărire adăugați de aplicație. În Resend/DNS trebuie să rămână valide SPF și DKIM, iar politica DMARC trebuie să fie aliniată cu expeditorul. Acceptarea de către Resend nu garantează Inbox: reputația domeniului, filtrele și preferințele destinatarului decid destinația finală. Verifică Resend Logs pentru livrare, respingeri și bounce-uri; integrarea nu schimbă automat DNS sau setările contului Resend.

## Fiabilitate și acces

`publication_email_jobs` este inaccesibilă utilizatorilor anonimi și autentificați. Funcțiile de claim, înghețare și confirmare sunt numai pentru `service_role`, cu lease de două minute și token nou la fiecare claim. Adresa, starea proprietății și apartenența activă la agenție sunt reverificate înainte de trimitere. Retragerea anunțului anulează mesajele încă netrimise. Ștergerea proprietății sau a contului elimină joburile asociate.

Fiecare job folosește un payload înghețat și cheia Resend `publication-email/{job UUID}`. Erorile de rețea, 408, 429 și 5xx pot fi reîncercate cu backoff, cel mult opt încercări și în limita a 20 de ore de la prima încercare. Confirmarea pierdută nu generează o cheie nouă. Nu relansa manual un mesaj incert după expirarea ferestrei fără verificarea logurilor providerului. Erorile de email nu anulează publicarea proprietății.

Testele folosesc PGlite și un provider simulat. Nu trimit emailuri reale.
