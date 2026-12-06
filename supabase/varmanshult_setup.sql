-- Värmanshult Gård: komplett setup för en tom databas
-- Klistra in hela filen i Supabase → SQL Editor → Run. Alla objekt har prefixet varmanshult_.

-- ===== 20261206100000_schema.sql =====
-- Värmanshult Gård: grundschema
-- Tabeller: admins, batches, products, category_info, orders, order_items

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------
-- Admins: Supabase Auth-användare som får full åtkomst
-- ---------------------------------------------------------------
create table public.varmanshult_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create or replace function public.varmanshult_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.varmanshult_admins a where a.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------
-- Utlämningstillfällen
-- ---------------------------------------------------------------
create table public.varmanshult_batches (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  location text not null,
  pickup_date date not null,
  pickup_time time not null,
  pickup_end_time time,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Produkter (lager per utlämning)
-- ---------------------------------------------------------------
create table public.varmanshult_products (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.varmanshult_batches(id) on delete cascade,
  name text not null,
  description text,
  image_url text,
  category text not null check (category in ('Lamm & Chark', 'Ägg', 'Övrigt')),
  storage_type text not null check (storage_type in ('Fryst', 'Kyld', 'Rumstemperatur')),
  price numeric(10,2) not null check (price >= 0),
  vat_rate smallint not null check (vat_rate in (12, 25)),
  stock_total integer not null check (stock_total >= 0),
  stock_remaining integer not null,
  is_weight_based boolean not null default false,
  is_visible boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint products_stock_range check (stock_remaining >= 0 and stock_remaining <= stock_total)
);

create index varmanshult_products_batch_idx on public.varmanshult_products (batch_id, sort_order);

-- ---------------------------------------------------------------
-- Infotexter per kategori (visas i kundvyn)
-- ---------------------------------------------------------------
create table public.varmanshult_category_info (
  category text primary key check (category in ('Lamm & Chark', 'Ägg', 'Övrigt')),
  info_text text not null,
  sort_order integer not null default 0
);

-- ---------------------------------------------------------------
-- Ordrar. Ordernummer börjar på 101.
-- ---------------------------------------------------------------
create sequence public.varmanshult_order_number_seq start with 101;

create table public.varmanshult_orders (
  id uuid primary key default gen_random_uuid(),
  order_number integer not null unique default nextval('public.varmanshult_order_number_seq'),
  batch_id uuid not null references public.varmanshult_batches(id),
  customer_name text not null,
  customer_phone text not null,
  customer_email text not null,
  notes text,
  total_amount numeric(10,2) not null default 0 check (total_amount >= 0),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  payment_method text not null default 'swish' check (payment_method in ('swish', 'cash', 'invoice')),
  pickup_status text not null default 'booked' check (pickup_status in ('booked', 'picked_up')),
  receipt_sent_at timestamptz,
  created_at timestamptz not null default now()
);

alter sequence public.varmanshult_order_number_seq owned by public.varmanshult_orders.order_number;

create index varmanshult_orders_batch_idx on public.varmanshult_orders (batch_id);

create table public.varmanshult_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.varmanshult_orders(id) on delete cascade,
  product_id uuid references public.varmanshult_products(id) on delete set null,
  product_name text not null,           -- kopia så att kvittot står sig om produkten ändras
  quantity integer not null check (quantity > 0),
  unit_price numeric(10,2) not null check (unit_price >= 0),
  vat_rate smallint not null check (vat_rate in (12, 25)),
  actual_weight numeric(10,3) check (actual_weight is null or actual_weight > 0)
);

create index varmanshult_order_items_order_idx on public.varmanshult_order_items (order_id);

-- ---------------------------------------------------------------
-- Realtid för lagersaldo i kundvyn (kräver Supabase-publikationen)
-- ---------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.varmanshult_products;
exception
  when duplicate_object then null;
end $$;

