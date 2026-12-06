import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { compressImage } from '../../lib/image';
import { fmtDate, kr, pickupWindow, productLabel, shortDate } from '../../lib/format';
import { Badge, Button, Empty, Field, Segmented, Sheet, Spinner, cx, inputCls, toast } from '../../components/ui';
import { Icon } from '../../components/icons';
import ProductCard, { Stepper } from '../../components/ProductCard';
import NewBatchSheet from '../../components/NewBatchSheet';
import { STORAGE_TYPES, type Batch, type CategoryRow, type Product, type StorageType } from '../../types/database';

type View = 'products' | 'categories' | 'batches';
const STORAGE_META: Record<StorageType, { emoji: string; hint: string }> = {
  Fryst: { emoji: '❄️', hint: 'Frysbox' },
  Kyld: { emoji: '🧊', hint: 'Kylväska' },
  Rumstemperatur: { emoji: '🏠', hint: 'Rumstemp.' },
};
const EMOJIS = ['🐑', '🥚', '🐔', '🥩', '🌭', '🍖', '🍯', '🧀', '🥛', '🌿', '🥕', '🥔', '🍓', '🍎', '🫙', '🌷', '🪵', '🧶', '🎁', '📦'];
const booked = (p: Partial<Product>) => Math.max(0, (p.stock_total ?? 0) - (p.stock_remaining ?? 0));

export default function ManageTab({ batch, batches, onChanged }: { batch: Batch; batches: Batch[]; onChanged: () => void }) {
  const [view, setView] = useState<View>('products');
  return (
    <div className="space-y-4">
      <Segmented value={view} onChange={setView} className="w-full sm:w-auto"
        options={[
          ['products', <><Icon name="tag" className="hidden h-4 w-4 sm:block" />Produkter</>],
          ['categories', <><Icon name="box" className="hidden h-4 w-4 sm:block" />Kategorier</>],
          ['batches', <><Icon name="calendar" className="hidden h-4 w-4 sm:block" />Utlämningar</>],
        ] as const} />
      {view === 'products' && <ProductsView batch={batch} batches={batches} />}
      {view === 'categories' && <CategoriesView batch={batch} />}
      {view === 'batches' && <BatchesView batch={batch} batches={batches} onChanged={onChanged} />}
    </div>
  );
}

/* =====================================================================
   PRODUKTER
   ===================================================================== */
