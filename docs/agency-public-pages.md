# Paginile publice ale agențiilor White Label

Fiecare agenție activă are o pagină `/cauta/<public_slug>` cu identitatea proprie,
anunțurile publicate ale managerului și ale membrilor actuali, carduri și hartă.
Filtrele „Toate”, „De vânzare” și „De închiriat” și paginarea sunt aplicate de RPC în
interiorul agenției. Ciornele, celelalte conturi și conturile/proprietățile în
curs de ștergere sunt excluse. Nu sunt expuse ID-urile conturilor sau datele echipei.

## Activare pe o bază de date existentă

După publicarea aplicației, rulați întregul fișier
`supabase/sql-editor-white-label-public-listings.sql` în Supabase SQL Editor.
Rezultatul așteptat este `MBP_AGENCY_PUBLIC_PAGES_READY`. Nu sunt necesare variabile
Vercel noi sau modificări în Make. Reîncărcați panoul pentru a actualiza accesul.
Nu aplicați scriptul de instalare inițială peste un proiect existent.

Actualizarea adaugă și alocă `white_label_agencies.public_slug`, păstrează
accesul privat al tabelelor și adaugă RPC-ul public limitat
`find_public_agency_listings`. Scriptul poate fi rulat din nou.
Adresele sunt unice și rămân stabile după redenumirea agenției. Numele identice
primesc un sufix; segmentele rezervate `de-vanzare` și `de-inchiriat` sunt evitate.
Agențiile suspendate sau în curs de ștergere nu mai au pagină publică.

În „Agenția mea”, managerul vede „Pagina agenției” după „Identitate vizuală”.
Linkul deschide o filă nouă. Membrii au „Vezi proprietățile” în accesul lor la
agenție. Linkurile devin disponibile după actualizarea Supabase; o agenție fără
anunțuri are o pagină validă cu mesajul corespunzător.

Sursa actualizării este migrarea
`202612190002_white_label_public_listings.sql`; scriptul dedicat este inclus în
`scripts/prepare-supabase-sql.mjs`.
