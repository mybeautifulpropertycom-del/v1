# Promovare în căutările platformei

95 RON, o singură plată, pentru 24 de ore de promovare. Nu este abonament și nu cumpără publicitate Google/Meta. Paginile publice White Label folosesc în continuare RPC-ul lor separat, cu ordinea obișnuită.

## Activare pe instalarea existentă

1. Rulează integral `supabase/sql-editor-featured-listings.sql` în SQL Editor. Rezultatul este `MBP_FEATURED_LISTINGS_READY`. Nu rula instalarea inițială.
2. În Stripe, la destinația existentă `https://urmatoarea-proprietate.ro/api/stripe/webhook`, păstrează evenimentele existente și adaugă:
   - `payment_intent.succeeded`
   - `payment_intent.canceled`
   - `payment_intent.payment_failed`
3. Sunt reutilizate cheile Stripe/Supabase existente și comutatoarele de plăți live. Nu este necesar un produs Stripe creat manual sau un nou secret dacă se editează destinația existentă. Serverul verifică prezența evenimentelor înainte să permită o plată nouă; rezultatul este memorat maximum 30 de secunde.

Pentru instalările care au rulat prima versiune a scriptului, `supabase/sql-editor-featured-access.sql` actualizează doar verificarea accesului. Rezultatul este `MBP_FEATURED_ACCESS_READY`. Înregistrarea trimisă poate promova înainte de confirmarea e-mailului, conform regulii existente pentru publicare; o sesiune anonimă fără înregistrare nu poate rezerva sau plăti. Relația cu proprietatea și permisiunile agenției/administratorului sunt verificate în continuare în baza de date.

`supabase/sql-editor-featured-reservation.sql` reduce rezervările neplătite la 3 minute, inclusiv cele existente mai lungi. Rezultatul este `MBP_FEATURED_RESERVATION_READY`. Promovările deja plătite nu sunt modificate.

## Inventar și afișare

- 5 locuri pentru fiecare oraș, vânzare/închiriere, tip de proprietate, monedă și interval de preț. Casa și vila folosesc aceeași categorie, ca în căutarea existentă.
- Intervalele sunt cele din căutarea platformei: vânzare 0/50.000/100.000/200.000/500.000/1.000.000; închiriere 0/300/500/800/1.000/1.500/2.000/3.000. Limita inferioară este inclusivă, cea superioară exclusivă. Nu se inventează cursuri valutare.
- Căutările păstrează toate filtrele. Maximum 5 recomandări apar primele, numai pe prima pagină. Căutările mai generale care reunesc mai multe segmente rotesc recomandările la 5 minute. Restul anunțurilor rămân accesibile, fără dubluri în paginarea aceluiași rezultat.
- Badge-ul „Verificat” reprezintă verificarea înainte de publicare declarată de administrator. Nu declară verificarea actelor sau a dreptului de proprietate. „Verificat” apare în partea de jos a fotografiei. Anunțurile promovate sunt diferențiate vizual prin chenarul auriu și umbră, fără badge „Recomandat”.

## Plată și durată

- Locul este rezervat înainte de întoarcerea formularului Stripe. Un PaymentIntent unic este legat de comandă înainte ca secretul să ajungă în browser. Reîncercările păstrează aceeași comandă și același PaymentIntent.
- Numărul cardului, expirarea și CVC-ul rămân în Stripe Elements. Serverul stabilește suma de 9.500 bani și verifică identitatea, proprietatea și permisiunile managerului de agenție.
- Activarea cere confirmarea Stripe pe server. Browserul nu poate declara plata confirmată. Cele 24 de ore încep la activarea atomică, nu la deschiderea pop-up-ului; evenimentele duplicate nu extind durata.
- Rezervările neplătite expiră după 3 minute, dar locul nu este eliberat până când Stripe confirmă anularea sau o stare terminală. Plățile încă în procesare își păstrează locul. O comandă fără intent atașat poate fi eliberată după 2 minute: niciun secret nu a fost trimis clientului. Numărul locurilor disponibile rămâne vizibil în timpul rezervării și al plății.
- Refundurile dezactivează promovarea. Disputele suspendă afișarea și păstrează locul până la sfârșitul perioadei, pentru a putea restaura timpul rămas fără a depăși limita dacă disputa este câștigată.
- Dacă proprietatea nu mai poate primi promovarea înainte de confirmarea plății, plata este rambursată idempotent. Retragerea unui anunț deja promovat oprește afișarea.
- Orașul, categoria și segmentul de preț nu se pot schimba în timpul unei promovări sau al unei plăți în curs. Modificările în același segment rămân posibile.
- Expirarea este verificată la fiecare căutare; nu depinde de un cron sau de browser. Countdown-urile folosesc ora serverului.

## Administrare și compatibilitate

Administratorul poate acorda o promovare gratuită de 24 de ore. Ocupă un loc din același inventar și produce o înregistrare în jurnalul de administrare. Nu poate introduce un al șaselea loc peste promovările existente.

Tab-ul vechi Google Search nu mai este în navigație. Vechile confirmări de plată și istoricul comenzilor sunt păstrate, inclusiv webhook-urile lor. Promovările de test nu ocupă locuri în inventarul live și nu sunt afișate ca recomandări publice.
