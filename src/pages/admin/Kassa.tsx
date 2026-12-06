import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../../lib/api';
import { appUrl, kr, productLabel } from '../../lib/format';
import { buildSwishPayload, swishNumber } from '../../lib/swish';
import { Button, Sheet, Spinner, cx, inputCls, toast } from '../../components/ui';
import { Icon } from '../../components/icons';
import ProductImage from '../../components/ProductImage';
import Logo from '../../components/Logo';
import type { Batch, CategoryRow, PaymentMethod, Product } from '../../types/database';

interface Line { key: string; p: Product; qty: number; weight: number | null }
const lineSum = (l: Line) => (l.weight ? l.p.price * l.weight : l.p.price * l.qty);
const round2 = (n: number) => Math.round(n * 100) / 100;

/* ---------- Sifferknappar ---------- */
function Keypad({ value, onChange, decimals = true }: { value: string; onChange: (v: string) => void; decimals?: boolean }) {
  const press = (k: string) => {
    if (k === '⌫') return onChange(value.slice(0, -1));
    if (k === ',') { if (!decimals || value.includes(',')) return; return onChange((value || '0') + ','); }
    if (value === '0') return onChange(k);
    if (value.includes(',') && value.split(',')[1].length >= (decimals ? 3 : 0)) return;
    onChange(value + k);
  };
  return (
    <div className="grid grid-cols-3 gap-2">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', decimals ? ',' : '', '0', '⌫'].map((k, i) => k === '' ? <span key={i} /> : (
        <button key={k} type="button" onClick={() => press(k)}
          className="min-h-[60px] rounded-2xl border border-line bg-white text-2xl font-semibold shadow-sm transition active:scale-95 active:bg-sand">{k}</button>
      ))}
    </div>
  );
}
const toNum = (s: string) => Number(s.replace(',', '.')) || 0;

