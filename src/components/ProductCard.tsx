import { kr, productLabel } from '../lib/format';
import { Badge, Button, cx } from './ui';
import { Icon } from './icons';
import type { Product } from '../types/database';

export function StockPill({ p }: { p: Pick<Product, 'stock_remaining'> }) {
  if (p.stock_remaining <= 0) return <Badge tone="gray" className="!text-ink/45">Slutsåld</Badge>;
  if (p.stock_remaining <= 4) return <Badge tone="amber">Bara {p.stock_remaining} kvar</Badge>;
  return <Badge tone="green">{p.stock_remaining} kvar</Badge>;
}

export function Stepper({ q, max, onMinus, onPlus, size = 'md' }: { q: number; max: number; onMinus: () => void; onPlus: () => void; size?: 'sm' | 'md' }) {
  const b = size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  return (
    <div className="flex items-center gap-1 rounded-xl border border-line bg-linen p-1">
      <button type="button" onClick={onMinus} aria-label="Minska" className={cx('grid place-items-center rounded-lg bg-white text-ink shadow-sm transition active:scale-95', b)}><Icon name="minus" className="h-4 w-4" strokeWidth={2.4} /></button>
      <span className={cx('text-center font-bold tabular-nums', size === 'sm' ? 'w-7 text-sm' : 'w-8 text-base')}>{q}</span>
      <button type="button" onClick={onPlus} disabled={q >= max} aria-label="Öka" className={cx('grid place-items-center rounded-lg bg-forest text-white shadow-sm transition active:scale-95 disabled:opacity-40', b)}><Icon name="plus" className="h-4 w-4" strokeWidth={2.4} /></button>
    </div>
  );
}

/** Produktkortet som kunden ser. Används även som live-förhandsvisning i Sortiment. */
export default function ProductCard({ p, q = 0, change, preview, onNotify }: {
  p: Product; q?: number; change?: (p: Product, d: number) => void; preview?: boolean; onNotify?: (p: Product) => void;
}) {
  const { title, sub } = productLabel(p);
  const sold = p.stock_remaining <= 0;
  const add = () => change?.(p, 1);
  return (
    <article className={cx('flex flex-col overflow-hidden rounded-2xl border bg-white shadow-soft transition',
      q > 0 ? 'border-forest ring-4 ring-forest/10' : 'border-line', !preview && 'hover:shadow-lifted', sold && !onNotify && 'opacity-60')}>
      {p.image_url && (
        <div className="relative aspect-[16/10] overflow-hidden bg-sand">
          <img src={p.image_url} alt={title} loading="lazy" className="h-full w-full object-cover" />
          <div className="absolute left-3 top-3 flex gap-1.5">
            {p.storage_type === 'Fryst' && <Badge tone="blue" className="shadow-sm">❄️ Fryst</Badge>}
            {p.storage_type === 'Kyld' && <Badge className="bg-white/90 shadow-sm">Kyld</Badge>}
          </div>
        </div>
      )}
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-serif text-lg font-semibold leading-snug">{title || 'Produktnamn'}</h3>
            {sub && <p className="text-sm font-medium text-ink/55">{sub}</p>}
          </div>
          <StockPill p={p} />
        </div>
        {(!p.image_url || p.is_weight_based) && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {!p.image_url && p.storage_type === 'Fryst' && <Badge tone="blue">❄️ Fryst</Badge>}
            {!p.image_url && p.storage_type === 'Kyld' && <Badge tone="gray">Kyld</Badge>}
            {p.is_weight_based && <Badge tone="ochre">Pris per kg</Badge>}
          </div>
        )}
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-line/70 pt-3.5 [margin-top:max(1rem,auto)]">
          <div>
            <div className="text-lg font-bold leading-none">{kr(p.price || 0)}{p.is_weight_based && <span className="text-sm font-semibold text-ink/50">/kg</span>}</div>
            <div className="mt-1 text-[11px] text-ink/45">Inkl. {p.vat_rate} % moms</div>
          </div>
          {sold && onNotify ? (
            <Button size="md" variant="secondary" onClick={() => onNotify(p)}><Icon name="mail" className="h-4 w-4" />Meddela mig</Button>
          ) : q === 0 ? (
            <Button size="md" disabled={sold} onClick={add} tabIndex={preview ? -1 : undefined}>
              <Icon name="plus" className="h-4 w-4" strokeWidth={2.4} /> Lägg till
            </Button>
          ) : (
            <Stepper q={q} max={p.stock_remaining} onMinus={() => change?.(p, -1)} onPlus={add} />
          )}
        </div>
      </div>
    </article>
  );
}
