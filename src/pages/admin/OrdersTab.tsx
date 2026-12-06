import { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../../lib/api';
import { fmtDate, kr, lineTotal, pickupWindow, vatIncluded } from '../../lib/format';
import { buildSwishPayload, swishNumber } from '../../lib/swish';
import { Badge, Button, Empty, Field, Segmented, Sheet, Spinner, cx, inputCls, toast } from '../../components/ui';
import { Icon, type IconName } from '../../components/icons';
import Logo from '../../components/Logo';
import type { Batch, OrderItem, OrderWithItems, PaymentMethod } from '../../types/database';

type Filter = 'all' | 'unpaid' | 'notpicked' | 'done';
type Modal = { kind: 'handout' | 'swish' | 'sms' | 'receipt' | 'edit' | 'delete'; order: OrderWithItems } | null;

const METHOD: Record<PaymentMethod, string> = { swish: 'Swish', cash: 'Kontant', invoice: 'Faktura' };
const isDone = (o: OrderWithItems) => o.payment_status === 'paid' && o.pickup_status === 'picked_up';

/* ---------- KPI ---------- */
function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'forest' | 'terracotta' }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 shadow-soft">
      <div className={cx('text-xs font-medium', tone === 'forest' ? 'text-forest' : tone === 'terracotta' ? 'text-terracotta' : 'text-ink/55')}>{label}</div>
      <div className={cx('mt-1 text-xl font-bold sm:text-2xl', tone === 'forest' && 'text-forest', tone === 'terracotta' && 'text-terracotta')}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink/50">{sub}</div>}
    </div>
  );
}