-- ===== 20261206100100_rls.sql =====
-- Row Level Security
-- Publik (anon): läser aktiva utlämningar, deras produkter och kategoriinfo.
-- Inloggad admin: full åtkomst.
-- Ordrar skapas ENDAST via RPC:n create_order (security definer), så ingen direkt INSERT för anon.

alter table public.varmanshult_admins        enable row level security;
alter table public.varmanshult_batches       enable row level security;
alter table public.varmanshult_products      enable row level security;
alter table public.varmanshult_category_info enable row level security;
alter table public.varmanshult_orders        enable row level security;
alter table public.varmanshult_order_items   enable row level security;

-- admins
create policy "admins: admin läser"
  on public.varmanshult_admins for select to authenticated
  using (public.varmanshult_is_admin());

-- batches
create policy "batches: publik läser aktiva"
  on public.varmanshult_batches for select to anon, authenticated
  using (is_active);

create policy "batches: admin full åtkomst"
  on public.varmanshult_batches for all to authenticated
  using (public.varmanshult_is_admin())
  with check (public.varmanshult_is_admin());

-- products
create policy "products: publik läser i aktiva utlämningar"
  on public.varmanshult_products for select to anon, authenticated
  using (
    exists (
      select 1 from public.varmanshult_batches b
      where b.id = varmanshult_products.batch_id and b.is_active
    )
  );

create policy "products: admin full åtkomst"
  on public.varmanshult_products for all to authenticated
  using (public.varmanshult_is_admin())
  with check (public.varmanshult_is_admin());

-- category_info
create policy "category_info: publik läser"
  on public.varmanshult_category_info for select to anon, authenticated
  using (true);

create policy "category_info: admin full åtkomst"
  on public.varmanshult_category_info for all to authenticated
  using (public.varmanshult_is_admin())
  with check (public.varmanshult_is_admin());

-- orders
create policy "orders: admin full åtkomst"
  on public.varmanshult_orders for all to authenticated
  using (public.varmanshult_is_admin())
  with check (public.varmanshult_is_admin());

-- order_items
create policy "order_items: admin full åtkomst"
  on public.varmanshult_order_items for all to authenticated
  using (public.varmanshult_is_admin())
  with check (public.varmanshult_is_admin());

-- ===== 20261206100200_create_order.sql =====
-- RPC: create_order
-- Atomärt: validerar, låser produktrader, kontrollerar lager, räknar ner stock_remaining,
-- skapar order + orderrader i samma transaktion. Vid fel rullas allt tillbaka.
-- Priser och moms hämtas från databasen, aldrig från klienten.
--
-- p_items: [{ "product_id": "<uuid>", "quantity": 2 }, ...]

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

-- ===== 20261206100300_single_active_batch.sql =====
-- Endast ett utlämningstillfälle kan vara aktivt åt gången
create unique index if not exists varmanshult_batches_single_active on public.varmanshult_batches (is_active) where is_active;

-- ===== 20261206100400_delete_order.sql =====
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

-- ===== 20261206100500_sortiment.sql =====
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

-- ===== 20261206100600_ekonomi.sql =====
-- Ekonomi: betalningsdatum på ordrar + inställningar (bokföringsmetod, konton). Säker att köra flera gånger.

alter table public.varmanshult_orders add column if not exists paid_at timestamptz;

-- Befintliga betalda ordrar utan datum: använd utlämningsdagen kl 16 (eller bokningsdatum om det är senare)
update public.varmanshult_orders o
   set paid_at = greatest(o.created_at, (b.pickup_date + time '16:00') at time zone 'Europe/Stockholm')
  from public.varmanshult_batches b
 where b.id = o.batch_id and o.payment_status = 'paid' and o.paid_at is null;

create or replace function public.varmanshult_set_paid_at()
returns trigger
language plpgsql
as $$
begin
  if new.payment_status = 'paid' then
    if tg_op = 'INSERT' or old.payment_status is distinct from 'paid' then
      new.paid_at := coalesce(new.paid_at, now());
    end if;
  else
    new.paid_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists varmanshult_orders_paid_at on public.varmanshult_orders;
