# Värmanshult Gård – bokning och utlämning (PWA)

Mobilanpassad PWA för gårdsbutiken. Kunder bokar utan konto via en publik länk. Ägaren hanterar utlämning, packlista, betalning, Swish-QR och kvitton i en skyddad adminvy.

## Struktur

```
public/                 manifest.json (logo.png läggs här)
src/
  lib/supabase.ts       Supabase-klient
  lib/swish.ts          Swish-QR-payload (C{nummer};{belopp};{meddelande};0)
  types/database.ts     Typer för tabellerna
  pages/                Customer, Confirmation, Admin (+ admin/Orders, Pack, Manage)
  App.tsx               Routing: / (kund) och /admin
supabase/
  migrations/           SQL i ordning: schema → RLS → create_order
  seed.sql              Första utlämningen (exempeldata)
  functions/send-receipt  Kvitto via Resend
```

## Demoläge

Utan `.env` startar appen i demoläge med exempeldata (sparas i webbläsaren). Då kan du testa hela flödet direkt: `npm install` och `npm run dev`. Admin: `/admin`, valfri e-post och lösenord.

## Kom igång

1. **Installera**
   ```bash
   npm install
   cp .env.example .env   # fyll i värdena
   ```
2. **Lägg logotypen** som `public/logo.png` (helst även 192×192 och 512×512 för PWA-ikonerna).
3. **Skapa databasen.** Enklast: klistra in hela `supabase/varmanshult_setup.sql` i Supabase → SQL Editor → Run (tabellerna heter `varmanshult_…`, så fler butiker/appar kan dela projekt). Alternativt med CLI:
   ```bash
   supabase login
   supabase link --project-ref <SUPABASE_PROJECT_REF>
   supabase db push                # kör migreringarna
   ```
4. **Lägg in seed-data.** Lokalt: `supabase db reset`. I produktion: klistra in `supabase/seed.sql` i SQL Editor.
   Innan dess: ändra datumet (`pickup_date`) och lagersaldona i filen.
5. **Skapa admin.** Skapa en användare under Authentication → Users i Supabase. Lägg sedan till användarens UUID:
   ```sql
   insert into public.varmanshult_admins (user_id) values ('<användarens-uuid>');
   ```
6. **Starta.** `npm run dev`

## Viktigt om säkerhet

- Service role-nyckeln får aldrig ligga i frontend eller i `VITE_`-variabler.
- Ordrar skapas bara via RPC:n `create_order`. Den räknar priser och lager på servern, så klienten kan inte ändra pris eller överboka.
- Resend-nyckeln sätts som Edge Function-secret: `supabase secrets set RESEND_API_KEY=...`.

## Kvitto-funktionen

```bash
supabase secrets set RESEND_API_KEY=... RESEND_FROM_EMAIL="Värmanshult Gård <kvitto@dindomän.se>" SITE_URL=https://din-adress.se
supabase functions deploy send-receipt
```