/* ---------- Kassan ---------- */
export default function Kassa({ batch, fullscreen, onClose }: { batch: Batch; fullscreen?: boolean; onClose?: () => void }) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [cats, setCats] = useState<CategoryRow[]>([]);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [cart, setCart] = useState<Line[]>([]);
  const [weighing, setWeighing] = useState<Product | null>(null);
  const [paying, setPaying] = useState<PaymentMethod | null>(null);
  const [done, setDone] = useState<{ id: string; nr: number; total: number; token?: string; method: PaymentMethod; change?: number } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [now, setNow] = useState(new Date());

  const load = async () => {
    const [p, c] = await Promise.all([api.listProducts(batch.id), api.listCategories()]);
    setProducts(p.filter((x) => x.is_visible).sort((a, b) => a.sort_order - b.sort_order)); setCats(c);
  };
  useEffect(() => { void load(); }, [batch.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);

  const inCart = (id: string) => cart.filter((l) => l.p.id === id).reduce((s, l) => s + l.qty, 0);
  const total = round2(cart.reduce((s, l) => s + lineSum(l), 0));
  const count = cart.reduce((s, l) => s + l.qty, 0);
  const shown = useMemo(() => (products ?? []).filter((p) => (cat === 'all' || p.category === cat) && (!q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()))), [products, cat, q]);
  const usedCats = cats.filter((c) => (products ?? []).some((p) => p.category === c.name));

  const add = (p: Product) => {
    if (inCart(p.id) >= p.stock_remaining) return toast(`Inga fler ${productLabel(p).title} i lager`, 'warn');
    if (p.is_weight_based) return setWeighing(p);
    setCart((c) => { const i = c.findIndex((l) => l.p.id === p.id && !l.weight); if (i < 0) return [...c, { key: p.id + Date.now(), p, qty: 1, weight: null }]; const n = [...c]; n[i] = { ...n[i], qty: n[i].qty + 1 }; return n; });
  };
  const step = (key: string, d: number) => setCart((c) => c.flatMap((l) => {
    if (l.key !== key) return [l];
    const qty = l.qty + d; if (qty <= 0) return [];
    if (d > 0 && inCart(l.p.id) >= l.p.stock_remaining) { toast('Inga fler i lager', 'warn'); return [l]; }
    return [{ ...l, qty }];
  }));
  const reset = () => { setCart([]); setDone(null); setPaying(null); setCartOpen(false); void load(); };

  async function complete(method: PaymentMethod, change?: number) {
    try {
      // Samma produkt kan finnas som flera viktrader: skicka en rad per vikt
      const lines = cart.map((l) => ({ product_id: l.p.id, quantity: l.weight ? 1 : l.qty, weight: l.weight }));
      const merged: typeof lines = [];
      lines.forEach((l) => { const m = !l.weight && merged.find((x) => x.product_id === l.product_id && !x.weight); if (m) m.quantity += l.quantity; else merged.push({ ...l }); });
      const r = await api.posSale(batch.id, merged, method, {});
      setDone({ id: r.order_id, nr: r.order_number, total: r.total_amount, token: r.public_token, method, change }); setPaying(null); setCartOpen(false);
    } catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte registrera köpet', 'err'); }
  }

  const cartPanel = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <h3 className="font-serif text-xl font-semibold">Kundkorg</h3>
        {cart.length > 0 && <button onClick={() => setCart([])} className="text-sm font-semibold text-ink/50 hover:text-terracotta">Töm</button>}
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4">
        {cart.length === 0 && <div className="grid h-full min-h-[140px] place-items-center text-center text-sm text-ink/45">Tryck på en vara<br />för att lägga till</div>}
        {cart.map((l) => (
          <div key={l.key} className="rounded-xl bg-linen p-2.5">
            <div className="flex items-start justify-between gap-3 pl-1">
              <div className="min-w-0 text-sm font-semibold leading-snug">{productLabel(l.p).title}</div>
              <div className="shrink-0 text-sm font-bold tabular-nums">{kr(round2(lineSum(l)))}</div>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 pl-1">
              <div className="min-w-0 text-xs text-ink/55">{l.weight ? `${l.weight.toLocaleString('sv-SE')} kg × ${kr(l.p.price)}/kg` : `${kr(l.p.price)} st`}</div>
              {l.weight
                ? <button onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))} aria-label="Ta bort" className="grid h-10 w-10 place-items-center rounded-lg bg-white text-ink/50"><Icon name="x" className="h-4 w-4" /></button>
                : <div className="flex items-center gap-1">
                    <button onClick={() => step(l.key, -1)} aria-label="Minska" className="grid h-10 w-10 place-items-center rounded-lg bg-white shadow-sm"><Icon name="minus" className="h-4 w-4" /></button>
                    <span className="w-7 text-center font-bold tabular-nums">{l.qty}</span>
                    <button onClick={() => step(l.key, 1)} aria-label="Öka" className="grid h-10 w-10 place-items-center rounded-lg bg-forest text-white shadow-sm"><Icon name="plus" className="h-4 w-4" /></button>
                  </div>}
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-3 border-t border-line p-4">
        <div className="flex items-baseline justify-between"><span className="text-sm text-ink/60">{count} {count === 1 ? 'vara' : 'varor'}</span><span className="text-3xl font-bold tabular-nums">{kr(total)}</span></div>
        <div className="grid grid-cols-2 gap-2">
          <button disabled={!cart.length} onClick={() => setPaying('swish')} className="flex min-h-[64px] flex-col items-center justify-center rounded-2xl bg-forest font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-40"><Icon name="qr" />Swish</button>
          <button disabled={!cart.length} onClick={() => setPaying('cash')} className="flex min-h-[64px] flex-col items-center justify-center rounded-2xl bg-ink font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-40"><Icon name="cash" />Kontant</button>
        </div>
      </div>
    </div>
  );

  const body = !products ? <Spinner /> : (
    <div className={cx('flex min-h-0 flex-1 gap-4', fullscreen && 'p-4')}>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Icon name="search" className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" />
            <input className={inputCls + ' pl-10'} placeholder="Sök vara…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {usedCats.length > 1 && (
          <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
            {[{ id: 'all', name: 'Alla', emoji: null }, ...usedCats].map((c) => (
              <button key={c.id} onClick={() => setCat(c.id === 'all' ? 'all' : c.name)}
                className={cx('min-h-[44px] whitespace-nowrap rounded-full border px-4 text-sm font-semibold', (c.id === 'all' ? cat === 'all' : cat === c.name) ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink/70')}>
                {c.emoji && <span className="mr-1">{c.emoji}</span>}{c.name}
              </button>
            ))}
          </div>
        )}
        <div className={cx('grid content-start gap-2.5 overflow-y-auto pb-28 md:pb-2', fullscreen ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3')}>
          {shown.map((p) => {
            const n = inCart(p.id); const left = p.stock_remaining - n; const { title, sub } = productLabel(p);
            return (
              <button key={p.id} onClick={() => add(p)} disabled={left <= 0}
                className={cx('relative flex flex-col overflow-hidden rounded-2xl border bg-white text-left shadow-soft transition active:scale-[0.97] disabled:opacity-40', n ? 'border-forest ring-2 ring-forest/20' : 'border-line')}>
                <div className="aspect-[4/3] w-full"><ProductImage p={p} className="text-4xl" /></div>
                <div className="flex flex-1 flex-col p-2.5">
                  <div className="line-clamp-2 font-serif text-[15px] font-semibold leading-tight">{title}</div>
                  {sub && <div className="truncate text-[11px] text-ink/50">{sub}</div>}
                  <div className="mt-auto flex items-end justify-between pt-1.5">
                    <span className="font-bold text-forest">{kr(p.price)}{p.is_weight_based && <span className="text-xs">/kg</span>}</span>
                    <span className="text-[10.5px] text-ink/45">{left <= 0 ? 'Slut' : `${left} kvar`}</span>
                  </div>
                </div>
                {p.is_weight_based && <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10.5px] font-bold shadow-sm">⚖ Väg</span>}
                {n > 0 && <span className="absolute right-2 top-2 grid h-8 min-w-8 place-items-center rounded-full bg-forest px-2 text-sm font-bold text-white shadow">{n}</span>}
              </button>
            );
          })}
          {shown.length === 0 && <p className="col-span-full py-10 text-center text-ink/50">{products.length ? 'Inga varor matchar.' : 'Inga varor i kassan ännu. Lägg till under Lager.'}</p>}
        </div>
      </div>
      <aside className={cx('hidden w-[290px] shrink-0 overflow-hidden rounded-2xl border border-line bg-white shadow-soft md:flex md:flex-col lg:w-[340px]', !fullscreen && 'sticky top-[133px] h-[calc(100dvh-150px)] self-start')}>{cartPanel}</aside>
    </div>
  );

  return (
    <div className={cx(fullscreen ? 'fixed inset-0 z-50 flex flex-col bg-linen' : 'flex flex-col')}>
      {fullscreen && (
        <header className="flex items-center gap-3 border-b border-line bg-white px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <Logo className="h-10 w-10" />
          <div className="min-w-0 flex-1"><div className="font-serif text-lg font-semibold leading-tight">Kassa</div><div className="text-xs text-ink/55">{batch.title}</div></div>
          <div className="hidden text-right sm:block"><div className="text-lg font-bold tabular-nums">{now.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}</div><div className="text-xs capitalize text-ink/50">{now.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'short' })}</div></div>
          {onClose && <button onClick={onClose} aria-label="Stäng kassan" className="grid h-11 w-11 place-items-center rounded-xl bg-linen text-ink/70 hover:bg-sand"><Icon name="x" /></button>}
        </header>
      )}
      {body}

      {/* Mobil: kundkorg längst ner */}
      {cart.length > 0 && !cartOpen && (
        <div className={cx('fixed inset-x-0 z-40 px-3 md:hidden', fullscreen ? 'bottom-[max(0.75rem,env(safe-area-inset-bottom))]' : 'bottom-[calc(76px+env(safe-area-inset-bottom))] sm:bottom-6')}>
          <button onClick={() => setCartOpen(true)} className="mx-auto flex w-full max-w-2xl items-center gap-3 rounded-2xl bg-ink p-3 pl-4 text-left text-white shadow-lifted">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 font-bold">{count}</span>
            <span className="flex-1"><span className="block text-xs text-white/60">Kundkorg</span><span className="text-xl font-bold">{kr(total)}</span></span>
            <span className="rounded-xl bg-forest-light px-4 py-3 font-semibold">Ta betalt</span>
          </button>
        </div>
      )}
      {cartOpen && <Sheet onClose={() => setCartOpen(false)}><div className="-mx-5 -mt-2 h-[70dvh] sm:-mx-6">{cartPanel}</div></Sheet>}

      {weighing && <WeightSheet p={weighing} onClose={() => setWeighing(null)} onAdd={(w) => { setCart((c) => [...c, { key: weighing.id + Date.now(), p: weighing, qty: 1, weight: w }]); setWeighing(null); }} />}
      {paying === 'swish' && <SwishPay total={total} onClose={() => setPaying(null)} onPaid={() => complete('swish')} />}
      {paying === 'cash' && <CashPay total={total} onClose={() => setPaying(null)} onPaid={(change) => complete('cash', change)} />}
      {done && <DoneSheet done={done} onNext={reset} />}
    </div>
  );
}