create trigger varmanshult_orders_paid_at
  before insert or update of payment_status on public.varmanshult_orders
  for each row execute function public.varmanshult_set_paid_at();

-- Inställningar (nyckel/värde)
create table if not exists public.varmanshult_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.varmanshult_settings enable row level security;
drop policy if exists "settings: admin full åtkomst" on public.varmanshult_settings;
create policy "settings: admin full åtkomst" on public.varmanshult_settings for all to authenticated
  using (public.varmanshult_is_admin()) with check (public.varmanshult_is_admin());

-- ===== 20261206100700_flera_utlamningar.sql =====
-- Flera utlämningar kan vara öppna för bokning samtidigt (kunden väljer plats/tid).
drop index if exists public.varmanshult_batches_single_active;

-- ===== 20261206100800_kunder_gardsbutik.sql =====
-- Gårdsbutik, kunder, väntelista, prenumeranter, påminnelser, kvittolänk och "beställ igen".
-- Säker att köra flera gånger.

-- ---------------------------------------------------------------
-- Utlämning eller gårdsbutik
-- ---------------------------------------------------------------
alter table public.varmanshult_batches add column if not exists kind text not null default 'pickup';
do $$ begin
  alter table public.varmanshult_batches add constraint varmanshult_batches_kind_check check (kind in ('pickup', 'shop'));
exception when duplicate_object then null; end $$;
alter table public.varmanshult_batches add column if not exists announced_at timestamptz;

-- Kunder ser bara utlämningar (inte gårdsbutikens kassa-lager)
drop policy if exists "batches: publik läser aktiva" on public.varmanshult_batches;
create policy "batches: publik läser aktiva" on public.varmanshult_batches for select to anon, authenticated
  using (is_active and kind = 'pickup');

-- ---------------------------------------------------------------
-- Ordrar: hemlig länk-nyckel (kvitto, beställ igen) och påminnelse
-- ---------------------------------------------------------------
alter table public.varmanshult_orders add column if not exists public_token uuid not null default gen_random_uuid();
create unique index if not exists varmanshult_orders_token_idx on public.varmanshult_orders (public_token);
alter table public.varmanshult_orders add column if not exists reminder_sent_at timestamptz;

-- ---------------------------------------------------------------
-- Prenumeranter: vill ha besked när en ny utlämning öppnar
-- ---------------------------------------------------------------
create table if not exists public.varmanshult_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text,
  token uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now(),
  unsubscribed_at timestamptz
);
alter table public.varmanshult_subscribers enable row level security;
drop policy if exists "subscribers: admin full åtkomst" on public.varmanshult_subscribers;
create policy "subscribers: admin full åtkomst" on public.varmanshult_subscribers for all to authenticated
  using (public.varmanshult_is_admin()) with check (public.varmanshult_is_admin());

-- ---------------------------------------------------------------
-- Väntelista för slutsålda produkter
-- ---------------------------------------------------------------
create table if not exists public.varmanshult_waitlist (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.varmanshult_products(id) on delete cascade,
  batch_id uuid references public.varmanshult_batches(id) on delete cascade,
  product_name text not null,
  email text not null check (email = lower(email)),
  name text,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  unique (product_id, email)
);
alter table public.varmanshult_waitlist enable row level security;
drop policy if exists "waitlist: admin full åtkomst" on public.varmanshult_waitlist;
create policy "waitlist: admin full åtkomst" on public.varmanshult_waitlist for all to authenticated
  using (public.varmanshult_is_admin()) with check (public.varmanshult_is_admin());

