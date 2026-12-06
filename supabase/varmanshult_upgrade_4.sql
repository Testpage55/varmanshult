-- Värmanshult Gård: uppgradering 4 – Ekonomi (betalningsdatum + inställningar).
-- Kör efter upgrade_3. Säker att köra flera gånger.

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
