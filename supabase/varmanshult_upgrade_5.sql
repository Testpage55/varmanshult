-- Värmanshult Gård: uppgradering 5 – flera öppna utlämningar samtidigt. Säker att köra flera gånger.

-- Flera utlämningar kan vara öppna för bokning samtidigt (kunden väljer plats/tid).
drop index if exists public.varmanshult_batches_single_active;