-- ---------------------------------------------------------------
-- Publika funktioner (anropas utan inloggning, validerar själva)
-- ---------------------------------------------------------------
create or replace function public.varmanshult_subscribe(p_email text, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Ogiltig e-postadress'; end if;
  insert into public.varmanshult_subscribers (email, name) values (lower(trim(p_email)), nullif(trim(coalesce(p_name, '')), ''))
  on conflict (email) do update set unsubscribed_at = null, name = coalesce(excluded.name, public.varmanshult_subscribers.name);
end; $$;

create or replace function public.varmanshult_unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.varmanshult_subscribers set unsubscribed_at = coalesce(unsubscribed_at, now()) where token = p_token;
  return found;
end; $$;

create or replace function public.varmanshult_join_waitlist(p_product_id uuid, p_email text, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_p public.varmanshult_products%rowtype;
begin
  if coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Ogiltig e-postadress'; end if;
  select p.* into v_p from public.varmanshult_products p
    join public.varmanshult_batches b on b.id = p.batch_id
   where p.id = p_product_id and b.is_active and b.kind = 'pickup' and p.is_visible;
  if not found then raise exception 'Produkten finns inte'; end if;
  insert into public.varmanshult_waitlist (product_id, batch_id, product_name, email, name)
  values (v_p.id, v_p.batch_id, v_p.name, lower(trim(p_email)), nullif(trim(coalesce(p_name, '')), ''))
  on conflict (product_id, email) do update set notified_at = null;
end; $$;

create or replace function public.varmanshult_reorder_items(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', i.product_name, 'quantity', i.quantity)), '[]'::jsonb)
  from public.varmanshult_orders o join public.varmanshult_order_items i on i.order_id = o.id
  where o.public_token = p_token;
$$;

create or replace function public.varmanshult_receipt(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'order_number', o.order_number, 'customer_name', o.customer_name, 'created_at', o.created_at, 'paid_at', o.paid_at,
    'payment_status', o.payment_status, 'payment_method', o.payment_method, 'total_amount', o.total_amount,
    'location', b.location, 'pickup_date', b.pickup_date, 'kind', b.kind,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.product_name, 'quantity', i.quantity, 'unit_price', i.unit_price,
              'vat_rate', i.vat_rate, 'actual_weight', i.actual_weight)), '[]'::jsonb) from public.varmanshult_order_items i where i.order_id = o.id))
  from public.varmanshult_orders o join public.varmanshult_batches b on b.id = o.batch_id
  where o.public_token = p_token;
$$;

-- ---------------------------------------------------------------
-- create_order: kan nu även registrera prenumeration och returnerar länk-nyckel
-- ---------------------------------------------------------------
drop function if exists public.varmanshult_create_order(uuid, text, text, text, text, jsonb);
create or replace function public.varmanshult_create_order(
  p_batch_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_notes text,
  p_items jsonb,
  p_subscribe boolean default false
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
  v_token uuid;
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
  returning id, order_number, public_token into v_order_id, v_order_number, v_token;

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

  -- 6. Kunden vill ha besked om nästa utlämning
  if p_subscribe and coalesce(p_customer_email, '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    insert into public.varmanshult_subscribers (email, name)
    values (lower(trim(p_customer_email)), trim(p_customer_name))
    on conflict (email) do update set unsubscribed_at = null, name = excluded.name;
  end if;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_amount', v_total,
    'public_token', v_token
  );
end;
$$;


revoke all on function public.varmanshult_create_order(uuid, text, text, text, text, jsonb, boolean) from public;
grant execute on function public.varmanshult_create_order(uuid, text, text, text, text, jsonb, boolean) to anon, authenticated;

revoke all on function public.varmanshult_subscribe(text, text) from public;
revoke all on function public.varmanshult_unsubscribe(uuid) from public;
revoke all on function public.varmanshult_join_waitlist(uuid, text, text) from public;
revoke all on function public.varmanshult_reorder_items(uuid) from public;
revoke all on function public.varmanshult_receipt(uuid) from public;
grant execute on function public.varmanshult_subscribe(text, text) to anon, authenticated;
grant execute on function public.varmanshult_unsubscribe(uuid) to anon, authenticated;
grant execute on function public.varmanshult_join_waitlist(uuid, text, text) to anon, authenticated;
grant execute on function public.varmanshult_reorder_items(uuid) to anon, authenticated;
grant execute on function public.varmanshult_receipt(uuid) to anon, authenticated;

-- ===== seed.sql =====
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

