-- Sortiment 2.0: egna kategorier, synlighet, produktbilder i Storage, packlista i databasen.
-- Säker att köra flera gånger.

-- ---------------------------------------------------------------
-- Kategorier (ersätter fasta kategorier + category_info)
-- ---------------------------------------------------------------
create table if not exists public.varmanshult_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  emoji text,
  info_text text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

insert into public.varmanshult_categories (name, emoji, info_text, sort_order)
select v.name, v.emoji, ci.info_text, v.sort_order
from (values ('Lamm & Chark', '🐑', 1), ('Ägg', '🥚', 2), ('Övrigt', '🌿', 3)) as v(name, emoji, sort_order)
left join public.varmanshult_category_info ci on ci.category = v.name
on conflict (name) do nothing;

-- Kategorier som redan används av produkter men saknas
insert into public.varmanshult_categories (name, sort_order)
select distinct p.category, 99 from public.varmanshult_products p
on conflict (name) do nothing;

-- Släpp den fasta listan och koppla produkter till kategoritabellen (byter namn automatiskt)
alter table public.varmanshult_products drop constraint if exists varmanshult_products_category_check;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'varmanshult_products_category_fk') then
    alter table public.varmanshult_products
      add constraint varmanshult_products_category_fk
      foreign key (category) references public.varmanshult_categories(name)
      on update cascade on delete restrict;
  end if;
end $$;

-- Dölj/visa produkt för kunder
alter table public.varmanshult_products add column if not exists is_visible boolean not null default true;

alter table public.varmanshult_categories enable row level security;
drop policy if exists "categories: publik läser" on public.varmanshult_categories;
create policy "categories: publik läser" on public.varmanshult_categories for select to anon, authenticated using (true);
drop policy if exists "categories: admin full åtkomst" on public.varmanshult_categories;
create policy "categories: admin full åtkomst" on public.varmanshult_categories for all to authenticated
  using (public.varmanshult_is_admin()) with check (public.varmanshult_is_admin());

-- Kunder ser bara synliga produkter i aktiv utlämning
drop policy if exists "products: publik läser i aktiva utlämningar" on public.varmanshult_products;
create policy "products: publik läser i aktiva utlämningar"
  on public.varmanshult_products for select to anon, authenticated
  using (
    is_visible and exists (
      select 1 from public.varmanshult_batches b
      where b.id = varmanshult_products.batch_id and b.is_active
    )
  );

-- ---------------------------------------------------------------
-- Packlista: avprickning sparas i databasen
-- ---------------------------------------------------------------
create table if not exists public.varmanshult_pack_checks (
  batch_id uuid not null references public.varmanshult_batches(id) on delete cascade,
  item_key text not null,
  created_at timestamptz not null default now(),
  primary key (batch_id, item_key)
);
alter table public.varmanshult_pack_checks enable row level security;
drop policy if exists "pack_checks: admin full åtkomst" on public.varmanshult_pack_checks;
create policy "pack_checks: admin full åtkomst" on public.varmanshult_pack_checks for all to authenticated
  using (public.varmanshult_is_admin()) with check (public.varmanshult_is_admin());

-- ---------------------------------------------------------------
-- Produktbilder i Supabase Storage (publik läsning, admin skriver)
-- ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('varmanshult-products', 'varmanshult-products', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "varmanshult bilder: läs" on storage.objects;
create policy "varmanshult bilder: läs" on storage.objects for select to public
  using (bucket_id = 'varmanshult-products');
drop policy if exists "varmanshult bilder: admin laddar upp" on storage.objects;
create policy "varmanshult bilder: admin laddar upp" on storage.objects for insert to authenticated
  with check (bucket_id = 'varmanshult-products' and public.varmanshult_is_admin());
drop policy if exists "varmanshult bilder: admin ändrar" on storage.objects;
create policy "varmanshult bilder: admin ändrar" on storage.objects for update to authenticated
  using (bucket_id = 'varmanshult-products' and public.varmanshult_is_admin());
drop policy if exists "varmanshult bilder: admin tar bort" on storage.objects;
create policy "varmanshult bilder: admin tar bort" on storage.objects for delete to authenticated
  using (bucket_id = 'varmanshult-products' and public.varmanshult_is_admin());
