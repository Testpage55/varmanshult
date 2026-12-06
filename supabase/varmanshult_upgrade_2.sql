-- Värmanshult Gård: uppgradering 2 – ta bort order. Säker att köra flera gånger.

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
