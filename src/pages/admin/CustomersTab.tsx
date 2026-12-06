import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { kr, lineTotal, shortDate } from '../../lib/format';
import type { ReportOrder } from '../../lib/reports';
import { Badge, Button, Empty, Segmented, Sheet, Spinner, cx, inputCls, toast } from '../../components/ui';
import { Icon } from '../../components/icons';
import type { Product, Subscriber, WaitlistEntry } from '../../types/database';

type View = 'customers' | 'subscribers' | 'waitlist';
interface Customer { email: string; name: string; phone: string; orders: ReportOrder[]; total: number; last: string; fav: string; subscribed: boolean }

export default function CustomersTab() {
  const [view, setView] = useState<View>('customers');
  const [orders, setOrders] = useState<ReportOrder[] | null>(null);
  const [subs, setSubs] = useState<Subscriber[]>([]);
  const [wait, setWait] = useState<WaitlistEntry[]>([]);
  const load = async () => {
    const [o, s, w] = await Promise.all([api.listAllOrders(), api.listSubscribers().catch(() => []), api.listWaitlist().catch(() => [])]);
    setOrders(o); setSubs(s); setWait(w);
  };
  useEffect(() => { void load(); }, []);
  if (!orders) return <Spinner />;
  const activeSubs = subs.filter((s) => !s.unsubscribed_at);
  const pendingWait = wait.filter((w) => !w.notified_at);

  return (
    <div className="space-y-4">
      <Segmented value={view} onChange={setView} className="w-full sm:w-auto"
        options={[['customers', 'Kunder'], ['subscribers', `Prenumeranter (${activeSubs.length})`], ['waitlist', `Väntelista (${pendingWait.length})`]] as const} />
      {view === 'customers' && <CustomerList orders={orders} subs={activeSubs} />}
      {view === 'subscribers' && <Subscribers subs={subs} reload={load} />}
      {view === 'waitlist' && <Waitlist list={wait} reload={load} />}
    </div>
  );
}

