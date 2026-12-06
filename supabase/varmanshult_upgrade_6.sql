-- Värmanshult Gård: uppgradering 6 – gårdsbutik, kunder, väntelista, prenumeranter, påminnelser, kvittolänk.
-- Kör efter upgrade_5. Säker att köra flera gånger.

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
