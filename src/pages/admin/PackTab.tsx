import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { productLabel } from '../../lib/format';
import { Badge, Empty, Segmented, Spinner, cx, toast } from '../../components/ui';
import { Icon } from '../../components/icons';
import type { Batch, OrderWithItems, Product } from '../../types/database';

type Mode = 'total' | 'customer';
const GROUPS = [
  { key: 'Fryst', title: 'Fryst', hint: 'Frysbox', emoji: '❄️', cls: 'bg-frost-soft text-frost' },
  { key: 'Kylt', title: 'Kylt', hint: 'Kylväska', emoji: '🧊', cls: 'bg-sand text-ink' },
  { key: 'Ägg', title: 'Ägg', hint: 'Backar', emoji: '🥚', cls: 'bg-ochre-soft text-ochre' },
  { key: 'Övrigt', title: 'Övrigt', hint: '', emoji: '📦', cls: 'bg-forest-soft text-forest' },
] as const;
const groupOf = (p: Product) => (p.category === 'Ägg' ? 'Ägg' : p.storage_type === 'Fryst' ? 'Fryst' : p.storage_type === 'Kyld' ? 'Kylt' : 'Övrigt');

/** Avprickning sparas i Supabase (varmanshult_pack_checks), så den syns på alla enheter. */
function useChecks(batchId: string) {
  const [keys, setKeys] = useState<Set<string>>(new Set());
  useEffect(() => { api.getPackChecks(batchId).then((k) => setKeys(new Set(k))).catch(() => setKeys(new Set())); }, [batchId]);
  const apply = (key: string, on: boolean) => setKeys((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });
  const make = (prefix: string) => {
    const map: Record<string, boolean> = {};
    keys.forEach((k) => { if (k.startsWith(prefix)) map[k.slice(prefix.length)] = true; });
    const toggle = (id: string) => {
      const key = prefix + id; const on = !keys.has(key); apply(key, on);
      api.setPackCheck(batchId, key, on).catch(() => { apply(key, !on); toast('Kunde inte spara avprickningen', 'err'); });
    };
    const reset = () => {
      setKeys((s) => new Set([...s].filter((k) => !k.startsWith(prefix))));
      api.clearPackChecks(batchId, prefix).catch(() => toast('Kunde inte nollställa', 'err'));
    };
    return [map, toggle, reset] as const;
  };
  return make;
}

function Check({ on }: { on: boolean }) {
  return (
    <span className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 transition', on ? 'border-forest bg-forest text-white' : 'border-line bg-white text-transparent')}>
      <Icon name="check" className="h-4 w-4" strokeWidth={3} />
    </span>
  );
}

export default function PackTab({ batch }: { batch: Batch }) {
  const [mode, setMode] = useState<Mode>('total');
  const [data, setData] = useState<{ orders: OrderWithItems[]; products: Product[] } | null>(null);
  const checks = useChecks(batch.id);
  const [done, toggle, reset] = checks('p:');
  const [bagged, toggleBag, resetBag] = checks('o:');

  useEffect(() => {
    setData(null);
    void Promise.all([api.listOrders(batch.id), api.listProducts(batch.id)]).then(([orders, products]) => setData({ orders, products }));
  }, [batch.id]);

  if (!data) return <Spinner />;
  // Kassaköp (utan e-post) säljs på plats och ska inte packas i förväg
  const orders = data.orders.filter((o) => o.customer_email).sort((a, b) => a.order_number - b.order_number);
  const totals = new Map<string, number>();
  orders.forEach((o) => o.items.forEach((i) => i.product_id && totals.set(i.product_id, (totals.get(i.product_id) ?? 0) + i.quantity)));
  const rows = data.products.filter((p) => totals.get(p.id));
  const doneN = rows.filter((p) => done[p.id]).length;
  const bagN = orders.filter((o) => bagged[o.id]).length;
  const prog = mode === 'total' ? [doneN, rows.length] : [bagN, orders.length];
  const pct = prog[1] ? Math.round((prog[0] / prog[1]) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-white p-4 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-semibold">Packlista</h2>
            <p className="text-xs text-ink/55">{orders.length} bokningar · {batch.location}</p>
          </div>
          <Segmented value={mode} onChange={setMode} options={[['total', 'Totalt'], ['customer', 'Per kund']] as const} />
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-sand"><div className="h-full rounded-full bg-forest transition-all" style={{ width: `${pct}%` }} /></div>
          <span className="text-sm font-bold tabular-nums">{prog[0]}/{prog[1]}</span>
        </div>
      </div>

      {orders.length === 0 && <Empty icon="box" title="Inget att packa än" text="När kunder bokar summeras allt här automatiskt." />}

      {mode === 'total' && orders.length > 0 && (
        <div className="grid gap-4 md:grid-cols-3">
          {GROUPS.map((g) => {
            const list = rows.filter((p) => groupOf(p) === g.key);
            if (!list.length) return null;
            const sum = list.reduce((s, p) => s + (totals.get(p.id) ?? 0), 0);
            return (
              <section key={g.key} className="rounded-2xl border border-line bg-linen p-3.5">
                <div className="mb-3 flex items-center justify-between">
                  <span className={cx('rounded-lg px-2.5 py-1 text-xs font-bold', g.cls)}>{g.emoji} {g.title}{g.hint && <span className="font-medium opacity-70"> · {g.hint}</span>}</span>
                  <span className="text-xs font-bold text-ink/55">{sum} frp</span>
                </div>
                <div className="space-y-2">
                  {list.map((p) => {
                    const { title, sub } = productLabel(p);
                    return (
                      <button key={p.id} onClick={() => toggle(p.id)}
                        className={cx('flex w-full items-center gap-3 rounded-xl border bg-white px-3 py-2.5 text-left transition', done[p.id] ? 'border-forest/25 opacity-60' : 'border-line hover:border-ink/20')}>
                        <Check on={!!done[p.id]} />
                        <div className="min-w-0 flex-1">
                          <div className={cx('text-sm font-semibold', done[p.id] && 'line-through')}>{title}</div>
                          {sub && <div className="text-[11px] text-ink/50">{sub}</div>}
                        </div>
                        <span className={cx('rounded-lg px-2.5 py-1 text-base font-bold tabular-nums', done[p.id] ? 'bg-sand text-ink/40' : 'bg-forest text-white')}>{totals.get(p.id)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {mode === 'customer' && orders.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {orders.map((o) => {
            const on = !!bagged[o.id];
            return (
              <button key={o.id} onClick={() => toggleBag(o.id)}
                className={cx('rounded-2xl border bg-white p-4 text-left shadow-soft transition', on ? 'border-forest/30 opacity-60' : 'border-line hover:border-ink/20')}>
                <div className="flex items-center gap-3">
                  <Check on={on} />
                  <span className="rounded-md bg-sand px-2 py-0.5 text-xs font-bold">#{o.order_number}</span>
                  <span className="flex-1 truncate font-serif font-semibold">{o.customer_name}</span>
                  {on && <Badge tone="green">Packad</Badge>}
                </div>
                <ul className="mt-2.5 space-y-1 pl-10 text-sm">
                  {o.items.map((i) => (
                    <li key={i.id} className="flex justify-between gap-2"><span className="text-ink/75">{i.product_name}</span><b className="tabular-nums">{i.quantity}</b></li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>
      )}

      {orders.length > 0 && (
        <button onClick={() => (mode === 'total' ? reset() : resetBag())} className="w-full py-2 text-sm text-ink/50 underline-offset-2 hover:underline">Nollställ avprickning</button>
      )}
    </div>
  );
}
