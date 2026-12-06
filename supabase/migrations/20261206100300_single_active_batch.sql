-- Endast ett utlämningstillfälle kan vara aktivt åt gången
create unique index if not exists varmanshult_batches_single_active on public.varmanshult_batches (is_active) where is_active;
