import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { daysUntil, daysUntilLabel, kr, pickupWindow, productLabel } from '../../lib/format';
import { DEFAULT_SETTINGS, summarize, type BookkeepingSettings, type ReportOrder } from '../../lib/reports';
import { Badge, Button, Spinner, cx } from '../../components/ui';
import { Icon, type IconName } from '../../components/icons';
import { DateBadge } from './BatchesTab';
import type { Batch, Product, WaitlistEntry } from '../../types/database';

interface Data { orders: ReportOrder[]; products: Product[]; waitlist: WaitlistEntry[]; settings: BookkeepingSettings }

export default function TodayTab({ batches, openBatch, goto, onNewBatch }: {
  batches: Batch[]; openBatch: (id: string, sub?: string) => void; goto: (tab: 'shop' | 'customers' | 'reports') => void; onNewBatch: () => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const upcoming = batches.filter((b) => b.kind !== 'shop' && daysUntil(b.pickup_date) >= 0)
    .sort((a, b) => (a.pickup_date + a.pickup_time).localeCompare(b.pickup_date + b.pickup_time));

  useEffect(() => {
    void Promise.all([
      api.listAllOrders(),
      Promise.all(upcoming.filter((b) => b.is_active).map((b) => api.listProducts(b.id))).then((x) => x.flat()),
      api.listWaitlist().catch(() => []),
      api.getSetting<Partial<BookkeepingSettings>>('bookkeeping').catch(() => null),
    ]).then(([orders, products, waitlist, s]) => setData({ orders, products, waitlist, settings: { ...DEFAULT_SETTINGS, ...(s ?? {}), acc: { ...DEFAULT_SETTINGS.acc, ...(s?.acc ?? {}) } } }));
  }, [batches]); // eslint-disable-line react-hooks/exhaustive-deps

  const h = new Date().getHours();
  const greet = h < 10 ? 'God morgon' : h < 17 ? 'Hej' : 'God kväll';
  if (!data) return <Spinner />;

  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const month = summarize(data.orders, data.settings, `${ym}-01`, `${ym}-31`);
  const pastUnpaid = data.orders.filter((o) => o.payment_status === 'unpaid' && o.batch_kind !== 'shop' && daysUntil(o.pickup_date) < 0);
  const low = data.products.filter((p) => p.is_visible && p.stock_remaining > 0 && p.stock_remaining <= 3);
  const soldOut = data.products.filter((p) => p.is_visible && p.stock_remaining <= 0);
  const restock = data.waitlist.filter((w) => !w.notified_at && data.products.some((p) => p.id === w.product_id && p.stock_remaining > 0));
  const todayShop = data.orders.filter((o) => o.batch_kind === 'shop' && o.created_at.slice(0, 10) === now.toISOString().slice(0, 10));

  const alerts: { icon: IconName; tone: string; text: string; action?: [string, () => void] }[] = [];
  if (restock.length) alerts.push({ icon: 'mail', tone: 'bg-forest-soft text-forest', text: `${restock.length} på väntelistan kan få besked – varan finns igen`, action: ['Visa', () => goto('customers')] });
  if (pastUnpaid.length) alerts.push({ icon: 'cash', tone: 'bg-terracotta-soft text-terracotta', text: `${pastUnpaid.length} obetalda ordrar från tidigare utlämningar · ${kr(pastUnpaid.reduce((s, o) => s + o.total_amount, 0))}`, action: ['Visa', () => openBatch(pastUnpaid[0].batch_id, 'orders')] });
  if (soldOut.length) alerts.push({ icon: 'box', tone: 'bg-honey-soft text-honey', text: `Slutsålt: ${soldOut.slice(0, 3).map((p) => productLabel(p).title).join(', ')}${soldOut.length > 3 ? ` +${soldOut.length - 3}` : ''}` });
  if (low.length) alerts.push({ icon: 'box', tone: 'bg-sand text-ink/75', text: `Snart slut: ${low.slice(0, 3).map((p) => `${productLabel(p).title} (${p.stock_remaining})`).join(', ')}` });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-3xl font-semibold">{greet}!</h1>
        <p className="text-sm capitalize text-ink/55">{now.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Quick icon="plus" label="Ny utlämning" onClick={onNewBatch} primary />
        <Quick icon="cart" label="Öppna kassan" onClick={() => goto('shop')} />
        <Quick icon="clipboard" label="Kunder" onClick={() => goto('customers')} />
        <Quick icon="chart" label={`${kr(month.gross)} i ${now.toLocaleDateString('sv-SE', { month: 'long' })}`} onClick={() => goto('reports')} />
      </div>

      {alerts.length > 0 && (
        <section className="space-y-2">
          {alerts.map((a, i) => (
            <div key={i} className={cx('flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium', a.tone)}>
              <Icon name={a.icon} className="h-5 w-5 shrink-0" /><span className="min-w-0 flex-1">{a.text}</span>
              {a.action && <button onClick={a.action[1]} className="shrink-0 font-bold underline-offset-2 hover:underline">{a.action[0]}</button>}
            </div>
          ))}
        </section>
      )}

      <section>
        <h2 className="mb-2.5 font-serif text-xl font-semibold">Kommande utlämningar</h2>
        {upcoming.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-white/60 p-6 text-center">
            <p className="text-sm text-ink/60">Ingen utlämning planerad.</p>
            <Button className="mt-3" size="md" onClick={onNewBatch}><Icon name="plus" className="h-4 w-4" />Skapa utlämning</Button>
          </div>
        ) : (
          <div className="space-y-3">
            {upcoming.slice(0, 4).map((b) => {
              const os = data.orders.filter((o) => o.batch_id === b.id);
              const toPick = os.filter((o) => o.pickup_status === 'booked').length;
              const unpaid = os.filter((o) => o.payment_status === 'unpaid').reduce((s, o) => s + o.total_amount, 0);
              const remind = os.filter((o) => o.pickup_status === 'booked' && o.customer_email && !o.reminder_sent_at).length;
              const soon = daysUntil(b.pickup_date) <= 1;
              return (
                <div key={b.id} className={cx('rounded-2xl border bg-white p-4 shadow-soft', soon ? 'border-forest ring-4 ring-forest/10' : 'border-line')}>
                  <button onClick={() => openBatch(b.id)} className="flex w-full items-start gap-3 text-left">
                    <DateBadge date={b.pickup_date} active={b.is_active} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-serif text-lg font-semibold">{b.location}</div>
                      <div className="text-sm text-ink/60">Kl. {pickupWindow(b)} · <b className={soon ? 'text-forest' : ''}>{daysUntilLabel(b.pickup_date).toLowerCase()}</b></div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {b.is_active ? <Badge tone="green">● Bokningsbar</Badge> : <Badge>Stängd</Badge>}
                        <Badge>{os.length} bokningar</Badge>
                        {unpaid > 0 && <Badge tone="red">{kr(unpaid)} obetalt</Badge>}
                      </div>
                    </div>
                    <Icon name="arrow" className="mt-1 h-4 w-4 text-ink/35" />
                  </button>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <Button size="md" variant="secondary" onClick={() => openBatch(b.id, 'pack')}><Icon name="box" className="h-4 w-4" />Packa</Button>
                    <Button size="md" variant="secondary" onClick={() => openBatch(b.id, 'orders')}><Icon name="hand" className="h-4 w-4" />{toPick ? `Lämna ut (${toPick})` : 'Ordrar'}</Button>
                    <Button size="md" variant={remind && soon ? 'primary' : 'secondary'} onClick={() => openBatch(b.id, 'more')} title="Påminnelser och utskick"><Icon name="mail" className="h-4 w-4" />{remind ? `Påminn (${remind})` : 'Utskick'}</Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {todayShop.length > 0 && (
        <section className="rounded-2xl border border-line bg-white p-4 shadow-soft">
          <div className="flex items-center justify-between"><h2 className="font-serif text-lg font-semibold">Gårdsbutiken idag</h2><span className="text-lg font-bold">{kr(todayShop.reduce((s, o) => s + o.total_amount, 0))}</span></div>
          <p className="text-sm text-ink/55">{todayShop.length} köp i kassan</p>
        </section>
      )}
    </div>
  );
}

function Quick({ icon, label, onClick, primary }: { icon: IconName; label: string; onClick: () => void; primary?: boolean }) {
  return (
    <button onClick={onClick} className={cx('flex min-h-[84px] flex-col items-start justify-between rounded-2xl p-3.5 text-left text-sm font-semibold shadow-soft transition hover:shadow-lifted',
      primary ? 'bg-forest text-white' : 'border border-line bg-white')}>
      <span className={cx('grid h-9 w-9 place-items-center rounded-xl', primary ? 'bg-white/15' : 'bg-forest-soft text-forest')}><Icon name={icon} className="h-[18px] w-[18px]" /></span>
      <span className="leading-tight first-letter:uppercase">{label}</span>
    </button>
  );
}
