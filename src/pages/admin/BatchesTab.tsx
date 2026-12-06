import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { daysUntil, daysUntilLabel, fmtDate, kr, lineTotal, pickupWindow, productLabel, shortDate } from '../../lib/format';
import type { ReportOrder } from '../../lib/reports';
import { Badge, Button, Empty, Segmented, Sheet, Spinner, cx, toast } from '../../components/ui';
import { Icon } from '../../components/icons';
import NewBatchSheet from '../../components/NewBatchSheet';
import OrdersTab from './OrdersTab';
import PackTab from './PackTab';
import Kassa from './Kassa';
import { BatchEditor, ProductsView } from './ManageTab';
import type { Batch, OrderWithItems, Product } from '../../types/database';

type Sub = 'orders' | 'pack' | 'products' | 'stats';

export function DateBadge({ date, active, size = 'md' }: { date: string; active?: boolean; size?: 'md' | 'lg' }) {
  const d = new Date(date + 'T12:00:00');
  return (
    <div className={cx('grid shrink-0 place-items-center rounded-xl text-center leading-none', size === 'lg' ? 'h-16 w-16' : 'h-14 w-14', active ? 'bg-forest text-white' : 'bg-sand text-ink')}>
      <div>
        <div className="text-[10px] font-semibold uppercase">{d.toLocaleDateString('sv-SE', { weekday: 'short' }).replace('.', '')}</div>
        <div className={cx('font-bold', size === 'lg' ? 'text-2xl' : 'text-xl')}>{d.getDate()}</div>
        <div className="text-[10px] font-semibold uppercase">{d.toLocaleDateString('sv-SE', { month: 'short' }).replace('.', '')}</div>
      </div>
    </div>
  );
}

/* =====================================================================
   LISTA
   ===================================================================== */
export default function BatchesTab({ batches, openId, initialSub, setOpenId, onSub, reload }: {
  batches: Batch[]; openId: string | null; initialSub?: string; setOpenId: (id: string | null) => void; onSub?: (s: string) => void; reload: (select?: string) => Promise<void>;
}) {
  const [orders, setOrders] = useState<ReportOrder[] | null>(null);
  const [when, setWhen] = useState<'upcoming' | 'past'>('upcoming');
  const [creating, setCreating] = useState(false);

  useEffect(() => { api.listAllOrders().then(setOrders).catch(() => setOrders([])); }, [batches, openId]);

  const pickups = batches.filter((b) => b.kind !== 'shop');
  const open = pickups.find((b) => b.id === openId);
  if (open) return <BatchDetail key={open.id} batch={open} batches={pickups} initialSub={initialSub} onSub={onSub} onBack={() => setOpenId(null)} reload={reload} />;

  const list = pickups
    .filter((b) => (when === 'upcoming' ? daysUntil(b.pickup_date) >= 0 : daysUntil(b.pickup_date) < 0))
    .sort((a, b) => (when === 'upcoming' ? 1 : -1) * (a.pickup_date + a.pickup_time).localeCompare(b.pickup_date + b.pickup_time));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={when} onChange={setWhen} options={[['upcoming', 'Kommande'], ['past', 'Tidigare']] as const} />
        <Button size="md" className="ml-auto" onClick={() => setCreating(true)}><Icon name="plus" className="h-4 w-4" strokeWidth={2.4} />Ny utlämning</Button>
      </div>
      {list.length === 0 && (when === 'upcoming'
        ? <Empty icon="calendar" title="Inga kommande utlämningar" text="Skapa nästa utlämning, så kan kunderna börja boka." />
        : <Empty icon="calendar" title="Inga tidigare utlämningar" />)}
      <div className="grid gap-3 md:grid-cols-2">
        {list.map((b) => {
          const os = (orders ?? []).filter((o) => o.batch_id === b.id);
          const sum = os.reduce((s, o) => s + o.total_amount, 0);
          const picked = os.filter((o) => o.pickup_status === 'picked_up').length;
          const unpaid = os.filter((o) => o.payment_status === 'unpaid').length;
          return (
            <button key={b.id} onClick={() => setOpenId(b.id)} className={cx('rounded-2xl border bg-white p-4 text-left shadow-soft transition hover:shadow-lifted', b.is_active ? 'border-forest/40' : 'border-line')}>
              <div className="flex items-start gap-3">
                <DateBadge date={b.pickup_date} active={b.is_active} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-serif text-lg font-semibold">{b.location}</span>
                  </div>
                  <div className="text-sm text-ink/60">Kl. {pickupWindow(b)} · {daysUntilLabel(b.pickup_date).toLowerCase()}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {b.is_active ? <Badge tone="green">● Öppen för bokning</Badge> : <Badge>Stängd</Badge>}
                    {unpaid > 0 && when === 'past' && <Badge tone="red">{unpaid} obetalda</Badge>}
                  </div>
                </div>
                <Icon name="arrow" className="mt-1 h-4 w-4 shrink-0 text-ink/35" />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-center">
                <div><div className="text-lg font-bold">{orders ? os.length : '–'}</div><div className="text-[11px] text-ink/50">bokningar</div></div>
                <div><div className="text-lg font-bold">{orders ? kr(sum) : '–'}</div><div className="text-[11px] text-ink/50">bokat</div></div>
                <div><div className="text-lg font-bold">{orders ? `${picked}/${os.length}` : '–'}</div><div className="text-[11px] text-ink/50">utlämnade</div></div>
              </div>
            </button>
          );
        })}
      </div>
      {creating && <NewBatchSheet batches={pickups} onClose={() => setCreating(false)} onCreated={async (b) => { setCreating(false); await reload(b.id); setOpenId(b.id); }} />}
    </div>
  );
}

