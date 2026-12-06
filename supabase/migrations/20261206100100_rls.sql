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
