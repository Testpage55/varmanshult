import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { daysUntil, fmtDate, productLabel, shortDate } from '../lib/format';
import { Button, Field, Sheet, cx, inputCls, toast } from './ui';
import { Icon } from './icons';
import { Stepper } from './ProductCard';
import type { Batch, Product } from '../types/database';

const iso = (d: Date) => d.toLocaleDateString('sv-SE');
const t5 = (s?: string | null) => (s ? s.slice(0, 5) : '');
const placeName = (loc: string) => (loc.split(',').pop() ?? loc).trim();

/** Snabbskapa utlämning med smarta förval från tidigare utlämningar. */
export default function NewBatchSheet({ batches, onClose, onCreated }: {
  batches: Batch[]; onClose: () => void; onCreated: (b: Batch) => void;
}) {
  const sorted = useMemo(() => [...batches].sort((a, b) => b.pickup_date.localeCompare(a.pickup_date)), [batches]);
  const last = sorted[0];

  // Datumförslag: samma veckodag som senaste utlämningen, de kommande veckorna
  const dateChips = useMemo(() => {
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const base = last ? new Date(last.pickup_date + 'T12:00:00') : today;
    const out: string[] = [];
    const d = new Date(base);
    if (!last) { while (d.getDay() !== 6) d.setDate(d.getDate() + 1); out.push(iso(d)); }
    while (out.length < 5) { d.setDate(d.getDate() + 7); if (d > today) out.push(iso(d)); }
    return out.filter((x) => !batches.some((b) => b.pickup_date === x)).slice(0, 4);
  }, [last, batches]);

  const places = useMemo(() => [...new Set(sorted.map((b) => b.location))].slice(0, 4), [sorted]);
  const times = useMemo(() => {
    const seen = new Map<string, [string, string]>();
    sorted.forEach((b) => { const k = `${t5(b.pickup_time)}–${t5(b.pickup_end_time)}`; if (!seen.has(k)) seen.set(k, [t5(b.pickup_time), t5(b.pickup_end_time)]); });
    if (!seen.size) seen.set('16:00–17:00', ['16:00', '17:00']);
    return [...seen.values()].slice(0, 3);
  }, [sorted]);

  const active = batches.find((b) => b.is_active);
  const [date, setDate] = useState(dateChips[0] ?? '');
  const [location, setLocation] = useState(places[0] ?? '');
  const [[from, to], setTime] = useState<[string, string]>(times[0]);
  const [title, setTitle] = useState('');
  const [copyFrom, setCopyFrom] = useState(last?.id ?? '');
  const [openNow, setOpenNow] = useState(true);
  const [items, setItems] = useState<{ p: Product; on: boolean; stock: number }[] | null>(null);
  useEffect(() => {
    if (!copyFrom) { setItems([]); return; }
    setItems(null);
    api.listProducts(copyFrom).then((ps) => setItems(ps.sort((a, b) => a.sort_order - b.sort_order).map((p) => ({ p, on: p.is_visible, stock: p.stock_total }))))
      .catch(() => setItems([]));
  }, [copyFrom]);
  const setItem = (id: string, patch: Partial<{ on: boolean; stock: number }>) => setItems((c) => c?.map((x) => (x.p.id === id ? { ...x, ...patch } : x)) ?? null);
  const chosen = (items ?? []).filter((x) => x.on);
  const [busy, setBusy] = useState(false);
  const autoTitle = location ? `Utlämning ${placeName(location)}` : 'Utlämning';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!date || !location || !from) return toast('Fyll i datum, plats och tid', 'warn');
    setBusy(true);
    try {
      const b = await api.createBatch({ title: title.trim() || autoTitle, location: location.trim(), pickup_date: date, pickup_time: from, pickup_end_time: to || null });
      let n = 0;
      if (copyFrom && chosen.length) n = await api.copyProducts(copyFrom, b.id, chosen.map((x) => ({ id: x.p.id, stock: x.stock })));
      if (openNow) await api.setBatchOpen(b.id, true);
      toast(`${b.title} ${shortDate(date)} skapad${n ? ` · ${n} produkter` : ''}${openNow ? ' · öppen för bokning' : ''}`);
      onCreated({ ...b, is_active: openNow });
    } catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte skapa utlämningen', 'err'); setBusy(false); }
  }

  const chip = (on: boolean) => cx('min-h-[44px] rounded-xl border px-3.5 text-sm font-semibold transition',
    on ? 'border-forest bg-forest text-white shadow-sm' : 'border-line bg-white text-ink/75 hover:border-ink/30');

  return (
    <Sheet title="Ny utlämning" subtitle="Förval från dina tidigare utlämningar" onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <section>
          <div className="mb-2 text-xs font-semibold text-ink/75">Datum</div>
          <div className="grid grid-cols-2 gap-2">
            {dateChips.map((d) => (
              <button type="button" key={d} onClick={() => setDate(d)} className={cx(chip(date === d), 'flex flex-col items-start py-2 text-left')}>
                <span className="inline-block first-letter:uppercase">{shortDate(d)}</span>
                <span className={cx('text-[11px] font-medium', date === d ? 'text-white/75' : 'text-ink/50')}>om {daysUntil(d)} dagar</span>
              </button>
            ))}
          </div>
          <input type="date" className={inputCls + ' mt-2'} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Annat datum" />
        </section>

        <section>
          <div className="mb-2 text-xs font-semibold text-ink/75">Plats</div>
          {places.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {places.map((p) => <button type="button" key={p} onClick={() => setLocation(p)} className={chip(location === p)}>{p}</button>)}
            </div>
          )}
          <input className={inputCls} placeholder="T.ex. Kupans parkering, Vislanda" value={location} onChange={(e) => setLocation(e.target.value)} />
        </section>

        <section>
          <div className="mb-2 text-xs font-semibold text-ink/75">Tid</div>
          <div className="mb-2 flex flex-wrap gap-2">
            {times.map(([f, t]) => <button type="button" key={f + t} onClick={() => setTime([f, t])} className={chip(from === f && to === t)}>{f.replace(':', '.')}{t && `–${t.replace(':', '.')}`}</button>)}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="time" className={inputCls} value={from} onChange={(e) => setTime([e.target.value, to])} aria-label="Från" />
            <input type="time" className={inputCls} value={to} onChange={(e) => setTime([from, e.target.value])} aria-label="Till" />
          </div>
        </section>

        <Field label="Titel" hint="Lämna tomt för automatisk titel"><input className={inputCls} placeholder={autoTitle} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>

        <div className="space-y-2">
          <label className="flex items-center gap-3 rounded-xl border border-line bg-white px-3.5 py-3">
            <Icon name="copy" className="h-5 w-5 shrink-0 text-forest" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">Hämta sortiment från</div>
              <select className="mt-1 w-full rounded-lg border border-line bg-linen px-2.5 py-1.5 text-sm" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                <option value="">Kopiera inte, börja tomt</option>
                {sorted.map((b) => <option key={b.id} value={b.id}>{b.title} · {shortDate(b.pickup_date)}</option>)}
              </select>
            </div>
          </label>
          {copyFrom && (
            <div className="rounded-xl border border-line bg-white">
              <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
                <div className="text-sm font-semibold">Produkter att boka <span className="font-normal text-ink/50">· {chosen.length} av {items?.length ?? 0}</span></div>
                {items && items.length > 0 && (
                  <button type="button" onClick={() => setItems(items.map((x) => ({ ...x, on: chosen.length !== items.length })))} className="text-xs font-semibold text-forest">
                    {chosen.length === items.length ? 'Välj inga' : 'Välj alla'}
                  </button>
                )}
              </div>
              {items === null ? <div className="p-4 text-center text-sm text-ink/50">Hämtar…</div> : items.length === 0 ? <div className="p-4 text-center text-sm text-ink/50">Den utlämningen har inga produkter.</div> : (
                <ul className="max-h-[320px] divide-y divide-line overflow-y-auto">
                  {items.map(({ p, on, stock }) => {
                    const { title, sub } = productLabel(p);
                    return (
                      <li key={p.id} className={cx('flex items-center gap-3 px-3.5 py-2.5 transition', !on && 'opacity-50')}>
                        <button type="button" onClick={() => setItem(p.id, { on: !on })} aria-label={on ? 'Ta bort ur utlämningen' : 'Lägg till i utlämningen'}
                          className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 transition', on ? 'border-forest bg-forest text-white' : 'border-line bg-white text-transparent')}>
                          <Icon name="check" className="h-4 w-4" strokeWidth={3} />
                        </button>
                        {p.image_url ? <img src={p.image_url} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" /> : null}
                        <button type="button" onClick={() => setItem(p.id, { on: !on })} className="min-w-0 flex-1 text-left">
                          <div className="truncate text-sm font-semibold">{title}</div>
                          <div className="truncate text-xs text-ink/50">{[sub, `${p.price} kr`].filter(Boolean).join(' · ')}</div>
                        </button>
                        {on && <Stepper size="sm" q={stock} max={9999} onMinus={() => setItem(p.id, { stock: Math.max(0, stock - 1) })} onPlus={() => setItem(p.id, { stock: stock + 1 })} />}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
          <button type="button" onClick={() => setOpenNow((x) => !x)} className="flex w-full items-center gap-3 rounded-xl border border-line bg-white px-3.5 py-3 text-left">
            <Icon name="calendar" className="h-5 w-5 shrink-0 text-forest" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">Öppna för bokning direkt</div>
              <div className="text-xs text-ink/55">{active ? 'Kunderna väljer själva mellan öppna utlämningar' : 'Kunderna kan boka direkt'}</div>
            </div>
            <span className={cx('relative h-7 w-12 shrink-0 rounded-full transition', openNow ? 'bg-forest' : 'bg-line')}><span className={cx('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all', openNow ? 'left-6' : 'left-1')} /></span>
          </button>
        </div>

        {date && location && (
          <div className="rounded-2xl border border-forest/15 bg-forest-soft p-4 text-sm">
            <div className="font-serif text-lg font-semibold">{title.trim() || autoTitle}</div>
            <div className="text-ink/70"><span className="capitalize">{fmtDate(date)}</span> · kl. {from.replace(':', '.')}{to && `–${to.replace(':', '.')}`}</div>
            <div className="text-ink/70">{location}</div>
          </div>
        )}

        <Button type="submit" disabled={busy} className="w-full"><Icon name="plus" className="h-4 w-4" strokeWidth={2.4} />{busy ? 'Skapar…' : 'Skapa utlämning'}</Button>
      </form>
    </Sheet>
  );
}
