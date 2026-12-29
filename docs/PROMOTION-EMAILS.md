# Al doilea email de bun venit: promovarea anunțurilor

Subiect: „O proprietate frumoasă merită să fie descoperită”. Corpul păstrează scrisoarea solicitată, cu salut personalizat, semnătura echipei și un singur buton „Descoperă opțiunile de promovare”. Butonul și linkul complet duc la `/panou` — pagina „Proprietățile mele” — cu autentificarea normală. Nu există un titlu repetat deasupra butonului. Designul folosește cadrul partajat cu emailurile de bun venit și confirmare a publicării; eticheta mai lungă a butonului se poate împărți pe două rânduri pe ecrane mici.

## Programare

`promotion_email_jobs` primește un singur job per email de bun venit, în aceeași tranzacție în care `finish_welcome_email` confirmă succesul trimiterii prin Resend. Termenul este `welcome_email_jobs.sent_at + 24 hours`, nu data înregistrării, data planificată a primului mesaj sau o încercare nereușită. Dacă primul mesaj întârzie, al doilea așteaptă în continuare o zi completă după trimiterea sa. Intervalul nu este recalculat la schimbarea numelui, confirmarea adresei sau retrimiterea linkului de confirmare. Se păstrează regula de livrare inclusiv către conturi încă neconfirmate.

La instalare sunt incluse numai mesajele de bun venit trimise în ultimele 24 de ore, ale căror termene pentru al doilea email încă nu au trecut. Nu se creează o trimitere retroactivă în masă pentru emailuri vechi. Mesajele de bun venit deja în așteptare vor crea automat al doilea job atunci când sunt trimise cu succes. Reaplicarea installerului nu dublează și nu reprogramează joburile existente.

Jobul folosește adresa privată Auth a destinatarului primului mesaj, reverificată la preluare și înaintea apelului Resend. Numele se actualizează înainte de înghețarea conținutului. O adresă schimbată, un cont șters, blocat sau în curs de ștergere anulează mesajul încă netrimis. Nu se folosește emailul public editabil al profilului și nu este necesar ca persoana să aibă deja anunțuri publicate.

## Activare și verificare

După publicarea codului, rulează integral `supabase/sql-editor-promotion-emails.sql` în Supabase SQL Editor. Mesajul așteptat este `MBP_PROMOTION_EMAILS_READY`, cu `worker_programat=true`. Installerul presupune că emailul de bun venit este deja instalat. Reutilizează notificările programate în fiecare minut, endpointul autentificat `/api/notifications/worker`, configurația Resend și secretele Vault existente; nu cere alte chei și nu schimbă programarea video. Prima verificare după cele 24 de ore preia mesajele eligibile; volumele sau indisponibilitatea serviciilor pot adăuga întârziere.

Coada privată folosește RLS, funcții de livrare exclusiv pentru `service_role`, lease de două minute și token nou la fiecare preluare. Payloadul înghețat și cheia Resend `promotion-email/{job UUID}` rămân identice la reîncercare, inclusiv după pierderea confirmării providerului. Erorile temporare au backoff, cel mult opt încercări și o fereastră de maximum 20 de ore de la prima încercare, în interiorul ferestrei de deduplicare Resend. Un worker expirat nu poate confirma jobul altui worker.

Mesajul include preheader ascuns, HTML cu tabele și stiluri inline, alternativă text și expeditorul verificat deja. Testele folosesc PGlite și un provider simulat, fără emailuri reale. Erorile acestei cozi nu blochează mesajele de bun venit, confirmările de publicare sau notificările de solicitări.