function WeightSheet({ p, onClose, onAdd }: { p: Product; onClose: () => void; onAdd: (kg: number) => void }) {
  const [v, setV] = useState('');
  const kg = toNum(v);
  return (
    <Sheet title={`Väg ${productLabel(p).title}`} subtitle={`${kr(p.price)} per kg`} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-2xl bg-linen p-4 text-center">
          <div className="text-4xl font-bold tabular-nums">{v || '0'} <span className="text-xl text-ink/50">kg</span></div>
          <div className="mt-1 text-lg font-semibold text-forest">{kr(round2(kg * p.price))}</div>
        </div>
        <Keypad value={v} onChange={setV} />
        <Button className="w-full" disabled={kg <= 0} onClick={() => onAdd(Math.round(kg * 1000) / 1000)}>Lägg i korgen</Button>
      </div>
    </Sheet>
  );
}

function SwishPay({ total, onClose, onPaid }: { total: number; onClose: () => void; onPaid: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="Swish" subtitle="Kunden skannar koden med Swish-appen" onClose={onClose}>
      <div className="space-y-4 text-center">
        <div className="mx-auto w-fit rounded-3xl border-2 border-line bg-white p-4 shadow-soft">
          <QRCodeSVG value={buildSwishPayload(total, 'Varmanshult gardsbutik')} size={Math.min(260, window.innerWidth - 110)} fgColor="#232322" />
        </div>
        <div className="text-4xl font-bold text-forest">{kr(total)}</div>
        <div className="text-sm text-ink/55">Swish-nummer {swishNumber}</div>
        <Button className="w-full" disabled={busy} onClick={async () => { setBusy(true); await onPaid(); setBusy(false); }}><Icon name="check" className="h-5 w-5" strokeWidth={2.6} />{busy ? 'Registrerar…' : 'Betalning mottagen'}</Button>
      </div>
    </Sheet>
  );
}

