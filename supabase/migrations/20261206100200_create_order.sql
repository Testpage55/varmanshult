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
