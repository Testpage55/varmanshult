-- Värmanshult Gård: uppgradering 3 – Sortiment (kategorier, bilder, synlighet, packlista) + ta bort order.
-- Kör hela filen i Supabase → SQL Editor. Säker att köra flera gånger.

-- Ta bort order (endast admin). Lägger tillbaka varorna i lagret och raderar ordern + orderrader.
create or replace function public.varmanshult_delete_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.varmanshult_is_admin() then
    raise exception 'Saknar behörighet';
  end if;

  update public.varmanshult_products p
     set stock_remaining = least(p.stock_total, p.stock_remaining + i.qty)
    from (
      select product_id, sum(quantity)::integer as qty
      from public.varmanshult_order_items
      where order_id = p_order_id and product_id is not null
      group by product_id
    ) i
   where p.id = i.product_id;

  delete from public.varmanshult_orders where id = p_order_id;

  if not found then
    raise exception 'Ordern finns inte';
  end if;
end;
$$;

revoke all on function public.varmanshult_delete_order(uuid) from public;
grant execute on function public.varmanshult_delete_order(uuid) to authenticated;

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

-- Uppdaterad create_order: kunder kan bara boka synliga produkter
create or replace function public.varmanshult_create_order(
  p_batch_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_notes text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch_active boolean;
  v_item jsonb;
  v_product public.varmanshult_products%rowtype;
  v_qty integer;
  v_order_id uuid;
  v_order_number integer;
  v_total numeric(10,2) := 0;
begin
  -- 1. Validera kunduppgifter
  if coalesce(trim(p_customer_name), '') = '' then
    raise exception 'Namn måste fyllas i';
  end if;

  -- Admin (kassaförsäljning på plats) behöver inte ange telefon/e-post
  if not public.varmanshult_is_admin() then
    if length(regexp_replace(coalesce(p_customer_phone, ''), '\D', '', 'g')) < 6 then
      raise exception 'Ogiltigt mobilnummer';
    end if;

    if coalesce(p_customer_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'Ogiltig e-postadress';
    end if;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Varukorgen är tom';
  end if;

  -- 2. Utlämningen måste vara öppen för bokning
  select b.is_active into v_batch_active
  from public.varmanshult_batches b
  where b.id = p_batch_id;

  if not found then
    raise exception 'Utlämningen finns inte';
  end if;

  if not coalesce(v_batch_active, false) and not public.varmanshult_is_admin() then
    raise exception 'Utlämningen är inte öppen för bokning';
  end if;

  -- 3. Skapa ordern (ordernummer från sekvensen, total sätts i slutet)
  insert into public.varmanshult_orders (batch_id, customer_name, customer_phone, customer_email, notes)
  values (
    p_batch_id,
    trim(p_customer_name),
    trim(p_customer_phone),
    trim(p_customer_email),
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning id, order_number into v_order_id, v_order_number;

  -- 4. Varje orderrad: lås produkten, kontrollera lager, räkna ner, skriv orderrad
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::integer;

    if v_qty is null or v_qty <= 0 then
      raise exception 'Ogiltigt antal';
    end if;

    select * into v_product
    from public.varmanshult_products p
    where p.id = (v_item->>'product_id')::uuid
      and p.batch_id = p_batch_id
      and (p.is_visible or public.varmanshult_is_admin())
    for update;  -- radlås: två samtidiga bokningar kan inte passera samma kontroll

    if not found then
      raise exception 'Produkten finns inte i denna utlämning';
    end if;

    if v_product.stock_remaining < v_qty then
      raise exception 'Slut i lager: %', v_product.name;
    end if;

    update public.varmanshult_products
    set stock_remaining = stock_remaining - v_qty
    where id = v_product.id;

    insert into public.varmanshult_order_items
      (order_id, product_id, product_name, quantity, unit_price, vat_rate)
    values
      (v_order_id, v_product.id, v_product.name, v_qty, v_product.price, v_product.vat_rate);

    v_total := v_total + v_product.price * v_qty;
  end loop;

  -- 5. Sätt totalbeloppet
  update public.varmanshult_orders set total_amount = v_total where id = v_order_id;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_amount', v_total
  );
end;
$$;

revoke all on function public.varmanshult_create_order(uuid, text, text, text, text, jsonb) from public;
grant execute on function public.varmanshult_create_order(uuid, text, text, text, text, jsonb) to anon, authenticated;

revoke all on function public.varmanshult_is_admin() from public;
grant execute on function public.varmanshult_is_admin() to anon, authenticated;