export default function OrdersTab({ batch }: { batch: Batch }) {
  const [orders, setOrders] = useState<OrderWithItems[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState<Modal>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const toggleSel = (id: string) => setSel((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const stopSelecting = () => { setSelecting(false); setSel(new Set()); setBulkConfirm(false); };
  async function deleteSelected() {
    setBulkBusy(true);
    let ok = 0;
    for (const id of sel) { try { await api.deleteOrder(id); ok++; } catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte ta bort', 'err'); break; } }
    if (ok) toast(`${ok} ${ok === 1 ? 'order borttagen' : 'ordrar borttagna'} · varorna är tillbaka i lagret`);
    setBulkBusy(false); stopSelecting(); void load();
  }

  const load = useCallback(async () => setOrders(await api.listOrders(batch.id)), [batch.id]);
  useEffect(() => { setOrders(null); void load(); }, [load]);

  const patch = async (o: OrderWithItems, p: Partial<OrderWithItems>, msg?: string) => {
    setOrders((cur) => cur?.map((x) => (x.id === o.id ? { ...x, ...p } : x)) ?? null);
    try { await api.updateOrder(o.id, p); if (msg) toast(msg); }
    catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte spara', 'err'); void load(); }
  };

  const stats = useMemo(() => {
    const list = orders ?? [];
    const sum = (f: (o: OrderWithItems) => boolean) => list.filter(f).reduce((s, o) => s + o.total_amount, 0);
    return {
      total: sum(() => true), paid: sum((o) => o.payment_status === 'paid'), unpaid: sum((o) => o.payment_status === 'unpaid'),
      paidN: list.filter((o) => o.payment_status === 'paid').length, unpaidN: list.filter((o) => o.payment_status === 'unpaid').length,
      picked: list.filter((o) => o.pickup_status === 'picked_up').length, notPicked: list.filter((o) => o.pickup_status === 'booked').length,
      done: list.filter(isDone).length, n: list.length,
    };
  }, [orders]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase().replace('#', '');
    return (orders ?? [])
      .filter((o) => {
        if (filter === 'unpaid' && o.payment_status === 'paid') return false;
        if (filter === 'notpicked' && o.pickup_status === 'picked_up') return false;
        if (filter === 'done' && !isDone(o)) return false;
        return !s || o.customer_name.toLowerCase().includes(s) || String(o.order_number).includes(s) || o.customer_phone.replace(/\D/g, '').includes(s.replace(/\D/g, '') || '§');
      })
      .sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || a.order_number - b.order_number);
  }, [orders, filter, q]);

  if (!orders) return <Spinner />;
  const pct = stats.n ? Math.round((stats.picked / stats.n) * 100) : 0;

  const filters: [Filter, string][] = [
    ['all', `Alla (${stats.n})`], ['unpaid', `Obetalda (${stats.unpaidN})`],
    ['notpicked', `Ej hämtade (${stats.notPicked})`], ['done', `Klara (${stats.done})`],
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Totalt bokat" value={kr(stats.total)} sub={`${stats.n} bokningar`} />
        <Stat label="Betalt" value={kr(stats.paid)} sub={`${stats.paidN} st betalda`} tone="forest" />
        <Stat label="Obetalt" value={kr(stats.unpaid)} sub={`${stats.unpaidN} st väntar`} tone="terracotta" />
        <div className="rounded-2xl border border-line bg-white p-4 shadow-soft">
          <div className="text-xs font-medium text-ink/55">Utlämnat</div>
          <div className="mt-1 text-xl font-bold sm:text-2xl">{stats.picked}<span className="text-ink/35"> / {stats.n}</span></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sand"><div className="h-full rounded-full bg-forest transition-all" style={{ width: `${pct}%` }} /></div>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Icon name="search" className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" />
          <input className={inputCls + ' pl-10'} placeholder="Sök namn, ordernummer eller mobil…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {filters.map(([f, l]) => (
            <button key={f} onClick={() => setFilter(f)}
              className={cx('min-h-[44px] whitespace-nowrap rounded-xl border px-3.5 text-sm font-semibold transition',
                filter === f ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink/70 hover:border-ink/30')}>{l}</button>
          ))}
          <button onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
            className={cx('flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 text-sm font-semibold transition',
              selecting ? 'border-terracotta/40 bg-terracotta-soft text-terracotta' : 'border-line bg-white text-ink/70 hover:border-ink/30')}>
            <Icon name={selecting ? 'x' : 'check'} className="h-4 w-4" />{selecting ? 'Avbryt' : 'Välj'}
          </button>
        </div>
      </div>

      {shown.length === 0 ? <Empty icon="clipboard" title="Inga bokningar här" text="Inga bokningar matchar sökningen eller filtret." /> : (
        <div className="grid gap-3.5 lg:grid-cols-2">
          {shown.map((o) => <OrderCard key={o.id} o={o} patch={patch} open={(kind) => setModal({ kind, order: o })} selecting={selecting} selected={sel.has(o.id)} onSelect={() => toggleSel(o.id)} />)}
        </div>
      )}

      {modal?.kind === 'handout' && <HandoutSheet order={modal.order} onClose={() => setModal(null)} onDone={() => { setModal(null); void load(); }} />}
      {modal?.kind === 'swish' && <SwishSheet order={modal.order} onClose={() => setModal(null)} onPaid={() => { void patch(modal.order, { payment_status: 'paid', payment_method: 'swish' }, `#${modal.order.order_number} markerad som betald`); setModal(null); }} />}
      {modal?.kind === 'sms' && <SmsSheet order={modal.order} batch={batch} onClose={() => setModal(null)} />}
      {modal?.kind === 'receipt' && <ReceiptSheet order={modal.order} onClose={() => setModal(null)} onSent={(at) => { setOrders((c) => c?.map((x) => (x.id === modal.order.id ? { ...x, receipt_sent_at: at } : x)) ?? null); setModal(null); }} />}
      {modal?.kind === 'delete' && <DeleteSheet order={modal.order} onClose={() => setModal(null)} onDeleted={() => { setModal(null); void load(); }} />}
      {selecting && (
        <div className="no-print fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 px-3 sm:bottom-6">
          <div className="fade-in mx-auto max-w-2xl rounded-2xl bg-ink p-3 text-white shadow-lifted">
            {!bulkConfirm ? (
              <div className="flex items-center gap-2">
                <div className="flex-1 pl-1 text-sm"><b>{sel.size}</b> valda</div>
                <button onClick={() => setSel(sel.size === shown.length ? new Set() : new Set(shown.map((o) => o.id)))} className="min-h-[44px] rounded-xl px-3 text-sm font-semibold text-white/75 hover:bg-white/10">
                  {sel.size === shown.length && shown.length ? 'Avmarkera alla' : `Markera alla (${shown.length})`}
                </button>
                <Button size="md" disabled={!sel.size} onClick={() => setBulkConfirm(true)} className="!bg-terracotta hover:!bg-terracotta/90"><Icon name="trash" className="h-4 w-4" />Ta bort</Button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="px-1 text-sm"><b>Ta bort {sel.size} {sel.size === 1 ? 'order' : 'ordrar'}?</b> <span className="text-white/70">Varorna läggs tillbaka i lagret. Det går inte att ångra.</span></p>
                <div className="grid grid-cols-2 gap-2">
                  <Button size="md" variant="secondary" onClick={() => setBulkConfirm(false)}>Avbryt</Button>
                  <Button size="md" disabled={bulkBusy} onClick={deleteSelected} className="!bg-terracotta hover:!bg-terracotta/90">{bulkBusy ? 'Tar bort…' : 'Ja, ta bort'}</Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {modal?.kind === 'edit' && <EditSheet order={modal.order} onClose={() => setModal(null)} onSaved={() => { setModal(null); void load(); }} />}
    </div>
  );
}

/* ---------- Orderkort ---------- */
function OrderCard({ o, patch, open, selecting, selected, onSelect }: {
  o: OrderWithItems; selecting: boolean; selected: boolean; onSelect: () => void;
  patch: (o: OrderWithItems, p: Partial<OrderWithItems>, msg?: string) => void;
  open: (k: NonNullable<Modal>['kind']) => void;
}) {
  const paid = o.payment_status === 'paid';
  const picked = o.pickup_status === 'picked_up';
  const done = paid && picked;
  const kassa = !o.customer_email;
  const actions: [IconName, string, () => void][] = [
    ['qr', 'Swish-QR', () => open('swish')],
    ['chat', 'Påminn', () => open('sms')],
    ['receipt', 'Kvitto', () => open('receipt')],
    ['edit', 'Ändra', () => open('edit')],
    ['trash', 'Ta bort', () => open('delete')],
  ];

  return (
    <article className={cx('relative flex flex-col overflow-hidden rounded-2xl border bg-white shadow-soft transition',
      selected ? 'border-terracotta ring-4 ring-terracotta/15' : 'border-line', done && !selecting && 'opacity-75')}>
      {selecting && (
        <button onClick={onSelect} aria-label={selected ? 'Avmarkera' : 'Markera'} className="absolute inset-0 z-10 flex items-start justify-start bg-white/40 p-[18px]">
          <span className={cx('grid h-11 w-11 place-items-center rounded-xl border-2 shadow-sm transition', selected ? 'border-terracotta bg-terracotta text-white' : 'border-line bg-white text-transparent')}>
            <Icon name="check" className="h-5 w-5" strokeWidth={3} />
          </span>
        </button>
      )}
      <div className="flex gap-3 p-4 pb-3">
        <div className={cx('grid h-12 w-12 shrink-0 place-items-center rounded-xl text-sm font-bold', done ? 'bg-forest-soft text-forest' : 'bg-sand text-ink')}>
          {done ? <Icon name="check" strokeWidth={2.6} /> : `#${o.order_number}`}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate font-serif text-lg font-semibold leading-tight">{o.customer_name}</h3>
            {done && <span className="text-xs font-bold text-ink/40">#{o.order_number}</span>}
            {kassa && <Badge tone="dark">Kassa</Badge>}
            {o.receipt_sent_at && <Badge tone="green">Kvitto ✓</Badge>}
          </div>
          {o.customer_phone && <a href={`tel:${o.customer_phone}`} className="text-xs text-ink/55 hover:underline">{o.customer_phone}</a>}
          <p className="mt-1.5 text-[13px] leading-snug text-ink/75">
            {o.items.map((i) => `${i.quantity}× ${i.product_name.replace(/\s+ca\s.*$/i, '')}`).join(' · ')}
          </p>
          {o.notes && !kassa && <div className="mt-2 rounded-lg border border-line/80 bg-linen px-3 py-1.5 text-xs italic text-ink/75">”{o.notes}”</div>}
        </div>
        <div className="shrink-0 text-right">
          <div className="text-lg font-bold">{kr(o.total_amount)}</div>
          <div className="text-[11px] text-ink/45">{paid ? METHOD[o.payment_method] : 'Ej betald'}</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 px-4">
        <button onClick={() => patch(o, { payment_status: paid ? 'unpaid' : 'paid' }, paid ? `#${o.order_number} ändrad till obetald` : `#${o.order_number} markerad som betald`)}
          className={cx('flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-sm font-bold transition active:scale-[0.98]',
            paid ? 'bg-forest text-white' : 'border border-terracotta/25 bg-terracotta-soft text-terracotta')}>
          {paid ? '✓ Betald' : '● Obetald'}
        </button>
        <button onClick={() => patch(o, { pickup_status: picked ? 'booked' : 'picked_up' }, picked ? `#${o.order_number} ändrad till ej hämtad` : `#${o.order_number} utlämnad`)}
          className={cx('flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-sm font-bold transition active:scale-[0.98]',
            picked ? 'border border-forest/25 bg-forest-soft text-forest' : 'border border-line bg-sand text-ink/75')}>
          {picked ? '✓ Utlämnad' : '○ Ej hämtad'}
        </button>
      </div>

      {!done && (
        <div className="px-4 pt-2">
          <Button size="md" variant="dark" className="w-full" onClick={() => open('handout')}>
            <Icon name="hand" className="h-[18px] w-[18px]" /> Lämna ut #{o.order_number}
          </Button>
        </div>
      )}

      <div className="mt-3 grid grid-cols-5 border-t border-line">
        {actions.map(([ic, l, fn], i) => (
          <button key={l} onClick={fn} className={cx('flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition hover:bg-linen', ic === 'trash' ? 'text-terracotta/80 hover:text-terracotta' : 'text-ink/65 hover:text-ink', i > 0 && 'border-l border-line')}>
            <Icon name={ic} className="h-[18px] w-[18px]" />{l}
          </button>
        ))}
      </div>
    </article>
  );
}

/* ---------- Utlämningsläge ---------- */
function HandoutSheet({ order, onClose, onDone }: { order: OrderWithItems; onClose: () => void; onDone: () => void }) {
  const alreadyPaid = order.payment_status === 'paid';
  const [method, setMethod] = useState<PaymentMethod>(order.payment_method === 'invoice' ? 'invoice' : order.payment_method);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [sendRcpt, setSendRcpt] = useState(!!order.customer_email && !order.receipt_sent_at);
  const [busy, setBusy] = useState(false);
  const picked = order.items.filter((i) => checked[i.id]).length;

  async function finish() {
    setBusy(true);
    try {
      const paid = alreadyPaid || method !== 'invoice';
      await api.updateOrder(order.id, { pickup_status: 'picked_up', payment_status: paid ? 'paid' : 'unpaid', payment_method: alreadyPaid ? order.payment_method : method });
      if (sendRcpt) {
        try { await api.sendReceipt(order.id); toast(`#${order.order_number} utlämnad · kvitto skickat`); }
        catch { toast(`#${order.order_number} utlämnad, men kvittot kunde inte skickas`, 'warn'); }
      } else toast(`#${order.order_number} utlämnad`);
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte spara', 'err'); }
    finally { setBusy(false); }
  }

  return (
    <Sheet title={order.customer_name} subtitle={<>Order #{order.order_number}{order.customer_phone && ` · ${order.customer_phone}`}</>} onClose={onClose}>
      <div className="space-y-5">
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink/50">1 · Plocka ihop</h3>
            <span className="text-xs font-semibold text-ink/50">{picked}/{order.items.length}</span>
          </div>
          <div className="space-y-1.5">
            {order.items.map((i) => (
              <button key={i.id} onClick={() => setChecked((c) => ({ ...c, [i.id]: !c[i.id] }))}
                className={cx('flex min-h-[52px] w-full items-center gap-3 rounded-xl border px-3 text-left transition',
                  checked[i.id] ? 'border-forest/25 bg-forest-soft' : 'border-line bg-white hover:bg-linen')}>
                <span className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 transition',
                  checked[i.id] ? 'border-forest bg-forest text-white' : 'border-line bg-white text-transparent')}><Icon name="check" className="h-4 w-4" strokeWidth={3} /></span>
                <span className={cx('flex-1 text-sm font-medium', checked[i.id] && 'text-ink/45 line-through')}>{i.product_name}</span>
                <span className="text-lg font-bold tabular-nums">{i.quantity}</span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink/50">2 · Betalning</h3>
          {alreadyPaid ? (
            <div className="flex items-center gap-2 rounded-xl border border-forest/20 bg-forest-soft px-4 py-3 text-sm font-semibold text-forest">
              <Icon name="check" className="h-4 w-4" strokeWidth={2.6} /> Redan betald ({METHOD[order.payment_method]}) · {kr(order.total_amount)}
            </div>
          ) : (
            <>
              <Segmented value={method} onChange={setMethod} className="w-full"
                options={[['swish', <><Icon name="qr" className="h-4 w-4" />Swish</>], ['cash', <><Icon name="cash" className="h-4 w-4" />Kontant</>], ['invoice', 'Faktura']] as const} />
              {method === 'swish' && (
                <div className="mt-3 flex items-center gap-4 rounded-2xl border border-line bg-linen p-3">
                  <div className="rounded-xl bg-white p-2 shadow-sm"><QRCodeSVG value={buildSwishPayload(order.total_amount, `Varmanshult ${order.order_number}`)} size={120} fgColor="#232322" /></div>
                  <div className="min-w-0 text-sm">
                    <div className="text-2xl font-bold text-forest">{kr(order.total_amount)}</div>
                    <div className="text-ink/60">Kunden skannar med Swish-appen</div>
                    <div className="mt-1 text-xs text-ink/45">Meddelande: Varmanshult {order.order_number}</div>
                  </div>
                </div>
              )}
              {method === 'cash' && <div className="mt-3 rounded-xl border border-line bg-linen px-4 py-3 text-sm">Ta emot <b className="text-lg">{kr(order.total_amount)}</b> kontant.</div>}
              {method === 'invoice' && <div className="mt-3 rounded-xl border border-honey/25 bg-honey-soft px-4 py-3 text-sm text-honey">Ordern lämnas ut men står kvar som obetald tills fakturan är betald.</div>}
            </>
          )}
        </section>

        {order.customer_email && (
          <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-line px-3.5 text-sm">
            <input type="checkbox" checked={sendRcpt} onChange={(e) => setSendRcpt(e.target.checked)} className="h-5 w-5 accent-[#3B5240]" />
            <span className="flex-1">Skicka kvitto till <b>{order.customer_email}</b></span>
          </label>
        )}

        <Button className="w-full" disabled={busy} onClick={finish}>
          {busy ? 'Sparar…' : <><Icon name="check" className="h-5 w-5" strokeWidth={2.6} /> {alreadyPaid || method === 'invoice' ? 'Lämna ut' : 'Betald – lämna ut'}</>}
        </Button>
      </div>
    </Sheet>
  );
}

/* ---------- Swish ---------- */
function SwishSheet({ order, onClose, onPaid }: { order: OrderWithItems; onClose: () => void; onPaid: () => void }) {
  return (
    <Sheet title="Swish-betalning" subtitle="Visa för kunden för snabb skanning" onClose={onClose}>
      <div className="text-center">
        <div className="mx-auto w-fit rounded-3xl border-2 border-line bg-white p-4 shadow-soft">
          <QRCodeSVG value={buildSwishPayload(order.total_amount, `Varmanshult ${order.order_number}`)} size={Math.min(240, window.innerWidth - 120)} fgColor="#232322" />
        </div>
        <div className="mt-4 space-y-1.5 rounded-2xl border border-line bg-linen p-4 text-sm">
          <div className="flex justify-between"><span className="text-ink/55">Swish-nummer</span><b>{swishNumber}</b></div>
          <div className="flex justify-between"><span className="text-ink/55">Belopp</span><b className="text-lg text-forest">{kr(order.total_amount)}</b></div>
          <div className="flex justify-between"><span className="text-ink/55">Meddelande</span><b>Varmanshult {order.order_number}</b></div>
        </div>
        {order.payment_status === 'paid'
          ? <div className="mt-4 rounded-xl bg-forest-soft py-3 text-sm font-semibold text-forest">Redan markerad som betald ✓</div>
          : <Button className="mt-4 w-full" onClick={onPaid}><Icon name="check" className="h-5 w-5" strokeWidth={2.6} /> Betalning mottagen</Button>}
      </div>
    </Sheet>
  );
}

/* ---------- Påminnelse-SMS ---------- */
function SmsSheet({ order, batch, onClose }: { order: OrderWithItems; batch: Batch; onClose: () => void }) {
  const first = order.customer_name.split(' ')[0];
  const [text, setText] = useState(
    `Hej ${first}! Påminnelse om din bokning #${order.order_number} från Värmanshult Gård. Utlämning ${fmtDate(batch.pickup_date)} kl ${pickupWindow(batch)} på ${batch.location}. Totalt ${kr(order.total_amount)}. Swisha gärna till ${swishNumber} (märk ${order.order_number}) eller betala på plats. Varmt välkommen!`,
  );
  const href = `sms:${order.customer_phone.replace(/[^0-9+]/g, '')}?body=${encodeURIComponent(text)}`;
  return (
    <Sheet title="Skicka påminnelse" subtitle={<>Till <b>{order.customer_name}</b> · {order.customer_phone || 'inget nummer'}</>} onClose={onClose}>
      <textarea rows={6} className={inputCls + ' py-3 leading-relaxed'} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-1 text-right text-[11px] text-ink/45">{text.length} tecken</div>
      <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
        <Button variant="secondary" onClick={async () => { try { await navigator.clipboard.writeText(text); toast('SMS-text kopierad'); } catch { toast('Kunde inte kopiera', 'warn'); } }}>Kopiera text</Button>
        <a href={href}><Button className="w-full" disabled={!order.customer_phone}>Öppna i SMS-appen <Icon name="arrow" className="h-4 w-4" /></Button></a>
      </div>
    </Sheet>
  );
}

/* ---------- Kvitto ---------- */
function ReceiptSheet({ order, onClose, onSent }: { order: OrderWithItems; onClose: () => void; onSent: (at: string) => void }) {
  const [busy, setBusy] = useState(false);
  const total = order.items.reduce((s, i) => s + lineTotal(i), 0);
  const vat = new Map<number, number>();
  order.items.forEach((i) => vat.set(i.vat_rate, (vat.get(i.vat_rate) ?? 0) + vatIncluded(lineTotal(i), i.vat_rate)));
  const vatSum = [...vat.values()].reduce((a, b) => a + b, 0);
  const n2 = (n: number) => n.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kr';

  async function send() {
    setBusy(true);
    try { const at = await api.sendReceipt(order.id); toast(`Kvitto skickat till ${order.customer_email}`); onSent(at); }
    catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte skicka', 'err'); }
    finally { setBusy(false); }
  }

  return (
    <Sheet title="Digitalt kvitto" onClose={onClose} wide>
      <div id="receipt-printable" className="rounded-2xl border border-line bg-linen/60 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4 border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <Logo className="h-14 w-14 shrink-0" />
            <div>
              <div className="font-serif text-lg font-bold leading-tight">Värmanshult Gård</div>
              <div className="text-xs text-ink/60">Gårdsbutik · Vislanda</div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-ink/50">Kvitto</div>
            <div className="font-bold">#{order.order_number}</div>
            <div className="whitespace-nowrap text-xs text-ink/60">{new Date().toISOString().slice(0, 10)}</div>
          </div>
        </div>
        <div className="flex flex-wrap justify-between gap-3 border-b border-line py-3.5 text-xs">
          <div>
            <div className="mb-0.5 font-semibold uppercase tracking-wider text-ink/50">Kund</div>
            <div className="text-sm font-semibold">{order.customer_name}</div>
            <div className="text-ink/65">{[order.customer_email, order.customer_phone].filter(Boolean).join(' · ')}</div>
          </div>
          <div className="text-right">
            <div className="mb-0.5 font-semibold uppercase tracking-wider text-ink/50">Status</div>
            <div className={cx('text-sm font-semibold', order.payment_status === 'paid' ? 'text-forest' : 'text-terracotta')}>
              {order.payment_status === 'paid' ? `Betald (${METHOD[order.payment_method]})` : 'Obetald'}
            </div>
          </div>
        </div>
        <div className="space-y-2 border-b border-line py-4">
          <div className="grid grid-cols-12 text-[11px] font-semibold uppercase tracking-wider text-ink/45">
            <div className="col-span-7">Vara</div><div className="col-span-2 text-right">Moms</div><div className="col-span-3 text-right">Belopp</div>
          </div>
          {order.items.map((i) => (
            <div key={i.id} className="grid grid-cols-12 items-baseline text-sm">
              <div className="col-span-7 pr-2 font-medium">{i.quantity} × {i.product_name}{i.actual_weight ? ` (${i.actual_weight} kg)` : ''}</div>
              <div className="col-span-2 text-right text-ink/55">{i.vat_rate} %</div>
              <div className="col-span-3 text-right font-semibold">{kr(lineTotal(i))}</div>
            </div>
          ))}
        </div>
        <div className="space-y-1.5 pt-4 text-xs">
          <div className="flex justify-between text-ink/65"><span>Netto (exkl. moms)</span><span>{n2(total - vatSum)}</span></div>
          {[...vat.entries()].sort().map(([r, a]) => (
            <div key={r} className="flex justify-between text-ink/65"><span>{r === 12 ? 'Livsmedelsmoms' : 'Moms'} {r} %</span><span>{n2(a)}</span></div>
          ))}
          <div className="mt-2 flex items-baseline justify-between border-t border-line pt-2.5 text-base font-bold"><span>Totalt inkl. moms</span><span className="text-lg">{kr(total)}</span></div>
        </div>
        <div className="mt-5 border-t border-line/60 pt-3 text-center text-[11px] text-ink/50">Tack för att du handlar från Värmanshult Gård!</div>
      </div>
      <div className="no-print mt-4 grid gap-2.5 sm:grid-cols-[1fr_auto]">
        <Button disabled={busy || !order.customer_email} onClick={send}>
          <Icon name="mail" className="h-4 w-4" /> {busy ? 'Skickar…' : order.receipt_sent_at ? 'Skicka kvitto igen' : 'Skicka kvitto till kund'}
        </Button>
        <Button variant="secondary" onClick={() => window.print()}><Icon name="print" className="h-4 w-4" /> Skriv ut / PDF</Button>
      </div>
      {!order.customer_email && <p className="no-print mt-2 text-center text-xs text-ink/50">Kassaköp utan e-post: skriv ut eller visa kvittot på skärmen.</p>}
    </Sheet>
  );
}

/* ---------- Ändra pris/vikt ---------- */
function EditSheet({ order, onClose, onSaved }: { order: OrderWithItems; onClose: () => void; onSaved: () => void }) {
  const [items, setItems] = useState<OrderItem[]>(order.items);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const del = async () => {
    setBusy(true);
    try { await api.deleteOrder(order.id); toast(`Order #${order.order_number} borttagen · varorna är tillbaka i lagret`); onSaved(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte ta bort', 'err'); setBusy(false); }
  };
  const set = (id: string, p: Partial<OrderItem>) => setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...p } : i)));
  const total = items.reduce((s, i) => s + lineTotal(i), 0);
  return (
    <Sheet title={`Ändra order #${order.order_number}`} subtitle="Justera antal, pris eller vikt – eller ta bort ordern" onClose={onClose}>
      <div className="space-y-3">
        {items.map((i) => (
          <div key={i.id} className="rounded-2xl border border-line p-3">
            <div className="mb-2 text-sm font-semibold">{i.product_name}</div>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Antal"><input type="number" min={1} inputMode="numeric" className={inputCls} value={i.quantity} onChange={(e) => set(i.id, { quantity: Math.max(1, Number(e.target.value)) })} /></Field>
              <Field label="Pris (kr)"><input type="number" min={0} step="0.01" inputMode="decimal" className={inputCls} value={i.unit_price} onChange={(e) => set(i.id, { unit_price: Number(e.target.value) })} /></Field>
              <Field label="Vikt (kg)"><input type="number" min={0} step="0.001" inputMode="decimal" className={inputCls} placeholder="–" value={i.actual_weight ?? ''} onChange={(e) => set(i.id, { actual_weight: e.target.value ? Number(e.target.value) : null })} /></Field>
            </div>
          </div>
        ))}
        <p className="text-xs text-ink/55">Anger du vikt räknas raden som pris × vikt (kr/kg), annars pris × antal.</p>
        <div className="flex justify-between rounded-xl bg-linen px-4 py-3 font-bold"><span>Nytt totalbelopp</span><span className="text-lg">{kr(total)}</span></div>
        <Button className="w-full" disabled={busy} onClick={async () => {
          setBusy(true);
          try { await api.updateItems(order.id, items); toast('Ordern uppdaterad'); onSaved(); }
          catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte spara', 'err'); setBusy(false); }
        }}>{busy ? 'Sparar…' : 'Spara ändringar'}</Button>

        <div className="border-t border-line pt-4">
          {!confirmDel ? (
            <Button variant="danger" className="w-full" disabled={busy} onClick={() => setConfirmDel(true)}>
              <Icon name="trash" className="h-4 w-4" /> Ta bort order
            </Button>
          ) : (
            <div className="fade-in rounded-2xl border border-terracotta/25 bg-terracotta-soft p-4">
              <p className="text-sm font-semibold text-terracotta">Ta bort order #{order.order_number} för {order.customer_name}?</p>
              <p className="mt-1 text-xs text-terracotta/80">Varorna läggs tillbaka i lagret. Det går inte att ångra.</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant="secondary" size="md" onClick={() => setConfirmDel(false)}>Avbryt</Button>
                <Button size="md" disabled={busy} className="!bg-terracotta hover:!bg-terracotta/90" onClick={del}>{busy ? 'Tar bort…' : 'Ja, ta bort'}</Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/* ---------- Ta bort en order ---------- */
function DeleteSheet({ order, onClose, onDeleted }: { order: OrderWithItems; onClose: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title={`Ta bort order #${order.order_number}?`} subtitle={`${order.customer_name} · ${kr(order.total_amount)}`} onClose={onClose}>
      <div className="space-y-4">
        <ul className="space-y-1 rounded-2xl border border-line bg-linen p-4 text-sm">
          {order.items.map((i) => <li key={i.id} className="flex justify-between gap-3"><span>{i.quantity} × {i.product_name}</span><span className="text-ink/60">{kr(lineTotal(i))}</span></li>)}
        </ul>
        <p className="text-sm text-ink/65">Varorna läggs tillbaka i lagret så att andra kan boka dem. Det går inte att ångra.</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose}>Avbryt</Button>
          <Button disabled={busy} className="!bg-terracotta hover:!bg-terracotta/90" onClick={async () => {
            setBusy(true);
            try { await api.deleteOrder(order.id); toast(`Order #${order.order_number} borttagen`); onDeleted(); }
            catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte ta bort', 'err'); setBusy(false); }
          }}><Icon name="trash" className="h-4 w-4" />{busy ? 'Tar bort…' : 'Ja, ta bort'}</Button>
        </div>
      </div>
    </Sheet>
  );
}