/* =====================================================================
   DETALJ
   ===================================================================== */
function BatchDetail({ batch, batches, initialSub, onSub, onBack, reload }: { batch: Batch; batches: Batch[]; initialSub?: string; onSub?: (s: string) => void; onBack: () => void; reload: (select?: string) => Promise<void> }) {
  const [sub, setSub] = useState<Sub>((['orders', 'pack', 'products', 'stats'].includes(initialSub ?? '') ? initialSub : 'orders') as Sub);
  const barRef = useRef<HTMLDivElement>(null);
  const changeSub = (v: Sub) => {
    setSub(v); onSub?.(v);
    // Har man scrollat förbi flikraden: börja nya fliken högst upp under den
    const el = barRef.current;
    if (el) { const top = el.getBoundingClientRect().top + window.scrollY - (window.innerWidth >= 640 ? 121 : 64); if (window.scrollY > top) window.scrollTo({ top }); }
  };
  const [editing, setEditing] = useState(false);
  const [kassa, setKassa] = useState(false);
  const [menu, setMenu] = useState(initialSub === 'more');
  const [busy, setBusy] = useState('');
  const [counts, setCounts] = useState<{ remind: number; subs: number } | null>(null);

  useEffect(() => {
    void Promise.all([api.listOrders(batch.id), api.listSubscribers().catch(() => [])]).then(([os, ss]) => setCounts({
      remind: os.filter((o) => o.pickup_status === 'booked' && o.customer_email && !o.reminder_sent_at).length,
      subs: ss.filter((s) => !s.unsubscribed_at).length,
    }));
  }, [batch.id, menu]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try { await fn(); } catch (e) { toast(e instanceof Error ? e.message : 'Något gick fel', 'err'); }
    setBusy(''); setMenu(false); await reload(batch.id);
  };

  return (
    <div className="space-y-4">

      <div className="rounded-2xl border border-line bg-white p-4 shadow-soft">
        <div className="flex items-start gap-3.5">
          <DateBadge date={batch.pickup_date} active={batch.is_active} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="font-serif text-xl font-semibold leading-tight sm:text-2xl">{batch.location}</h1>
            <div className="text-sm text-ink/60"><span className="capitalize">{fmtDate(batch.pickup_date)}</span> · kl. {pickupWindow(batch)}</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {batch.is_active ? <Badge tone="green">● Öppen för bokning</Badge> : <Badge>Stängd för bokning</Badge>}
              <Badge tone="dark">{daysUntilLabel(batch.pickup_date)}</Badge>
              {batch.announced_at && <Badge tone="ochre">Utskick skickat</Badge>}
            </div>
          </div>
        </div>
        <div className="mt-3.5 grid grid-cols-3 gap-2">
          <Button size="md" variant={batch.is_active ? 'danger' : 'primary'} disabled={!!busy}
            onClick={() => act('open', async () => { await api.setBatchOpen(batch.id, !batch.is_active); toast(batch.is_active ? 'Bokningen är stängd' : 'Nu kan kunderna boka'); })}>
            {batch.is_active ? 'Stäng' : 'Öppna'}<span className="hidden sm:inline">&nbsp;bokning</span>
          </Button>
          <Button size="md" variant="secondary" onClick={() => setKassa(true)}><Icon name="cart" className="h-4 w-4" /><span className="hidden sm:inline">Sälj på plats</span><span className="sm:hidden">Kassa</span></Button>
          <Button size="md" variant="secondary" onClick={() => setMenu(true)}><Icon name="mail" className="h-4 w-4" />Mer</Button>
        </div>
      </div>

      {/* Fast flikrad: tillbaka + underflikar syns alltid när man scrollar */}
      <div ref={barRef} className="sticky top-16 z-20 -mx-4 bg-linen/90 px-4 py-2 backdrop-blur-md sm:top-[121px]">
        <div className="flex items-center gap-2">
          <button onClick={onBack} aria-label="Alla utlämningar" title="Alla utlämningar"
            className="grid h-[50px] w-11 shrink-0 place-items-center rounded-xl border border-line bg-white text-ink/70 shadow-sm active:scale-95"><Icon name="arrow" className="h-5 w-5 rotate-180" /></button>
          <Segmented value={sub} onChange={changeSub} className="min-w-0 flex-1"
            options={[['orders', 'Ordrar'], ['pack', 'Packa'], ['products', 'Sortiment'], ['stats', 'Statistik']] as const} />
        </div>
      </div>

      <div key={sub}>
        {sub === 'orders' && <OrdersTab batch={batch} />}
        {sub === 'pack' && <PackTab batch={batch} />}
        {sub === 'products' && <ProductsView batch={batch} batches={batches} />}
        {sub === 'stats' && <BatchStats batch={batch} batches={batches} />}
      </div>

      {menu && (
        <Sheet title="Mer för utlämningen" subtitle={`${batch.location} · ${shortDate(batch.pickup_date)}`} onClose={() => setMenu(false)}>
          <div className="space-y-2">
            <MenuRow icon="mail" title="Påminn kunderna" sub={counts ? (counts.remind ? `${counts.remind} som inte fått påminnelse än` : 'Alla har fått påminnelse') : '…'}
              disabled={!counts?.remind || !!busy} busy={busy === 'remind'}
              onClick={() => act('remind', async () => { const r = await api.notify('reminders', { batch_id: batch.id }); toast(`${r.sent} påminnelser skickade`); })} />
            <MenuRow icon="spark" title="Mejla prenumeranter" sub={!batch.is_active ? 'Öppna bokningen först' : counts ? `${counts.subs} prenumeranter${batch.announced_at ? ' · redan skickat en gång' : ''}` : '…'}
              disabled={!batch.is_active || !counts?.subs || !!busy} busy={busy === 'news'}
              onClick={() => act('news', async () => { const r = await api.notify('newsletter', { batch_id: batch.id }); toast(`Utskick skickat till ${r.sent} personer`); })} />
            <MenuRow icon="edit" title="Redigera utlämning" sub="Datum, tid, plats och titel" onClick={() => { setMenu(false); setEditing(true); }} />
          </div>
          <p className="mt-3 text-xs text-ink/50">Påminnelser kan också skickas automatiskt dagen före. Se Inställningar.</p>
        </Sheet>
      )}
      {editing && <BatchEditor initial={batch} current={batch} onClose={() => setEditing(false)} onSaved={async () => { setEditing(false); const exists = (await api.listBatches()).some((b) => b.id === batch.id); await reload(exists ? batch.id : undefined); if (!exists) onBack(); }} />}
      {kassa && <Kassa batch={batch} fullscreen onClose={() => setKassa(false)} />}
    </div>
  );
}