function CashPay({ total, onClose, onPaid }: { total: number; onClose: () => void; onPaid: (change: number) => void }) {
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const got = toNum(v);
  const change = round2(got - total);
  const quick = [...new Set([Math.ceil(total), Math.ceil(total / 50) * 50, Math.ceil(total / 100) * 100, Math.ceil(total / 500) * 500])].filter((x) => x >= total).slice(0, 4);
  return (
    <Sheet title="Kontant" subtitle={`Att betala ${kr(total)}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-linen p-3.5"><div className="text-xs text-ink/55">Mottaget</div><div className="text-2xl font-bold tabular-nums">{kr(got)}</div></div>
          <div className={cx('rounded-2xl p-3.5', got >= total ? 'bg-forest text-white' : 'bg-linen')}><div className={cx('text-xs', got >= total ? 'text-white/75' : 'text-ink/55')}>Växel tillbaka</div><div className="text-2xl font-bold tabular-nums">{got >= total ? kr(change) : '–'}</div></div>
        </div>
        <div className="flex flex-wrap gap-2">
          {quick.map((x) => <button key={x} type="button" onClick={() => setV(String(x))} className="min-h-[44px] flex-1 rounded-xl border border-line bg-white px-3 font-semibold">{x === total ? 'Jämnt' : kr(x)}</button>)}
        </div>
        <Keypad value={v} onChange={setV} decimals={false} />
        <Button className="w-full" disabled={busy || got < total} onClick={async () => { setBusy(true); await onPaid(change); setBusy(false); }}><Icon name="check" className="h-5 w-5" strokeWidth={2.6} />{busy ? 'Registrerar…' : 'Klart'}</Button>
      </div>
    </Sheet>
  );
}

function DoneSheet({ done, onNext }: { done: { id: string; nr: number; total: number; token?: string; method: PaymentMethod; change?: number }; onNext: () => void }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const url = done.token ? appUrl(`/kvitto/${done.token}`) : '';
  return (
    <Sheet onClose={onNext}>
      <div className="space-y-4 pt-2 text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-forest text-white"><Icon name="check" className="h-8 w-8" strokeWidth={2.8} /></div>
        <div>
          <h2 className="font-serif text-2xl font-semibold">Köp #{done.nr} klart</h2>
          <p className="text-ink/60">{kr(done.total)} · {done.method === 'swish' ? 'Swish' : 'Kontant'}{done.change ? ` · växel ${kr(done.change)}` : ''}</p>
        </div>
        {url && (
          <div className="rounded-2xl border border-line bg-linen p-4">
            <div className="mx-auto w-fit rounded-xl bg-white p-2.5 shadow-sm"><QRCodeSVG value={url} size={150} fgColor="#232322" /></div>
            <p className="mt-2 text-sm font-semibold">Kvitto i mobilen</p>
            <p className="text-xs text-ink/55">Kunden skannar koden med kameran</p>
          </div>
        )}
        <div className="flex gap-2">
          <input type="email" className={inputCls} placeholder="…eller mejla kvittot" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button variant="secondary" disabled={busy || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)} onClick={async () => {
            setBusy(true);
            try { await api.updateOrder(done.id, { customer_email: email.trim().toLowerCase() }); await api.sendReceipt(done.id); toast(`Kvitto skickat till ${email}`); setEmail(''); }
            catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte skicka', 'err'); }
            finally { setBusy(false); }
          }}><Icon name="mail" className="h-4 w-4" /></Button>
        </div>
        <Button className="w-full" onClick={onNext}>Nästa kund</Button>
      </div>
    </Sheet>
  );
}
