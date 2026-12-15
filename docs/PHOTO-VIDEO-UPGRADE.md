# Adăugarea videoclipului după publicarea cu fotografii

Oferta apare după dotări în previzualizarea privată și în editor pentru o proprietate publicată cu pachetul foto gratuit actual. Butonul „Publică cu video” deschide editorul aceleiași proprietăți, păstrează contextul contului sau al agenției și preselectează pachetul cu video. În editor, butonul selectează pachetul fără navigare și fără a pierde modificările nesalvate. Modificările din previzualizarea editabilă se salvează înaintea navigării.

Selectarea pachetului nu inițiază plata. Continuarea explicită din editor deschide plata existentă de 249 RON. Atât agentul proprietar, cât și managerul autorizat al agenției pot continua. Serverul verifică accesul curent prin `white_label_manage_property` înainte să pregătească plata pentru proprietatea altui agent. Detaliile de contact ale persoanei autentificate sunt folosite la checkout, iar comanda rămâne asociată proprietarului proprietății.

Prezentarea cu fotografii rămâne publicată cât timp plata este în așteptare și dacă plata videoclipului este rambursată. Generarea video necesită confirmarea plății sau un drept video acordat de administrator. Reluarea folosește sesiunea Stripe existentă. O proprietate care are deja un film sau o comandă video în curs nu primește o nouă ofertă de cumpărare. Oferta este exclusă de pe paginile publice.

## Activare

Pe o instalare existentă care are deja `MBP_FREE_PHOTO_PUBLICATION_READY`, rulează integral `supabase/sql-editor-photo-video-upgrade.sql` înainte de publicarea codului. Scriptul este tranzacțional și poate fi rulat din nou. Rezultatul final este `MBP_PHOTO_VIDEO_UPGRADE_READY`.

Instalările noi includ migrarea prin `npm run supabase:prepare-sql`. Comanda generează fișiere SQL și nu modifică baza de date live.

Pachetele foto istorice plătite și pachetele acordate printr-o excepție administrativă își păstrează istoricul și tariful. Aceste comenzi nu se convertesc automat prin această ofertă. Necesită verificare separată înainte de schimbarea unui drept deja achitat sau acordat.

## Verificare

Testele SQL verifică publicarea foto, izolarea proprietarului, drepturile de execuție, accesul foto în timpul plății, absența unui job video înaintea plății, crearea unui singur job după confirmare și păstrarea publicării foto după rambursarea plății video.

Testele Stripe folosesc răspunsuri simulate și verifică suma, reluarea sesiunii și autorizarea managerului. Testele de browser verifică ruta, pachetul preselectat, păstrarea proprietății, afișarea pe telefon și confirmarea corectă a upgrade-ului pentru agenție. Aceste verificări nu efectuează plăți și nu generează videoclipuri reale.