function MenuRow({ icon, title, sub, onClick, disabled, busy }: { icon: Parameters<typeof Icon>[0]['name']; title: string; sub: string; onClick: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white p-3.5 text-left transition hover:bg-linen disabled:opacity-45">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-soft text-forest"><Icon name={icon} /></span>
      <span className="min-w-0 flex-1"><span className="block font-semibold">{busy ? 'Skickar…' : title}</span><span className="block text-xs text-ink/55">{sub}</span></span>
      <Icon name="arrow" className="h-4 w-4 text-ink/35" />
    </button>
  );
}

/* =====================================================================
   STATISTIK FÖR EN UTLÄMNING
   ===================================================================== */
interface Row { name: string; booked: number; total: number; gross: number; prev: number | null; waiting: number }

export function BatchStats({ batch, batches }: { batch: Batch; batches: Batch[] }) {
  const [data, setData] = useState<{ orders: OrderWithItems[]; products: Product[]; prev: OrderWithItems[] | null; prevBatch: Batch | null; waiting: Record<string, number> } | null>(null);

  useEffect(() => {
    const prevBatch = batches.filter((b) => b.id !== batch.id && b.location === batch.location && b.pickup_date < batch.pickup_date)
      .sort((a, b) => b.pickup_date.localeCompare(a.pickup_date))[0] ?? null;
    void Promise.all([api.listOrders(batch.id), api.listProducts(batch.id), prevBatch ? api.listOrders(prevBatch.id) : Promise.resolve(null), api.listWaitlist().catch(() => [])])
      .then(([orders, products, prev, wl]) => {
        const waiting: Record<string, number> = {};
        wl.filter((w) => w.batch_id === batch.id).forEach((w) => (waiting[w.product_name] = (waiting[w.product_name] ?? 0) + 1));
        setData({ orders, products, prev, prevBatch, waiting });
      });
  }, [batch.id, batches]);

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const qty = (os: OrderWithItems[]) => { const m = new Map<string, { q: number; g: number }>(); os.forEach((o) => o.items.forEach((i) => { const x = m.get(i.product_name) ?? { q: 0, g: 0 }; x.q += i.quantity; x.g += lineTotal(i); m.set(i.product_name, x); })); return m; };
    const now = qty(data.orders); const before = data.prev ? qty(data.prev) : null;
    const names = new Set([...data.products.map((p) => p.name), ...now.keys()]);
    return [...names].map((name) => {
      const p = data.products.find((x) => x.name === name);
      return { name, booked: now.get(name)?.q ?? 0, total: p?.stock_total ?? now.get(name)?.q ?? 0, gross: now.get(name)?.g ?? 0, prev: before ? before.get(name)?.q ?? 0 : null, waiting: data.waiting[name] ?? 0 };
    }).sort((a, b) => b.gross - a.gross || b.booked - a.booked);
  }, [data]);

  if (!data) return <Spinner />;
  const gross = data.orders.reduce((s, o) => s + o.items.reduce((t, i) => t + lineTotal(i), 0), 0);
  const prevGross = data.prev ? data.prev.reduce((s, o) => s + o.items.reduce((t, i) => t + lineTotal(i), 0), 0) : null;
  const units = rows.reduce((s, r) => s + r.booked, 0);
  const cap = rows.reduce((s, r) => s + r.total, 0);
  const delta = prevGross ? Math.round(((gross - prevGross) / prevGross) * 100) : null;
  const soldOut = rows.filter((r) => r.total > 0 && r.booked >= r.total);
  const slow = rows.filter((r) => r.total > 0 && r.booked / r.total < 0.3);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl bg-forest p-4 text-white shadow-soft">
          <div className="text-xs text-white/70">Bokat värde</div><div className="mt-1 text-2xl font-bold">{kr(gross)}</div>
          <div className="text-xs text-white/70">{delta === null ? 'Ingen tidigare här' : <><b className={delta >= 0 ? 'text-emerald-300' : 'text-[#F5B8AC]'}>{delta >= 0 ? '▲' : '▼'} {Math.abs(delta)} %</b> mot förra gången</>}</div>
        </div>
        <Stat label="Bokningar" value={String(data.orders.length)} sub={data.orders.length ? `Snitt ${kr(gross / data.orders.length)}` : '–'} />
        <Stat label="Sålda förpackningar" value={`${units} st`} sub={cap ? `${Math.round((units / cap) * 100)} % av lagret` : '–'} />
        <Stat label="Slutsålt" value={String(soldOut.length)} sub={slow.length ? `${slow.length} sålde under 30 %` : 'Inga trögsålda'} />
      </div>

      <section className="rounded-2xl border border-line bg-white p-4 shadow-soft sm:p-5">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="font-serif text-lg font-semibold">Produkter</h3>
          {data.prevBatch && <span className="text-xs text-ink/50">Jämfört med {shortDate(data.prevBatch.pickup_date)}</span>}
        </div>
        {rows.length === 0 ? <p className="py-6 text-center text-sm text-ink/50">Inga produkter eller bokningar än.</p> : (
          <div className="space-y-3">
            {rows.map((r) => {
              const pct = r.total ? Math.min(100, Math.round((r.booked / r.total) * 100)) : 0;
              const d = r.prev === null ? null : r.booked - r.prev;
              return (
                <div key={r.name}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium">{productLabel({ name: r.name, category: '' }).title}</span>
                    <span className="shrink-0 tabular-nums">
                      {d !== null && d !== 0 && <span className={cx('mr-2 text-xs font-bold', d > 0 ? 'text-forest' : 'text-terracotta')}>{d > 0 ? '+' : ''}{d}</span>}
                      <b>{r.booked}</b><span className="text-ink/45">/{r.total}</span><span className="ml-2 text-ink/60">{kr(r.gross)}</span>
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-sand"><div className={cx('h-full rounded-full', pct >= 100 ? 'bg-terracotta' : pct < 30 ? 'bg-ochre' : 'bg-forest')} style={{ width: `${pct}%` }} /></div>
                    <span className="w-9 text-right text-[11px] font-semibold text-ink/50">{pct} %</span>
                  </div>
                  {r.waiting > 0 && <div className="mt-0.5 text-[11px] font-semibold text-honey">👋 {r.waiting} på väntelistan – efterfrågan fanns för fler</div>}
                </div>
              );
            })}
          </div>
        )}
      </section>
      <p className="text-xs text-ink/50">Röd stapel = slutsålt (ta in mer nästa gång). Gul = sålde under 30 % (ta in mindre).</p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 shadow-soft">
      <div className="text-xs font-medium text-ink/55">{label}</div>
      <div className="mt-1 text-xl font-bold sm:text-2xl">{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-ink/50">{sub}</div>}
    </div>
  );
}
