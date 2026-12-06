import { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../../lib/api';
import { appUrl, kr } from '../../lib/format';
import { Button, Empty, Segmented, Sheet, Spinner, cx, toast } from '../../components/ui';
import { Icon } from '../../components/icons';
import Kassa from './Kassa';
import { ProductsView } from './ManageTab';
import type { Batch, OrderWithItems } from '../../types/database';

type View = 'kassa' | 'lager' | 'sales';
const METHOD = { swish: 'Swish', cash: 'Kontant', invoice: 'Faktura' } as const;

export default function ShopTab({ batches }: { batches: Batch[] }) {
  const [shop, setShop] = useState<Batch | null>(null);
  const [view, setView] = useState<View>('kassa');
  const [full, setFull] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { api.getShopBatch().then(setShop).catch((e) => setErr(e instanceof Error ? e.message : 'Kunde inte öppna gårdsbutiken')); }, []);
  if (err) return <Empty icon="x" title="Gårdsbutiken kunde inte öppnas" text={err} />;
  if (!shop) return <Spinner />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={view} onChange={setView} options={[['kassa', 'Kassa'], ['lager', 'Lager'], ['sales', 'Försäljning']] as const} />
        {view === 'kassa' && <Button size="md" className="ml-auto" onClick={() => setFull(true)}><Icon name="spark" className="h-4 w-4" />Helskärm</Button>}
      </div>
      {view === 'kassa' && <Kassa batch={shop} />}
      {view === 'lager' && (
        <>
          <p className="text-sm text-ink/60">Gårdsbutikens eget lager, skilt från utlämningarna. Hämta varor från en utlämning eller skapa nya.</p>
          <ProductsView batch={shop} batches={batches.filter((b) => b.kind !== 'shop')} />
        </>
      )}
      {view === 'sales' && <Sales shop={shop} />}
      {full && <Kassa batch={shop} fullscreen onClose={() => setFull(false)} />}
    </div>
  );
}

function Sales({ shop }: { shop: Batch }) {
  const [orders, setOrders] = useState<OrderWithItems[] | null>(null);
  const [receipt, setReceipt] = useState<OrderWithItems | null>(null);
  const [del, setDel] = useState<OrderWithItems | null>(null);
  const load = useCallback(async () => setOrders((await api.listOrders(shop.id)).sort((a, b) => b.created_at.localeCompare(a.created_at))), [shop.id]);
  useEffect(() => { void load(); }, [load]);

  const days = useMemo(() => {
    const m = new Map<string, OrderWithItems[]>();
    (orders ?? []).forEach((o) => { const d = new Date(o.paid_at ?? o.created_at).toLocaleDateString('sv-SE'); m.set(d, [...(m.get(d) ?? []), o]); });
    return [...m.entries()];
  }, [orders]);

  if (!orders) return <Spinner />;
  if (!orders.length) return <Empty icon="cart" title="Inga köp än" text="Köp i gårdsbutikens kassa visas här, dag för dag." />;

  return (
    <div className="space-y-4">
      {days.map(([day, os]) => {
        const sum = (m: string) => os.filter((o) => o.payment_method === m).reduce((s, o) => s + o.total_amount, 0);
        return (
          <section key={day} className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line bg-linen px-4 py-3">
              <h3 className="font-serif text-lg font-semibold capitalize">{new Date(day + 'T12:00').toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
              <div className="text-sm"><span className="text-ink/55">Swish {kr(sum('swish'))} · Kontant {kr(sum('cash'))} · </span><b>{kr(os.reduce((s, o) => s + o.total_amount, 0))}</b></div>
            </div>
            <ul className="divide-y divide-line">
              {os.map((o) => (
                <li key={o.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="w-12 shrink-0 tabular-nums text-ink/50">{new Date(o.paid_at ?? o.created_at).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="min-w-0 flex-1 truncate"><b className="mr-1.5">#{o.order_number}</b>{o.items.map((i) => `${i.actual_weight ? `${i.actual_weight} kg` : `${i.quantity}×`} ${i.product_name.replace(/\s+ca\s.*$/i, '')}`).join(', ')}</span>
                  <span className={cx('hidden rounded-full px-2 py-0.5 text-xs font-semibold sm:inline', o.payment_method === 'cash' ? 'bg-ochre-soft text-ochre' : 'bg-forest-soft text-forest')}>{METHOD[o.payment_method]}</span>
                  <b className="w-20 shrink-0 text-right tabular-nums">{kr(o.total_amount)}</b>
                  <button onClick={() => setReceipt(o)} aria-label="Kvitto" className="grid h-9 w-9 place-items-center rounded-lg text-ink/50 hover:bg-sand hover:text-ink"><Icon name="receipt" className="h-4 w-4" /></button>
                  <button onClick={() => setDel(o)} aria-label="Ta bort" className="grid h-9 w-9 place-items-center rounded-lg text-ink/40 hover:bg-terracotta-soft hover:text-terracotta"><Icon name="trash" className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {receipt && (
        <Sheet title={`Kvitto #${receipt.order_number}`} subtitle="Kunden skannar för kvittot i mobilen" onClose={() => setReceipt(null)}>
          <div className="space-y-3 text-center">
            {receipt.public_token && <div className="mx-auto w-fit rounded-2xl border border-line bg-white p-3"><QRCodeSVG value={appUrl(`/kvitto/${receipt.public_token}`)} size={200} fgColor="#232322" /></div>}
            {receipt.public_token && <a href={appUrl(`/kvitto/${receipt.public_token}`)} target="_blank" rel="noreferrer" className="block text-sm font-semibold text-forest">Öppna kvittot</a>}
          </div>
        </Sheet>
      )}
      {del && (
        <Sheet title={`Ta bort köp #${del.order_number}?`} subtitle={kr(del.total_amount)} onClose={() => setDel(null)}>
          <p className="text-sm text-ink/65">Varorna läggs tillbaka i gårdsbutikens lager och köpet försvinner ur Ekonomi.</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setDel(null)}>Avbryt</Button>
            <Button className="!bg-terracotta" onClick={async () => { try { await api.deleteOrder(del.id); toast('Köpet är borttaget'); setDel(null); void load(); } catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte ta bort', 'err'); } }}>Ja, ta bort</Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
