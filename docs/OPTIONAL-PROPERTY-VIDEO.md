# Video opțional din fotografii

Prezentarea cu fotografii este standard și gratuită. În editorul din panou, „Alege pachetul” apare imediat după „Alege prezentarea”, cu fotografiile selectate implicit și videoclipul opțional de 175 RON. Alegerea videoclipului păstrează publicarea gratuită a fotografiilor, apoi deschide confirmarea video existentă. Previzualizarea și formularul public de adăugare păstrează publicarea directă a fotografiilor. Pe un anunț publicat, „Generează video” deschide explicația, exemplul existent și tariful de 175 RON. Deschiderea ferestrei nu rezervă o plată și nu pornește un model video. Plata și generarea încep numai la acțiunea explicită următoare; generarea așteaptă confirmarea plății pe server.

Butonul există în bara de editare a prezentării și în secțiunea video din previzualizare. Nu apare pe cardul din Proprietățile mele sau în antetul paginii „Fiecare detaliu contează”; pachetul opțional este disponibil în secțiunea de la final pentru anunțurile eligibile. Ciornele păstrează publicarea gratuită drept primul pas. Paginile publice nu afișează butonul de cumpărare. Administratorul păstrează activarea gratuită protejată, iar managerii de agenție sunt verificați pentru proprietarul anunțului.

## Activare

Rulează integral `supabase/sql-editor-optional-video.sql` pe instalarea existentă. Rezultatul este `MBP_OPTIONAL_VIDEO_READY`. Scriptul actualizează tariful comenzilor noi și păstrează plățile istorice de 249 RON/97 USD și accesul lor. Nu rescrie comenzile deja plătite. Sunt folosite aceleași chei, evenimente webhook și produse dinamice Stripe; nu este necesar un produs, preț sau webhook nou creat manual.

Pentru instalările deja actualizate, `supabase/sql-editor-free-photo-editing.sql` repară salvarea prezentărilor gratuite când videoclipul are o plată în așteptare sau rambursată. Restaurează accesul de bază pentru anunțurile vechi deja publicate, fără să modifice proprietatea, comenzile sau termenele promovărilor. Rezultatul este `MBP_PHOTO_EDITING_READY`. Ciornele continuă să folosească publicarea gratuită autorizată; accesul la video rămâne separat și condiționat de plata/grantul valid.

Pentru o plată veche de 249 RON încă deschisă, serverul o expiră în Stripe înainte de a roti atomic comanda la 175 RON. O plată deja finalizată sau în confirmare nu poate produce o a doua încasare. Rambursarea video păstrează prezentarea gratuită cu fotografii. Exemplul video este fișierul local existent, fără redare automată. Pipeline-ul și modelul de generare existente rămân cele configurate pe server.
