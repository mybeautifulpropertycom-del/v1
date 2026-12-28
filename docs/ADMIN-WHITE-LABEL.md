# Administrarea conturilor White Label

Administratorul platformei poate deschide agenția unui cont din **Administrare → White Label → Deschide White Label**, sau poate selecta contul din selectorul spațiului de lucru și apoi **Agenția contului**.

Panoul permite consultarea echipei și proprietăților, trimiterea/retrimiterea/retragerea invitațiilor, scoaterea agenților din echipă și modificarea numelui și siglei. Linkul către spațiul unui agent deschide administrarea existentă a contului respectiv, inclusiv proprietăți, profil și Mesaje/Calendar/CRM.

Administratorul rămâne autentificat în contul propriu. Funcția Supabase `admin_white_label_workspace` verifică rolul protejat de Administrator pentru fiecare cerere; nu modifică sesiunea, rolurile sau apartenența la agenție. Acțiunile de modificare păstrează administratorul drept autor în `account_lifecycle_audit`. Accesul de gestionare este refuzat pentru agenții suspendate și conturi în curs de ștergere.

## Actualizarea proiectului existent

După publicarea aplicației, rulează integral în SQL Editor al proiectului Supabase fișierul **`supabase/sql-editor-admin-white-label-workspace.sql`**. Acesta conține numai noua funcție și permisiunile sale și poate fi rulat repetat. Nu este necesară reinstalarea bazei sau modificarea conturilor existente.

Rezultatul așteptat: **`MBP_ADMIN_WHITE_LABEL_WORKSPACE_READY`**.

Fișierul este generat prin `npm run supabase:prepare-sql` din migrarea `202612270002_admin_white_label_workspace.sql`. Publicarea pe Vercel nu aplică automat migrarea Supabase.