/* ---------------- Kundregister (byggs från ordrarna) ---------------- */
function CustomerList({ orders, subs }: { orders: ReportOrder[]; subs: Subscriber[] }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'last' | 'total' | 'count'>('last');
  const [open, setOpen] = useState<Customer | null>(null);

  const customers = useMemo<Customer[]>(() => {
    const m = new Map<string, ReportOrder[]>();
    orders.filter((o) => o.customer_email).forEach((o) => { const k = o.customer_email.toLowerCase(); m.set(k, [...(m.get(k) ?? []), o]); });
    return [...m.entries()].map(([email, os]) => {
      os.sort((a, b) => b.created_at.localeCompare(a.created_at));
      const prod = new Map<string, number>(); os.forEach((o) => o.items.forEach((i) => prod.set(i.product_name, (prod.get(i.product_name) ?? 0) + i.quantity)));
      const fav = [...prod.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
      return { email, name: os[0].customer_name, phone: os.find((o) => o.customer_phone)?.customer_phone ?? '', orders: os,
        total: os.reduce((s, o) => s + o.items.reduce((t, i) => t + lineTotal(i), 0), 0), last: os[0].created_at, fav: fav.replace(/\s+ca\s.*$/i, ''),
        subscribed: subs.some((s) => s.email === email) };
    });
  }, [orders, subs]);

  const list = customers
    .filter((c) => { const s = q.trim().toLowerCase(); return !s || c.name.toLowerCase().includes(s) || c.email.includes(s) || c.phone.replace(/\D/g, '').includes(s.replace(/\D/g, '') || '§'); })
    .sort((a, b) => sort === 'total' ? b.total - a.total : sort === 'count' ? b.orders.length - a.orders.length : b.last.localeCompare(a.last));
  const returning = customers.filter((c) => c.orders.length > 1).length;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2.5">
        <Mini label="Kunder" value={String(customers.length)} />
        <Mini label="Återkommande" value={customers.length ? `${Math.round((returning / customers.length) * 100)} %` : '–'} />
        <Mini label="Snitt per kund" value={customers.length ? kr(customers.reduce((s, c) => s + c.total, 0) / customers.length) : '–'} />
      </div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Icon name="search" className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" />
          <input className={inputCls + ' pl-10'} placeholder="Sök namn, e-post eller mobil…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={inputCls + ' !w-auto'} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sortera">
          <option value="last">Senaste</option><option value="total">Mest köpt</option><option value="count">Flest köp</option>
        </select>
      </div>
      {list.length === 0 ? <Empty icon="search" title="Inga kunder hittades" /> : (
        <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
          {list.map((c) => (
            <button key={c.email} onClick={() => setOpen(c)} className="flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left last:border-0 hover:bg-linen">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sand font-bold text-ink/70">{c.name.slice(0, 1).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5"><span className="truncate font-semibold">{c.name}</span>{c.orders.length > 1 && <Badge tone="green">Stamkund</Badge>}{c.subscribed && <span title="Prenumererar">✉️</span>}</span>
                <span className="block truncate text-xs text-ink/55">{c.orders.length} köp · senast {shortDate(c.last.slice(0, 10))}{c.fav && ` · gillar ${c.fav}`}</span>
              </span>
              <b className="shrink-0 tabular-nums">{kr(c.total)}</b>
            </button>
          ))}
        </div>
      )}
      {open && (
        <Sheet title={open.name} subtitle={[open.email, open.phone].filter(Boolean).join(' · ')} onClose={() => setOpen(null)}>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {open.phone && <a href={`tel:${open.phone}`} className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-line text-sm font-semibold"><Icon name="phone" className="h-4 w-4" />Ring</a>}
              {open.phone && <a href={`sms:${open.phone.replace(/[^0-9+]/g, '')}`} className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-line text-sm font-semibold"><Icon name="chat" className="h-4 w-4" />SMS</a>}
              <a href={`mailto:${open.email}`} className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-line text-sm font-semibold"><Icon name="mail" className="h-4 w-4" />Mejla</a>
            </div>
            <div className="text-xs font-bold uppercase tracking-wider text-ink/45">Köphistorik · {kr(open.total)}</div>
            {open.orders.map((o) => (
              <div key={o.id} className="rounded-xl border border-line p-3 text-sm">
                <div className="flex justify-between"><b>#{o.order_number} · {shortDate(o.pickup_date)}</b><span className={o.payment_status === 'paid' ? 'text-forest' : 'text-terracotta'}>{kr(o.total_amount)}</span></div>
                <div className="text-xs text-ink/55">{o.batch_kind === 'shop' ? 'Gårdsbutiken' : o.batch_title}</div>
                <div className="mt-1 text-ink/75">{o.items.map((i) => `${i.quantity}× ${i.product_name.replace(/\s+ca\s.*$/i, '')}`).join(' · ')}</div>
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

/* ---------------- Prenumeranter ---------------- */
function Subscribers({ subs, reload }: { subs: Subscriber[]; reload: () => Promise<void> }) {
  const active = subs.filter((s) => !s.unsubscribed_at);
  const [confirm, setConfirm] = useState<Subscriber | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-4 shadow-soft">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{active.length} vill ha besked om nya utlämningar</div>
          <div className="text-xs text-ink/55">Kunder anmäler sig vid bokning eller på startsidan. Utskicket gör du inne på en utlämning under "Mer".</div>
        </div>
        <Button size="md" variant="secondary" disabled={!active.length} onClick={async () => { try { await navigator.clipboard.writeText(active.map((s) => s.email).join(', ')); toast('E-postadresserna är kopierade'); } catch { toast('Kunde inte kopiera', 'warn'); } }}>
          <Icon name="copy" className="h-4 w-4" />Kopiera alla
        </Button>
      </div>
      {subs.length === 0 ? <Empty icon="mail" title="Inga prenumeranter än" /> : (
        <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
          {subs.map((s) => (
            <div key={s.id} className={cx('flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-0', s.unsubscribed_at && 'opacity-50')}>
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{s.name || s.email}</div><div className="truncate text-xs text-ink/55">{s.name ? s.email + ' · ' : ''}sedan {shortDate(s.created_at.slice(0, 10))}{s.unsubscribed_at ? ' · avregistrerad' : ''}</div></div>
              <button onClick={() => setConfirm(s)} aria-label="Ta bort" className="grid h-9 w-9 place-items-center rounded-lg text-ink/40 hover:bg-terracotta-soft hover:text-terracotta"><Icon name="trash" className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}
      {confirm && (
        <Sheet title="Ta bort prenumerant?" subtitle={confirm.email} onClose={() => setConfirm(null)}>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)}>Avbryt</Button>
            <Button className="!bg-terracotta" onClick={async () => { await api.removeSubscriber(confirm.id); setConfirm(null); toast('Borttagen'); await reload(); }}>Ta bort</Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/* ---------------- Väntelista ---------------- */
function Waitlist({ list, reload }: { list: WaitlistEntry[]; reload: () => Promise<void> }) {
  const [products, setProducts] = useState<Record<string, Product>>({});
  const [busy, setBusy] = useState('');
  const groups = useMemo(() => {
    const m = new Map<string, WaitlistEntry[]>();
    list.forEach((w) => { const k = w.product_id ?? w.product_name; m.set(k, [...(m.get(k) ?? []), w]); });
    return [...m.entries()].sort((a, b) => b[1].filter((x) => !x.notified_at).length - a[1].filter((x) => !x.notified_at).length);
  }, [list]);
  useEffect(() => {
    const ids = [...new Set(list.map((w) => w.batch_id).filter(Boolean))] as string[];
    void Promise.all(ids.map((id) => api.listProducts(id))).then((x) => { const m: Record<string, Product> = {}; x.flat().forEach((p) => (m[p.id] = p)); setProducts(m); });
  }, [list]);

  if (!list.length) return <Empty icon="clipboard" title="Ingen väntar just nu" text="När en vara är slutsåld kan kunder anmäla intresse. De hamnar här." />;
  return (
    <div className="space-y-3">
      {groups.map(([key, ws]) => {
        const pending = ws.filter((w) => !w.notified_at);
        const p = ws[0].product_id ? products[ws[0].product_id] : undefined;
        const inStock = (p?.stock_remaining ?? 0) > 0;
        return (
          <section key={key} className="rounded-2xl border border-line bg-white p-4 shadow-soft">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{ws[0].product_name}</div>
                <div className="text-xs text-ink/55">{pending.length} väntar · {p ? (inStock ? `${p.stock_remaining} i lager nu` : 'fortfarande slutsåld') : 'produkten finns inte längre'}</div>
              </div>
              <Button size="md" disabled={!pending.length || !inStock || !!busy} onClick={async () => {
                setBusy(key);
                try { const r = await api.notify('waitlist', { product_id: ws[0].product_id! }); toast(`${r.sent} har fått besked`); await reload(); }
                catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte skicka', 'err'); }
                setBusy('');
              }}><Icon name="mail" className="h-4 w-4" />{busy === key ? 'Skickar…' : 'Skicka besked'}</Button>
            </div>
            {!inStock && p && <p className="mt-2 text-xs text-ink/55">Öka lagret på produkten under Sortiment, så kan du skicka besked.</p>}
            <ul className="mt-3 divide-y divide-line text-sm">
              {ws.map((w) => (
                <li key={w.id} className="flex items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 truncate">{w.name ? `${w.name} · ` : ''}<span className="text-ink/60">{w.email}</span></span>
                  {w.notified_at ? <Badge tone="green">Fått besked</Badge> : <Badge tone="amber">Väntar</Badge>}
                  <button onClick={async () => { await api.deleteWaitlist(w.id); await reload(); }} aria-label="Ta bort" className="grid h-8 w-8 place-items-center rounded-lg text-ink/40 hover:text-terracotta"><Icon name="x" className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return <div className="rounded-2xl border border-line bg-white p-3.5 shadow-soft"><div className="text-xs text-ink/55">{label}</div><div className="mt-0.5 text-lg font-bold">{value}</div></div>;
}
