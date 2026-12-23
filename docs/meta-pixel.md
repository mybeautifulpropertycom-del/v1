# Meta Pixel și conversii

Pixelul platformei: `1098809303272347`, în portofoliul de afaceri
„Urmatoarea Proprietate”, asociat contului publicitar `1503938091921582`.
Implementarea este în aplicație; nu adăugați încă un tag Meta în GTM sau încă un
fragment în Vercel. Nu sunt necesare tokenuri, chei private sau o migrare SQL.
Proiectul de producție pentru `urmatoarea-proprietate.ro` este `pucioasa-premium`.

## Pornire automată și domenii

- Meta se încarcă automat numai pe `https://urmatoarea-proprietate.ro`.
  Bannerul, butonul „Cookie-uri” și mecanismul de alegere au fost eliminate la
  cererea proprietarului platformei. Această integrare nu obține consimțământul
  vizitatorilor; cerințele privind consimțământul trebuie evaluate separat.
- Pixelul poate folosi cookie-uri și identificatori publicitari. Eliminarea
  bannerului nu înseamnă eliminarea cookie-urilor Pixelului.
- Paginile de confirmare/resetare, administrarea,
  conturile gestionate și adresele cu parametri necunoscuți sau fragmente de
  autentificare nu sunt trimise către Meta de această implementare.
- Previzualizările nu emit PageView, ViewContent, Contact sau Lead. Excepția
  este FirstListingPublished, după confirmarea publicării de către server,
  din previzualizarea proprie `/previzualizare/<UUID>`, inclusiv `?from=intake`.
  Atunci SDK-ul poate vedea adresa acelei previzualizări. Previzualizările
  conturilor gestionate rămân excluse.
- Navigarea către o adresă protejată suspendă evenimentele și golește comenzile
  de tracking încă în așteptarea SDK-ului. Nu există beacon `noscript`.
- Configurația Google Ads din layout rămâne neschimbată, cu Consent Mode
  implicit `denied`. Integrarea Meta nu acordă consimțământ pentru Google.

Nu activăm potrivirea avansată automată sau scanarea formularelor. Datele
introduse în formulare nu sunt parametri Meta: nume, e-mail, telefon, mesaj,
parolă, tokenuri și date de plată. Parametrii expliciți sunt categorii și, pentru
ViewContent, identificatorul public al anunțului. SDK-ul Meta poate prelucra
adresa paginii, referrerul și identificatorii proprii conform comportamentului SDK-ului.

## Evenimente

| Eveniment             | Când se trimite                                                | Segment / parametru                                                           |
| --------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| PageView              | Încărcare / navigare pe o adresă permisă                       | visitor / publisher                                                           |
| ViewContent           | Vizualizarea unei proprietăți publicate; nu o previzualizare   | audience=property_seeker                                                      |
| Search                | Alegerea bugetului în quiz și deschiderea căutării             | audience=property_seeker, property_type, transaction; fără valoarea bugetului |
| Contact               | Apăsare pe telefon sau WhatsApp                                | audience=property_seeker, contact_method=phone/whatsapp                       |
| Lead                  | Cerere de mesaj / vizionare confirmată de server               | audience=property_seeker, contact_method=inquiry/viewing                      |
| CompleteRegistration  | Crearea cu succes a contului, prin fluxurile existente         | audience=publisher, registration_type=individual/agency/agency_agent          |
| FirstListingPublished | Prima publicare a contului, confirmată de endpoint-ul existent | audience=publisher; eveniment personalizat                                    |

Un formular respins nu trimite Lead. Un clic pe butonul de publicare nu este o
publicare confirmată. Nu raportăm Purchase pentru anunțurile gratuite.
Înregistrarea și prima publicare sunt deduplicate în browser; ID-ul contului
rămâne în stocarea first-party, nu în parametrii sau eventID-urile trimise către Meta.
Acest Pixel măsoară evenimente din browser; nu configurează Conversions API.

## Verificare în Meta

1. Events Manager → selectați Pixelul → Test Events.
2. Deschideți `https://urmatoarea-proprietate.ro` din acea zonă.
3. Verificați PageView, apoi deschideți un anunț și verificați ViewContent.
4. Evenimentele de formulare și publicare apar la acțiunile reale reușite.
   Nu trimiteți cereri fictive agenților și nu republicați proprietăți pentru test.
5. Dacă nu apar: verificați domeniul exact,
   eventualele extensii care blochează reclamele și Pixelul selectat.

Verificați în setările setului de date că este asociat contului publicitar dorit.
Aplicația nu creează, nu lansează și nu finanțează campanii Meta.

## Conversii și audiențe pentru configurarea contului

- Clienți care caută: ViewContent / Search; Lead este cererea confirmată,
  Contact este doar intenția de contact prin telefon sau WhatsApp.
- Publicatori: CompleteRegistration. `registration_type=agency` separă conturile
  noi de agenție; `individual` nu presupune un anumit rol profesional.
- Activarea publicatorilor: conversie personalizată pe FirstListingPublished.
- Pentru prima campanie de atragere a publicatorilor, semnalul recomandat este
  CompleteRegistration. Lead măsoară cererile pentru proprietăți și are alt scop.
  Evenimentul de optimizare se selectează în setul de reclame. Confirmarea locală
  a integrării nu înlocuiește primirea evenimentului în contul Meta real.
- Pentru remarketing se pot folosi comportamentele de mai sus și paginile de
  înscriere/publicare. Campaniile care promovează imobile trebuie configurate
  conform categoriei și restricțiilor de audiență aplicabile în Meta.

Testele locale interceptează integral SDK-ul și nu trimit evenimente către Meta.
Confirmarea primirii în contul real se face în Test Events, după publicare.