export function ProductsView({ batch, batches }: { batch: Batch; batches: Batch[] }) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [cats, setCats] = useState<CategoryRow[]>([]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<Partial<Product> | null>(null);
  const [importing, setImporting] = useState(false);
  const [waiting, setWaiting] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    const [p, c, w] = await Promise.all([api.listProducts(batch.id), api.listCategories(), api.listWaitlist().catch(() => [])]);
    setProducts(p.sort((a, b) => a.sort_order - b.sort_order)); setCats(c);
    const m: Record<string, number> = {}; w.filter((x) => !x.notified_at && x.product_id).forEach((x) => (m[x.product_id!] = (m[x.product_id!] ?? 0) + 1)); setWaiting(m);
  }, [batch.id]);
  useEffect(() => { setProducts(null); void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast(ok); } catch (e) { toast(e instanceof Error ? e.message : 'Något gick fel', 'err'); }
    await load();
  };

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = (products ?? []).filter((p) => (filter === 'all' || p.category === filter) && (!s || p.name.toLowerCase().includes(s) || (p.description ?? '').toLowerCase().includes(s)));
    const known = new Set(cats.map((c) => c.name));
    const all: CategoryRow[] = [...cats, ...[...new Set(list.map((p) => p.category))].filter((n) => !known.has(n)).map((name) => ({ id: name, name, emoji: null, info_text: null, sort_order: 999 }))];
    return all.map((c) => ({ cat: c, items: list.filter((p) => p.category === c.name) })).filter((g) => g.items.length);
  }, [products, cats, q, filter]);

  if (!products) return <Spinner />;

  const stats = {
    n: products.length, hidden: products.filter((p) => !p.is_visible).length,
    units: products.reduce((s, p) => s + p.stock_remaining, 0),
    value: products.reduce((s, p) => s + p.price * p.stock_remaining, 0),
    sold: products.filter((p) => p.stock_remaining <= 0).length,
  };
  const others = batches.filter((b) => b.id !== batch.id);
  const restocked = products.filter((p) => p.stock_remaining > 0 && waiting[p.id]);
  const notifyWaitlist = (p: Product) => run(async () => {
    const r = await api.notify('waitlist', { product_id: p.id });
    toast(`${r.sent} ${r.sent === 1 ? 'kund har' : 'kunder har'} fått besked om ${productLabel(p).title}`);
  });
  const newProduct = (category?: string): Partial<Product> => ({
    batch_id: batch.id, name: '', description: '', category: category ?? (filter !== 'all' ? filter : cats[0]?.name ?? ''),
    storage_type: 'Fryst', price: 0, vat_rate: 12, stock_total: 10, stock_remaining: 10, is_weight_based: false, is_visible: true,
    image_url: null, sort_order: (products.reduce((m, p) => Math.max(m, p.sort_order), 0) || 0) + 1,
  });

  const adjust = (p: Product, d: number) => {
    const total = Math.max(booked(p), p.stock_total + d);
    const remaining = total - booked(p);
    setProducts((cur) => cur?.map((x) => (x.id === p.id ? { ...x, stock_total: total, stock_remaining: remaining } : x)) ?? null);
    void api.saveProduct({ id: p.id, batch_id: p.batch_id, stock_total: total, stock_remaining: remaining }).catch((e) => { toast(e.message, 'err'); void load(); });
  };
  const toggleVisible = (p: Product) => run(() => api.saveProduct({ id: p.id, batch_id: p.batch_id, is_visible: !p.is_visible }), p.is_visible ? `${productLabel(p).title} är dold för kunder` : `${productLabel(p).title} visas för kunder`);
  const move = (items: Product[], i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= items.length) return;
    const arr = [...items]; [arr[i], arr[j]] = [arr[j], arr[i]];
    const base = Math.min(...items.map((x) => x.sort_order));
    const updates = arr.map((x, k) => ({ x, so: base + k })).filter(({ x, so }) => x.sort_order !== so);
    setProducts((cur) => cur?.map((x) => { const u = updates.find((y) => y.x.id === x.id); return u ? { ...x, sort_order: u.so } : x; }).sort((a, b) => a.sort_order - b.sort_order) ?? null);
    void Promise.all(updates.map(({ x, so }) => api.saveProduct({ id: x.id, batch_id: x.batch_id, sort_order: so }))).catch(() => load());
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Produkter" value={String(stats.n)} sub={stats.hidden ? `${stats.hidden} dolda` : 'alla synliga'} />
        <MiniStat label="Kvar i lager" value={`${stats.units} st`} sub={stats.sold ? `${stats.sold} slutsålda` : 'inget slutsålt'} />
        <MiniStat label="Lagervärde" value={kr(stats.value)} sub="kvarvarande, inkl. moms" />
        <button onClick={() => setEditing(newProduct())} className="group flex flex-col items-start justify-between rounded-2xl bg-forest p-4 text-left text-white shadow-soft transition hover:bg-forest-hover">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/15 transition group-hover:rotate-90"><Icon name="plus" strokeWidth={2.4} /></span>
          <span className="mt-2 font-semibold">Ny produkt</span>
        </button>
      </div>

      {restocked.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-forest/20 bg-forest-soft p-3.5">
          <span className="text-2xl">👋</span>
          <div className="min-w-0 flex-1 text-sm"><b>{productLabel(p).title}</b> finns igen, och {waiting[p.id]} {waiting[p.id] === 1 ? 'kund väntar' : 'kunder väntar'} på besked.</div>
          <Button size="md" onClick={() => notifyWaitlist(p)}><Icon name="mail" className="h-4 w-4" />Skicka besked</Button>
        </div>
      ))}

      {products.length === 0 ? (
        <CopyEmpty batch={batch} others={others} onCopied={load} onNew={() => setEditing(newProduct())} />
      ) : (
        <>
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Icon name="search" className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" />
                <input className={inputCls + ' pl-10'} placeholder="Sök produkt…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              {others.length > 0 && (
                <Button variant="secondary" onClick={() => setImporting(true)} title="Hämta produkter från annan utlämning">
                  <Icon name="copy" className="h-4 w-4" /><span className="hidden sm:inline">Hämta från annan</span>
                </Button>
              )}
            </div>
            <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
              {[{ id: 'all', name: 'Alla', emoji: null }, ...cats].map((c) => (
                <button key={c.id} onClick={() => setFilter(c.id === 'all' ? 'all' : c.name)}
                  className={cx('min-h-[40px] whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition',
                    (c.id === 'all' ? filter === 'all' : filter === c.name) ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink/70 hover:border-ink/30')}>
                  {c.emoji && <span className="mr-1">{c.emoji}</span>}{c.name}
                </button>
              ))}
            </div>
          </div>

          {groups.length === 0 && <Empty icon="search" title="Inga produkter matchar" />}
          {groups.map(({ cat, items }) => (
            <section key={cat.id}>
              <div className="mb-2.5 flex items-center gap-2">
                <span className="text-lg">{cat.emoji ?? '•'}</span>
                <h3 className="font-serif text-xl font-semibold">{cat.name}</h3>
                <span className="text-sm text-ink/45">{items.length}</span>
                <button onClick={() => setEditing(newProduct(cat.name))} className="ml-auto flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-forest hover:bg-forest-soft">
                  <Icon name="plus" className="h-4 w-4" />Lägg till
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((p, i) => (
                  <AdminProductCard key={p.id} p={p} cat={cat} first={i === 0} last={i === items.length - 1} waiting={waiting[p.id] ?? 0}
                    onEdit={() => setEditing(p)} onAdjust={(d) => adjust(p, d)} onToggle={() => toggleVisible(p)} onMove={(d) => move(items, i, d)} />
                ))}
              </div>
            </section>
          ))}
        </>
      )}

      {importing && <ImportSheet target={batch} others={others} existing={products} onClose={() => setImporting(false)} onDone={async () => { setImporting(false); await load(); }} />}
      {editing && (
        <ProductEditor initial={editing} batch={batch} categories={cats}
          onCategoriesChanged={async () => setCats(await api.listCategories())}
          onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} />
      )}
    </div>
  );
}

