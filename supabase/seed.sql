-- Seed: första utlämningen för Värmanshult Gård
-- Körs med `supabase db reset` lokalt, eller klistras in i SQL Editor i Supabase-dashboarden.
-- Idempotent: kan köras flera gånger utan dubbletter.
--
-- OBS: Datum och lagersaldon nedan är PLACEHOLDERS. Ändra innan produktion.

-- ---------------------------------------------------------------
-- Utlämning
-- ---------------------------------------------------------------
insert into public.varmanshult_batches (id, title, location, pickup_date, pickup_time, pickup_end_time, is_active)
values (
  '10000000-0000-0000-0000-000000000001',
  'Utlämning Vislanda',
  'Kupans parkering, Vislanda',
  '2026-12-12',   -- TODO: sätt rätt datum
  '16:00',
  '17:00',
  true
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------
-- Kategoriinfo
-- ---------------------------------------------------------------
insert into public.varmanshult_category_info (category, info_text, sort_order) values
  ('Lamm & Chark', 'Grillkorv, lammfärs och hamburgare säljs frysta. Kallrökt korv och ölpinne säljs kylda.', 1),
  ('Ägg', 'Våra ägg säljs osorterade, från 53 g och uppåt.', 2)
on conflict (category) do update
  set info_text = excluded.info_text,
      sort_order = excluded.sort_order;

insert into public.varmanshult_categories (name, emoji, info_text, sort_order) values
  ('Lamm & Chark', '🐑', 'Grillkorv, lammfärs och hamburgare säljs frysta. Kallrökt korv och ölpinne säljs kylda.', 1),
  ('Ägg', '🥚', 'Våra ägg säljs osorterade, från 53 g och uppåt.', 2)
on conflict (name) do update
  set info_text = excluded.info_text;

-- ---------------------------------------------------------------
-- Produkter (stock_total = stock_remaining vid start)
-- ---------------------------------------------------------------
insert into public.varmanshult_products
  (id, batch_id, name, category, storage_type, price, vat_rate, stock_total, stock_remaining, sort_order)
values
  -- Lamm & Chark
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   'Kallrökt lammkorv ca 250g', 'Lamm & Chark', 'Kyld', 69.00, 12, 20, 20, 1),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'Lammgrillkorv ca 280g (3 st)/frp', 'Lamm & Chark', 'Fryst', 79.00, 12, 20, 20, 2),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'Ölpinne ca 160g (5 st)/frp', 'Lamm & Chark', 'Kyld', 59.00, 12, 20, 20, 3),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001',
   'Lammfärs ca 500g/frp', 'Lamm & Chark', 'Fryst', 95.00, 12, 20, 20, 4),
  ('20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001',
   'Hamburgare av tackakött ca 650g (5 st)/frp', 'Lamm & Chark', 'Fryst', 125.00, 12, 20, 20, 5),
  -- Ägg
  ('20000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001',
   '15-pack', 'Ägg', 'Rumstemperatur', 65.00, 12, 30, 30, 1),
  ('20000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000001',
   '1 flak (30 st)', 'Ägg', 'Rumstemperatur', 125.00, 12, 10, 10, 2),
  ('20000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000001',
   '2 flak (60 st)', 'Ägg', 'Rumstemperatur', 240.00, 12, 5, 5, 3)
on conflict (id) do nothing;
