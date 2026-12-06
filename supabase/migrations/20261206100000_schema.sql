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