function ImportSheet({ target, others, existing, onClose, onDone }: { target: Batch; others: Batch[]; existing: Product[]; onClose: () => void; onDone: () => void }) {
  const sorted = [...others].sort((a, b) => b.pickup_date.localeCompare(a.pickup_date));
  const [from, setFrom] = useState(sorted[0]?.id ?? '');
  const [items, setItems] = useState<{ p: Product; on: boolean; stock: number; dup: boolean }[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setItems(null);
    const names = new Set(existing.map((p) => p.name.toLowerCase()));
    api.listProducts(from).then((ps) => setItems(ps.sort((a, b) => a.sort_order - b.sort_order).map((p) => {
      const dup = names.has(p.name.toLowerCase());
      return { p, on: !dup, stock: p.stock_total, dup };
    }))).catch(() => setItems([]));
  }, [from, existing]);
  const chosen = (items ?? []).filter((x) => x.on);
  const set = (id: string, patch: Partial<{ on: boolean; stock: number }>) => setItems((c) => c?.map((x) => (x.p.id === id ? { ...x, ...patch } : x)) ?? null);
  return (
    <Sheet title="Hämta produkter" subtitle={`Till ${target.title} · ${shortDate(target.pickup_date)}`} onClose={onClose}>
      <div className="space-y-3">
        <select className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)}>
          {sorted.map((b) => <option key={b.id} value={b.id}>Från {b.title} · {b.location} · {shortDate(b.pickup_date)}</option>)}
        </select>
        <div className="rounded-xl border border-line">
          {items === null ? <div className="p-4 text-center text-sm text-ink/50">Hämtar…</div> : items.length === 0 ? <div className="p-4 text-center text-sm text-ink/50">Inga produkter där.</div> : (
            <ul className="max-h-[50dvh] divide-y divide-line overflow-y-auto">
              {items.map(({ p, on, stock, dup }) => {
                const { title, sub } = productLabel(p);
                return (
                  <li key={p.id} className={cx('flex items-center gap-3 px-3.5 py-2.5', !on && 'opacity-50')}>
                    <button type="button" onClick={() => set(p.id, { on: !on })} className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2', on ? 'border-forest bg-forest text-white' : 'border-line bg-white text-transparent')}><Icon name="check" className="h-4 w-4" strokeWidth={3} /></button>
                    <button type="button" onClick={() => set(p.id, { on: !on })} className="min-w-0 flex-1 text-left">
                      <div className="truncate text-sm font-semibold">{title}</div>
                      <div className="truncate text-xs text-ink/50">{dup ? 'Finns redan här' : [sub, kr(p.price)].filter(Boolean).join(' · ')}</div>
                    </button>
                    {on && <Stepper size="sm" q={stock} max={9999} onMinus={() => set(p.id, { stock: Math.max(0, stock - 1) })} onPlus={() => set(p.id, { stock: stock + 1 })} />}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <Button className="w-full" disabled={busy || !chosen.length} onClick={async () => {
          setBusy(true);
          try { const n = await api.copyProducts(from, target.id, chosen.map((x) => ({ id: x.p.id, stock: x.stock }))); toast(`${n} produkter tillagda`); onDone(); }
          catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte hämta', 'err'); setBusy(false); }
        }}><Icon name="plus" className="h-4 w-4" />{busy ? 'Lägger till…' : `Lägg till ${chosen.length} produkter`}</Button>
      </div>
    </Sheet>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 shadow-soft">
      <div className="text-xs font-medium text-ink/55">{label}</div>
      <div className="mt-1 text-xl font-bold">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink/50">{sub}</div>}
    </div>
  );
}

function AdminProductCard({ p, cat, first, last, waiting, onEdit, onAdjust, onToggle, onMove }: {
  p: Product; cat: CategoryRow; first: boolean; last: boolean; waiting: number;
  onEdit: () => void; onAdjust: (d: number) => void; onToggle: () => void; onMove: (d: -1 | 1) => void;
}) {
  const { title, sub } = productLabel(p);
  const b = booked(p);
  const pct = p.stock_total ? Math.round((b / p.stock_total) * 100) : 0;
  return (
    <article className={cx('group flex flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-soft transition hover:shadow-lifted', !p.is_visible && 'opacity-70')}>
      <button onClick={onEdit} className="relative block aspect-[16/10] w-full overflow-hidden bg-sand text-left">
        {p.image_url
          ? <img src={p.image_url} alt="" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" loading="lazy" />
          : <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-sand to-[#E9E0D0] text-ink/45">
              <span className="text-4xl">{cat.emoji ?? '📦'}</span>
              <span className="flex items-center gap-1 text-xs font-semibold"><Icon name="plus" className="h-3.5 w-3.5" />Lägg till bild</span>
            </div>}
        <div className="absolute left-2.5 top-2.5 flex gap-1.5">
          <Badge className="bg-white/90 shadow-sm">{STORAGE_META[p.storage_type].emoji} {p.storage_type === 'Rumstemperatur' ? 'Rumstemp.' : p.storage_type}</Badge>
        </div>
        {!p.is_visible && <Badge tone="dark" className="absolute right-2.5 top-2.5">Dold</Badge>}
        {p.stock_remaining <= 0 && <Badge tone="red" className="absolute bottom-2.5 left-2.5 shadow-sm">Slutsåld</Badge>}
        {waiting > 0 && <Badge tone="amber" className="absolute bottom-2.5 right-2.5 shadow-sm">👋 {waiting} väntar</Badge>}
      </button>
      <div className="flex flex-1 flex-col gap-3 p-3.5">
        <button onClick={onEdit} className="flex items-start justify-between gap-2 text-left">
          <div className="min-w-0">
            <div className="truncate font-serif text-[17px] font-semibold leading-tight">{title}</div>
            <div className="truncate text-xs text-ink/55">{sub || ' '}</div>
          </div>
          <div className="shrink-0 text-right">
            <div className="font-bold">{kr(p.price)}{p.is_weight_based && <span className="text-xs text-ink/50">/kg</span>}</div>
            <div className="text-[10.5px] text-ink/45">{p.vat_rate} % moms</div>
          </div>
        </button>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex justify-between text-[11px] font-medium text-ink/55"><span>Bokat {b}</span><span><b className="text-ink">{p.stock_remaining}</b> kvar</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sand"><div className={cx('h-full rounded-full', pct >= 100 ? 'bg-terracotta' : 'bg-forest')} style={{ width: `${pct}%` }} /></div>
          </div>
          <Stepper size="sm" q={p.stock_total} max={9999} onMinus={() => onAdjust(-1)} onPlus={() => onAdjust(1)} />
        </div>
        <div className="-mx-3.5 -mb-3.5 mt-auto grid grid-cols-4 border-t border-line">
          <IconBtn icon={p.is_visible ? 'eye' : 'eyeOff'} label={p.is_visible ? 'Synlig' : 'Dold'} onClick={onToggle} active={p.is_visible} />
          <IconBtn icon="up" label="Upp" onClick={() => onMove(-1)} disabled={first} />
          <IconBtn icon="down" label="Ner" onClick={() => onMove(1)} disabled={last} />
          <IconBtn icon="edit" label="Ändra" onClick={onEdit} />
        </div>
      </div>
    </article>
  );
}

function IconBtn({ icon, label, onClick, disabled, active }: { icon: Parameters<typeof Icon>[0]['name']; label: string; onClick: () => void; disabled?: boolean; active?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} title={label}
      className={cx('flex min-h-[48px] flex-col items-center justify-center gap-0.5 border-l border-line text-[10.5px] font-semibold transition first:border-l-0 hover:bg-linen disabled:opacity-25',
        active ? 'text-forest' : 'text-ink/60')}>
      <Icon name={icon} className="h-[17px] w-[17px]" />{label}
    </button>
  );
}

function CopyEmpty({ batch, others, onCopied, onNew }: { batch: Batch; others: Batch[]; onCopied: () => void; onNew: () => void }) {
  const [from, setFrom] = useState(others[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <div className="relative overflow-hidden rounded-3xl border border-line bg-white p-6 text-center shadow-soft sm:p-8">
      <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-sand" />
      <div className="relative mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-forest-soft text-forest"><Icon name="tag" className="h-6 w-6" /></div>
      <h3 className="relative mt-3 font-serif text-2xl font-semibold">Inget sortiment än</h3>
      <p className="relative mx-auto mt-1 max-w-md text-sm text-ink/60">Lägg upp produkter för <b>{batch.title}</b>, eller kopiera hela sortimentet från en tidigare utlämning med bilder, priser och lager.</p>
      <div className="relative mx-auto mt-5 grid max-w-md gap-2.5">
        {others.length > 0 && (
          <div className="flex gap-2">
            <select className={inputCls + ' flex-1'} value={from} onChange={(e) => setFrom(e.target.value)}>
              {others.map((b) => <option key={b.id} value={b.id}>{b.title} · {shortDate(b.pickup_date)}</option>)}
            </select>
            <Button disabled={busy || !from} onClick={async () => {
              setBusy(true);
              try { const n = await api.copyProducts(from, batch.id); toast(n ? `${n} produkter kopierade` : 'Den utlämningen hade inga produkter', n ? 'ok' : 'warn'); onCopied(); }
              catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte kopiera', 'err'); }
              finally { setBusy(false); }
            }}>Kopiera</Button>
          </div>
        )}
        <Button variant={others.length ? 'secondary' : 'primary'} onClick={onNew}><Icon name="plus" className="h-4 w-4" />Skapa produkt</Button>
      </div>
    </div>
  );
}

/* ---------------- Produktredigerare ---------------- */
function Switch({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="flex w-full items-center gap-3 rounded-xl border border-line bg-white px-3.5 py-3 text-left transition hover:bg-linen">
      <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{label}</div>{hint && <div className="text-xs text-ink/55">{hint}</div>}</div>
      <span className={cx('relative h-7 w-12 shrink-0 rounded-full transition', on ? 'bg-forest' : 'bg-line')}>
        <span className={cx('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all', on ? 'left-6' : 'left-1')} />
      </span>
    </button>
  );
}

function ImageDrop({ url, busy, onFile, onRemove }: { url: string | null | undefined; busy: boolean; onFile: (f: File) => void; onRemove: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); };
  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
      className={cx('relative aspect-[16/10] overflow-hidden rounded-2xl border-2 transition',
        url ? 'border-transparent' : 'border-dashed', over ? 'border-forest bg-forest-soft' : url ? '' : 'border-line bg-linen')}>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      {url ? (
        <>
          <img src={url} alt="" className="h-full w-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 flex gap-2 bg-gradient-to-t from-ink/70 to-transparent p-3 pt-10">
            <button type="button" onClick={() => input.current?.click()} className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/95 px-3.5 text-sm font-semibold text-ink shadow-sm hover:bg-white"><Icon name="edit" className="h-4 w-4" />Byt bild</button>
            <button type="button" onClick={onRemove} className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/20 px-3.5 text-sm font-semibold text-white backdrop-blur hover:bg-white/30"><Icon name="trash" className="h-4 w-4" />Ta bort</button>
          </div>
        </>
      ) : (
        <button type="button" onClick={() => input.current?.click()} className="flex h-full w-full flex-col items-center justify-center gap-2 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-forest shadow-sm"><Icon name="image" className="h-6 w-6" /></span>
          <span className="text-sm font-semibold">Ladda upp produktbild</span>
          <span className="text-xs text-ink/50">Tryck för att fota eller välja, eller dra hit en bild</span>
        </button>
      )}
      {busy && (
        <div className="absolute inset-0 grid place-items-center bg-white/75 backdrop-blur-sm">
          <div className="flex items-center gap-2.5 text-sm font-semibold"><span className="h-5 w-5 animate-spin rounded-full border-2 border-forest/20 border-t-forest" />Komprimerar och laddar upp…</div>
        </div>
      )}
    </div>
  );
}

function ProductEditor({ initial, batch, categories, onCategoriesChanged, onClose, onSaved }: {
  initial: Partial<Product>; batch: Batch; categories: CategoryRow[];
  onCategoriesChanged: () => Promise<void>; onClose: () => void; onSaved: () => void;
}) {
  // Dela upp gamla namn som "Lammfärs ca 500g/frp" i namn + undertitel
  const [v, setV] = useState<Partial<Product>>(() => {
    const m = !initial.description && initial.name ? initial.name.match(/^(.*?)\s+(ca\s.*)$/i) : null;
    return m ? { ...initial, name: m[1], description: m[2] } : initial;
  });
  const [imgBusy, setImgBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const bookedN = booked(initial);
  const set = <K extends keyof Product>(k: K, val: Product[K]) => setV((c) => ({ ...c, [k]: val }));
  const total = v.stock_total ?? 0;
  const setTotal = (t: number) => setV((c) => ({ ...c, stock_total: Math.max(bookedN, t), stock_remaining: Math.max(bookedN, t) - bookedN }));

  const preview = {
    id: 'preview', batch_id: batch.id, name: v.name || 'Produktnamn', description: v.description ?? null, image_url: v.image_url ?? null,
    category: v.category ?? '', storage_type: v.storage_type ?? 'Fryst', price: v.price ?? 0, vat_rate: v.vat_rate ?? 12,
    stock_total: total, stock_remaining: total - bookedN, is_weight_based: !!v.is_weight_based, is_visible: v.is_visible !== false, sort_order: 0,
  } as Product;

  async function upload(f: File) {
    setImgBusy(true);
    try { const blob = await compressImage(f); const url = await api.uploadImage(blob, batch.id); set('image_url', url); toast('Bilden är uppladdad'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte ladda upp bilden', 'err'); }
    finally { setImgBusy(false); }
  }

  async function addCategory() {
    const name = (newCat ?? '').trim(); if (!name) return;
    try { const c = await api.saveCategory({ name, emoji: '📦', sort_order: categories.length + 1 }); await onCategoriesChanged(); set('category', c.name); setNewCat(null); toast(`Kategorin ${c.name} skapad`); }
    catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte skapa kategori', 'err'); }
  }

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!v.name?.trim()) return toast('Ange ett namn', 'warn');
    if (!v.category) return toast('Välj en kategori', 'warn');
    setBusy(true);
    try {
      const { id, name, description, image_url, category, storage_type, price, vat_rate, stock_total, stock_remaining, is_weight_based, is_visible, sort_order } = v;
      await api.saveProduct({ id, batch_id: batch.id, name: name!.trim(), description: description?.trim() || null, image_url: image_url ?? null, category, storage_type, price: Number(price) || 0, vat_rate, stock_total, stock_remaining, is_weight_based, is_visible, sort_order });
      toast(id ? 'Produkten är sparad' : 'Produkten är skapad'); onSaved();
    } catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte spara', 'err'); setBusy(false); }
  }

  async function duplicate() {
    setBusy(true);
    try {
      await api.saveProduct({ ...v, id: undefined, batch_id: batch.id, name: `${v.name} (kopia)`, stock_remaining: v.stock_total, sort_order: (v.sort_order ?? 0) + 1 });
      toast('Produkten är duplicerad'); onSaved();
    } catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte duplicera', 'err'); setBusy(false); }
  }

  async function remove() {
    setBusy(true);
    try { await api.deleteProduct(v.id!); toast('Produkten är borttagen'); onSaved(); }
    catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte ta bort', 'err'); setBusy(false); }
  }

  return (
    <Sheet title={v.id ? 'Redigera produkt' : 'Ny produkt'} subtitle={batch.title} onClose={onClose} wide="xl">
      <form onSubmit={save} className="grid gap-6 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-5">
          <ImageDrop url={v.image_url} busy={imgBusy} onFile={upload} onRemove={() => set('image_url', null)} />

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Namn *"><input className={inputCls} placeholder="T.ex. Lammfärs" value={v.name ?? ''} onChange={(e) => set('name', e.target.value)} autoFocus={!v.id} /></Field>
            <Field label="Undertitel" hint="Vikt, antal eller förpackning"><input className={inputCls} placeholder="T.ex. ca 500 g/frp" value={v.description ?? ''} onChange={(e) => set('description', e.target.value)} /></Field>
          </div>

          <div>
            <div className="mb-1.5 text-xs font-semibold text-ink/75">Kategori *</div>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <button type="button" key={c.id} onClick={() => set('category', c.name)}
                  className={cx('min-h-[40px] rounded-full border px-3.5 text-sm font-semibold transition',
                    v.category === c.name ? 'border-forest bg-forest text-white' : 'border-line bg-white text-ink/75 hover:border-ink/30')}>
                  {c.emoji && <span className="mr-1">{c.emoji}</span>}{c.name}
                </button>
              ))}
              {newCat === null ? (
                <button type="button" onClick={() => setNewCat('')} className="flex min-h-[40px] items-center gap-1 rounded-full border border-dashed border-ink/25 px-3.5 text-sm font-semibold text-ink/60 hover:border-forest hover:text-forest">
                  <Icon name="plus" className="h-4 w-4" />Ny kategori
                </button>
              ) : (
                <div className="flex w-full gap-2 sm:w-auto">
                  <input autoFocus className={inputCls + ' !min-h-[40px] sm:w-48'} placeholder="Kategorinamn" value={newCat}
                    onChange={(e) => setNewCat(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addCategory(); } if (e.key === 'Escape') setNewCat(null); }} />
                  <Button type="button" size="md" className="!min-h-[40px]" onClick={addCategory}>Skapa</Button>
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-xs font-semibold text-ink/75">Förvaring</div>
            <div className="grid grid-cols-3 gap-2">
              {STORAGE_TYPES.map((s) => (
                <button type="button" key={s} onClick={() => set('storage_type', s)}
                  className={cx('flex min-h-[64px] flex-col items-center justify-center rounded-xl border text-sm font-semibold transition',
                    v.storage_type === s ? 'border-forest bg-forest-soft text-forest ring-2 ring-forest/20' : 'border-line bg-white text-ink/70 hover:border-ink/30')}>
                  <span className="text-xl">{STORAGE_META[s].emoji}</span>{s === 'Rumstemperatur' ? 'Rumstemp.' : s}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={v.is_weight_based ? 'Pris per kg *' : 'Pris *'}>
              <div className="relative">
                <input type="number" min={0} step="0.01" inputMode="decimal" className={inputCls + ' pr-12 text-lg font-bold'} value={v.price ?? ''} onChange={(e) => set('price', e.target.value === '' ? 0 : Number(e.target.value))} />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-ink/45">kr</span>
              </div>
            </Field>
            <div>
              <div className="mb-1.5 text-xs font-semibold text-ink/75">Moms</div>
              <Segmented value={String(v.vat_rate ?? 12) as '12' | '25'} onChange={(x) => set('vat_rate', Number(x) as 12 | 25)} className="w-full"
                options={[['12', '12 % livsmedel'], ['25', '25 % övrigt']] as const} />
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-linen p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Antal till utlämningen</div>
                <div className="text-xs text-ink/55">Bokat {bookedN} · <b className="text-ink">{total - bookedN} kvar</b> att boka</div>
              </div>
              <Stepper q={total} max={9999} onMinus={() => setTotal(total - 1)} onPlus={() => setTotal(total + 1)} />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[5, 10, 25].map((n) => <button type="button" key={n} onClick={() => setTotal(total + n)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold hover:border-ink/30">+{n}</button>)}
              <input type="number" min={bookedN} inputMode="numeric" aria-label="Exakt antal" className="ml-auto w-24 rounded-lg border border-line bg-white px-2.5 py-1.5 text-right text-sm font-semibold focus:border-forest focus:outline-none" value={total} onChange={(e) => setTotal(Number(e.target.value) || 0)} />
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <Switch on={v.is_visible !== false} onChange={(x) => set('is_visible', x)} label="Synlig för kunder" hint="Dölj utan att ta bort" />
            <Switch on={!!v.is_weight_based} onChange={(x) => set('is_weight_based', x)} label="Viktbaserad" hint="Pris per kg, t.ex. köttlådor" />
          </div>

          <button type="button" onClick={() => setShowPreview((x) => !x)} className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold text-forest md:hidden">
            <Icon name="eye" className="h-4 w-4" />{showPreview ? 'Dölj förhandsvisning' : 'Visa hur kunden ser den'}
          </button>
          {showPreview && <div className="md:hidden"><ProductCard p={preview} preview /></div>}

          <div className="sticky bottom-0 -mx-5 space-y-2.5 border-t border-line bg-white px-5 pb-1 pt-3 sm:-mx-6 sm:px-6">
            {confirmDel ? (
              <div className="fade-in rounded-2xl border border-terracotta/25 bg-terracotta-soft p-3.5">
                <p className="text-sm font-semibold text-terracotta">Ta bort {v.name}? Befintliga ordrar påverkas inte.</p>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <Button type="button" variant="secondary" size="md" onClick={() => setConfirmDel(false)}>Avbryt</Button>
                  <Button type="button" size="md" disabled={busy} className="!bg-terracotta" onClick={remove}>Ja, ta bort</Button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button type="submit" disabled={busy || imgBusy} className="flex-1">{busy ? 'Sparar…' : v.id ? 'Spara ändringar' : 'Skapa produkt'}</Button>
                {v.id && <Button type="button" variant="secondary" disabled={busy} onClick={duplicate} title="Duplicera"><Icon name="copy" className="h-4 w-4" /><span className="hidden sm:inline">Duplicera</span></Button>}
                {v.id && <Button type="button" variant="danger" disabled={busy} onClick={() => setConfirmDel(true)} title="Ta bort"><Icon name="trash" className="h-4 w-4" /></Button>}
              </div>
            )}
          </div>
        </div>

        <aside className="hidden md:block">
          <div className="sticky top-0">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink/45"><Icon name="eye" className="h-3.5 w-3.5" />Så ser kunden den</div>
            <ProductCard p={preview} preview />
            {!preview.is_visible && <p className="mt-2 text-center text-xs font-medium text-terracotta">Dold för kunder</p>}
          </div>
        </aside>
      </form>
    </Sheet>
  );
}

/* =====================================================================
   KATEGORIER
   ===================================================================== */
export function CategoriesView({ batch }: { batch: Batch }) {
  const [cats, setCats] = useState<CategoryRow[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<Partial<CategoryRow> | null>(null);

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([api.listCategories(), api.listProducts(batch.id)]);
    setCats(c);
    const m: Record<string, number> = {}; p.forEach((x) => (m[x.category] = (m[x.category] ?? 0) + 1)); setCounts(m);
  }, [batch.id]);
  useEffect(() => { void load(); }, [load]);

  if (!cats) return <Spinner />;

  const move = async (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= cats.length) return;
    const arr = [...cats]; [arr[i], arr[j]] = [arr[j], arr[i]];
    setCats(arr.map((c, k) => ({ ...c, sort_order: k + 1 })));
    try { await Promise.all(arr.map((c, k) => (c.sort_order !== k + 1 ? api.saveCategory({ id: c.id, sort_order: k + 1 }) : null))); }
    catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte flytta', 'err'); void load(); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink/60">Kategorierna styr rubrikerna och ordningen i kundvyn.</p>
        <Button size="md" onClick={() => setEditing({ name: '', emoji: '🌿', info_text: '', sort_order: cats.length + 1 })}><Icon name="plus" className="h-4 w-4" />Ny kategori</Button>
      </div>
      {cats.length === 0 && <Empty icon="box" title="Inga kategorier" text="Skapa en kategori för att börja." />}
      <div className="space-y-2.5">
        {cats.map((c, i) => (
          <div key={c.id} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-soft">
            <div className="flex flex-col">
              <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Flytta upp" className="grid h-7 w-7 place-items-center rounded-lg text-ink/50 hover:bg-sand disabled:opacity-20"><Icon name="up" className="h-4 w-4" /></button>
              <button onClick={() => move(i, 1)} disabled={i === cats.length - 1} aria-label="Flytta ner" className="grid h-7 w-7 place-items-center rounded-lg text-ink/50 hover:bg-sand disabled:opacity-20"><Icon name="down" className="h-4 w-4" /></button>
            </div>
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-sand text-2xl">{c.emoji ?? '•'}</div>
            <button onClick={() => setEditing(c)} className="min-w-0 flex-1 text-left">
              <div className="flex items-center gap-2"><span className="truncate font-serif text-lg font-semibold">{c.name}</span><Badge>{counts[c.name] ?? 0} st</Badge></div>
              <div className="truncate text-sm text-ink/55">{c.info_text || <span className="italic text-ink/35">Ingen infotext</span>}</div>
            </button>
            <button onClick={() => setEditing(c)} aria-label="Redigera" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-ink/55 hover:bg-sand hover:text-ink"><Icon name="edit" /></button>
          </div>
        ))}
      </div>
      {editing && <CategoryEditor initial={editing} inUse={editing.name ? (counts[editing.name] ?? 0) : 0} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} />}
    </div>
  );
}

function CategoryEditor({ initial, inUse, onClose, onSaved }: { initial: Partial<CategoryRow>; inUse: number; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!v.name?.trim()) return toast('Ange ett namn', 'warn');
    setBusy(true);
    try { await api.saveCategory({ id: v.id, name: v.name.trim(), emoji: v.emoji || null, info_text: v.info_text?.trim() || null, sort_order: v.sort_order }); toast('Kategorin är sparad'); onSaved(); }
    catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte spara', 'err'); setBusy(false); }
  };
  return (
    <Sheet title={v.id ? 'Redigera kategori' : 'Ny kategori'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div>
          <div className="mb-1.5 text-xs font-semibold text-ink/75">Ikon</div>
          <div className="grid grid-cols-10 gap-1.5">
            {EMOJIS.map((e) => (
              <button type="button" key={e} onClick={() => setV({ ...v, emoji: e })}
                className={cx('grid aspect-square place-items-center rounded-xl text-xl transition', v.emoji === e ? 'bg-forest-soft ring-2 ring-forest' : 'bg-linen hover:bg-sand')}>{e}</button>
            ))}
          </div>
          <input className={inputCls + ' mt-2'} placeholder="…eller skriv/klistra in en egen emoji" maxLength={8} value={v.emoji ?? ''} onChange={(e) => setV({ ...v, emoji: e.target.value })} />
        </div>
        <Field label="Namn *"><input className={inputCls} placeholder="T.ex. Honung" value={v.name ?? ''} onChange={(e) => setV({ ...v, name: e.target.value })} autoFocus={!v.id} /></Field>
        <Field label="Infotext till kunden" hint="Visas under rubriken i butiken"><textarea rows={2} className={inputCls + ' py-3'} placeholder="T.ex. Slungad på gården, säljs i glasburk." value={v.info_text ?? ''} onChange={(e) => setV({ ...v, info_text: e.target.value })} /></Field>

        <div className="rounded-2xl border border-line bg-linen p-4">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink/45">Förhandsvisning</div>
          <div className="font-serif text-2xl font-semibold">{v.name || 'Kategorinamn'}</div>
          {v.info_text && <div className="mt-2 inline-flex gap-2 rounded-xl border border-forest/15 bg-forest-soft px-3.5 py-2 text-sm font-medium text-ink/80">{v.emoji && <span>{v.emoji}</span>}<span>{v.info_text}</span></div>}
        </div>

        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Sparar…' : v.id ? 'Spara ändringar' : 'Skapa kategori'}</Button>
        {v.id && (confirmDel ? (
          <div className="fade-in rounded-2xl border border-terracotta/25 bg-terracotta-soft p-3.5">
            <p className="text-sm font-semibold text-terracotta">Ta bort kategorin {initial.name}?</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <Button type="button" variant="secondary" size="md" onClick={() => setConfirmDel(false)}>Avbryt</Button>
              <Button type="button" size="md" disabled={busy} className="!bg-terracotta" onClick={async () => {
                setBusy(true);
                try { await api.deleteCategory(v.id!); toast('Kategorin är borttagen'); onSaved(); }
                catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte ta bort', 'err'); setBusy(false); setConfirmDel(false); }
              }}>Ja, ta bort</Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="ghost" className="w-full !text-terracotta" disabled={inUse > 0} onClick={() => setConfirmDel(true)}>
            <Icon name="trash" className="h-4 w-4" />{inUse > 0 ? `Används av ${inUse} produkter här` : 'Ta bort kategori'}
          </Button>
        ))}
      </form>
    </Sheet>
  );
}

/* =====================================================================
   UTLÄMNINGAR
   ===================================================================== */
function BatchesView({ batch, batches, onChanged }: { batch: Batch; batches: Batch[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<Partial<Batch> | null>(null);
  const [creating, setCreating] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast(ok); onChanged(); } catch (e) { toast(e instanceof Error ? e.message : 'Något gick fel', 'err'); }
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink/60">Flera utlämningar kan vara öppna samtidigt. Kunden väljer plats och tid.</p>
        <Button size="md" onClick={() => setCreating(true)}><Icon name="plus" className="h-4 w-4" />Ny utlämning</Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {batches.map((b) => (
          <div key={b.id} className={cx('rounded-2xl border bg-white p-4 shadow-soft', b.is_active ? 'border-forest ring-4 ring-forest/10' : 'border-line')}>
            <div className="flex items-start gap-3">
              <div className={cx('grid h-12 w-12 shrink-0 place-items-center rounded-xl text-center leading-none', b.is_active ? 'bg-forest text-white' : 'bg-sand')}>
                <div><div className="text-lg font-bold">{new Date(b.pickup_date + 'T12:00').getDate()}</div><div className="text-[10px] font-semibold uppercase">{new Date(b.pickup_date + 'T12:00').toLocaleDateString('sv-SE', { month: 'short' }).replace('.', '')}</div></div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><span className="truncate font-serif text-lg font-semibold">{b.title}</span>{b.is_active && <Badge tone="green">● Öppen</Badge>}</div>
                <div className="text-sm text-ink/60"><span className="capitalize">{fmtDate(b.pickup_date)}</span> · kl. {pickupWindow(b)}</div>
                <div className="truncate text-sm text-ink/60">{b.location}</div>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <Button size="md" variant="secondary" className="flex-1" onClick={() => setEditing(b)}><Icon name="edit" className="h-4 w-4" />Redigera</Button>
              {b.is_active
                ? <Button size="md" variant="danger" className="flex-1" onClick={() => run(() => api.setBatchOpen(b.id, false), `Bokningen för ${b.title} är stängd`)}>Stäng bokning</Button>
                : <Button size="md" className="flex-1" onClick={() => run(() => api.setBatchOpen(b.id, true), `${b.title} är nu öppen för bokning`)}>Öppna för bokning</Button>}
            </div>
          </div>
        ))}
      </div>
      {editing && <BatchEditor initial={editing} current={batch} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />}
      {creating && <NewBatchSheet batches={batches} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); onChanged(); }} />}
    </div>
  );
}

export function BatchEditor({ initial, current, onClose, onSaved }: { initial: Partial<Batch>; current: Batch; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState(initial);
  const [copy, setCopy] = useState(!initial.id);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const t = (s?: string | null) => (s ? s.slice(0, 5) : '');
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const before = initial.id ? [] : await api.listBatches();
      await api.saveBatch({ ...v, pickup_end_time: v.pickup_end_time || null });
      if (!initial.id && copy) {
        const created = (await api.listBatches()).find((b) => !before.some((x) => x.id === b.id));
        if (created) { const n = await api.copyProducts(current.id, created.id); toast(`Utlämning skapad · ${n} produkter kopierade`); }
      } else toast(initial.id ? 'Utlämningen är sparad' : 'Utlämningen är skapad');
      onSaved();
    } catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte spara', 'err'); setBusy(false); }
  };
  return (
    <Sheet title={v.id ? 'Redigera utlämning' : 'Ny utlämning'} onClose={onClose}>
      <form className="space-y-3.5" onSubmit={save}>
        <Field label="Titel *"><input required className={inputCls} placeholder="T.ex. Utlämning Vislanda" value={v.title ?? ''} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Plats *"><input required className={inputCls} value={v.location ?? ''} onChange={(e) => setV({ ...v, location: e.target.value })} /></Field>
        <Field label="Datum *"><input required type="date" className={inputCls} value={v.pickup_date ?? ''} onChange={(e) => setV({ ...v, pickup_date: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Från *"><input required type="time" className={inputCls} value={t(v.pickup_time)} onChange={(e) => setV({ ...v, pickup_time: e.target.value })} /></Field>
          <Field label="Till"><input type="time" className={inputCls} value={t(v.pickup_end_time)} onChange={(e) => setV({ ...v, pickup_end_time: e.target.value })} /></Field>
        </div>
        {!initial.id && <Switch on={copy} onChange={setCopy} label="Kopiera sortimentet" hint={`Produkter, bilder och priser från ${current.title}`} />}
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Sparar…' : v.id ? 'Spara ändringar' : 'Skapa utlämning'}</Button>
        {v.id && !v.is_active && (confirmDel ? (
          <div className="fade-in rounded-2xl border border-terracotta/25 bg-terracotta-soft p-3.5">
            <p className="text-sm font-semibold text-terracotta">Ta bort {initial.title} och dess sortiment?</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <Button type="button" variant="secondary" size="md" onClick={() => setConfirmDel(false)}>Avbryt</Button>
              <Button type="button" size="md" disabled={busy} className="!bg-terracotta" onClick={async () => {
                setBusy(true);
                try { await api.deleteBatch(v.id!); toast('Utlämningen är borttagen'); onSaved(); }
                catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte ta bort', 'err'); setBusy(false); setConfirmDel(false); }
              }}>Ja, ta bort</Button>
            </div>
          </div>
        ) : <Button type="button" variant="ghost" className="w-full !text-terracotta" onClick={() => setConfirmDel(true)}><Icon name="trash" className="h-4 w-4" />Ta bort utlämning</Button>)}
      </form>
    </Sheet>
  );
}
