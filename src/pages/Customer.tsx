import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { daysUntilLabel, fmtDate, kr, pickupWindow, productLabel } from '../lib/format';
import { Button, Empty, Field, Sheet, Spinner, TopBar, cx, inputCls, toast } from '../components/ui';
import { Icon, type IconName } from '../components/icons';
import Logo from '../components/Logo';
import ProductCard from '../components/ProductCard';
import type { Batch, CategoryRow, Product, PublicData } from '../types/database';

const TONES = ['bg-frost-soft/80 border-frost/15', 'bg-ochre-soft border-ochre/20', 'bg-forest-soft border-forest/15', 'bg-terracotta-soft border-terracotta/15'];
const catId = (c: string) => 'kat-' + c.toLowerCase().replace(/[^a-zåäö]+/g, '-');

function InfoTile({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-linen/70 px-3.5 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-forest shadow-sm"><Icon name={icon} className="h-[18px] w-[18px]" /></span>
      <div className="min-w-0">
        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-ink/45">{label}</div>
        <div className="truncate text-sm font-semibold first-letter:uppercase">{value}</div>
      </div>
    </div>
  );
}

function Hero({ batch, count }: { batch: Batch; count: number }) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-line bg-white p-5 shadow-soft sm:p-7">
      <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-sand/80" />
      <div className="relative flex items-center gap-4 sm:gap-5">
        <Logo className="h-16 w-16 shrink-0 drop-shadow-sm sm:h-24 sm:w-24" />
        <div className="min-w-0 flex-1">
          <h1 className="font-serif text-[26px] font-semibold leading-[1.1] tracking-tight sm:text-4xl">Lamm och ägg från <span className="text-forest">Värmanshult Gård</span></h1>
          <p className="mt-1.5 text-sm text-ink/65 sm:text-[15px]">Boka här utan konto. Du betalar med Swish när du hämtar.</p>
        </div>
      </div>
      {count === 1 && (
        <div className="relative mt-4 flex flex-wrap gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-forest-soft px-3 py-1.5 font-semibold text-forest"><Icon name="pin" className="h-4 w-4" />{batch.location}</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sand px-3 py-1.5 font-semibold"><Icon name="calendar" className="h-4 w-4" /><span className="first-letter:uppercase">{fmtDate(batch.pickup_date)}</span></span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sand px-3 py-1.5 font-semibold"><Icon name="clock" className="h-4 w-4" />Kl. {pickupWindow(batch)}</span>
        </div>
      )}
    </section>
  );
}

function PickupPicker({ batches, selected, onSelect }: { batches: Batch[]; selected: string; onSelect: (id: string) => void }) {
  return (
    <section>
      <h2 className="font-serif text-2xl font-semibold">Var och när vill du hämta?</h2>
      <p className="mb-3 mt-0.5 text-sm text-ink/60">Välj utlämning först. Sortimentet kan skilja sig mellan tillfällena.</p>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {batches.map((b) => {
          const on = b.id === selected;
          const d = new Date(b.pickup_date + 'T12:00:00');
          return (
            <button key={b.id} onClick={() => onSelect(b.id)} aria-pressed={on}
              className={cx('flex items-center gap-3.5 rounded-2xl border bg-white p-3.5 text-left shadow-soft transition',
                on ? 'border-forest ring-4 ring-forest/10' : 'border-line hover:border-ink/25')}>
              <div className={cx('grid h-14 w-14 shrink-0 place-items-center rounded-xl text-center leading-none transition', on ? 'bg-forest text-white' : 'bg-sand text-ink')}>
                <div>
                  <div className="text-[10px] font-semibold uppercase">{d.toLocaleDateString('sv-SE', { weekday: 'short' }).replace('.', '')}</div>
                  <div className="text-xl font-bold">{d.getDate()}</div>
                  <div className="text-[10px] font-semibold uppercase">{d.toLocaleDateString('sv-SE', { month: 'short' }).replace('.', '')}</div>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{b.location}</div>
                <div className="text-sm text-ink/60">Kl. {pickupWindow(b)} · {daysUntilLabel(b.pickup_date).toLowerCase()}</div>
              </div>
              <span className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition', on ? 'border-forest bg-forest text-white' : 'border-line')}>
                {on && <Icon name="check" className="h-3.5 w-3.5" strokeWidth={3} />}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function SubscribeCard({ big }: { big?: boolean }) {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <section className={cx('rounded-3xl border border-line bg-white p-5 shadow-soft', big && 'sm:p-7')}>
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-forest-soft text-forest"><Icon name="mail" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-xl font-semibold">{big ? 'Få besked när nästa utlämning öppnar' : 'Vill du veta när vi kommer nästa gång?'}</h2>
          <p className="text-sm text-ink/60">Ett mejl när bokningen öppnar. Inget annat, och du kan avregistrera dig när som helst.</p>
        </div>
      </div>
      {done ? <p className="mt-3 rounded-xl bg-forest-soft px-4 py-3 text-sm font-semibold text-forest">Tack! Vi hör av oss när nästa utlämning öppnar.</p> : (
        <form className="mt-3 flex gap-2" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true);
          try { await api.subscribe(email); setDone(true); } catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte spara', 'err'); }
          setBusy(false);
        }}>
          <input required type="email" autoComplete="email" className={inputCls} placeholder="din@epost.se" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" disabled={busy} className="shrink-0">Anmäl</Button>
        </form>
      )}
    </section>
  );
}

function WaitlistSheet({ p, onClose }: { p: Product; onClose: () => void }) {
  const [v, setV] = useState({ name: '', email: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <Sheet title="Meddela mig" subtitle={`${productLabel(p).title} är slutsåld just nu`} onClose={onClose}>
      {done ? (
        <div className="space-y-4 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-forest-soft text-forest"><Icon name="check" className="h-7 w-7" strokeWidth={2.6} /></div>
          <p>Du står på väntelistan. Vi mejlar dig om det kommer in fler.</p>
          <Button className="w-full" onClick={onClose}>Stäng</Button>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true);
          try { await api.joinWaitlist(p.id, v.email, v.name); setDone(true); } catch (err) { toast(err instanceof Error ? err.message : 'Kunde inte spara', 'err'); }
          setBusy(false);
        }}>
          <p className="text-sm text-ink/65">Lämna din e-post så hör vi av oss om varan blir tillgänglig igen till den här utlämningen.</p>
          <Field label="Namn (valfritt)"><input className={inputCls} autoComplete="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="E-post *"><input required type="email" autoComplete="email" className={inputCls} value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
          <Button type="submit" disabled={busy} className="w-full">{busy ? 'Sparar…' : 'Meddela mig'}</Button>
        </form>
      )}
    </Sheet>
  );
}

export default function Customer() {
  const nav = useNavigate();
  const [data, setData] = useState<PublicData | null>(null);
  const [error, setError] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '', notes: '' });
  const [subscribe, setSubscribe] = useState(false);
  const [notifyP, setNotifyP] = useState<Product | null>(null);
  const [params] = useSearchParams();
  const [reorder, setReorder] = useState<{ name: string; quantity: number }[] | null>(null);
  const [reorderHidden, setReorderHidden] = useState(false);
  useEffect(() => {
    let token = params.get('igen');
    if (!token) { try { token = localStorage.getItem('vg-last-token'); } catch { token = null; } }
    if (token) api.reorderItems(token).then((x) => setReorder(x.length ? x : null)).catch(() => {});
  }, [params]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    try { setData(await api.getPublic()); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Kunde inte hämta data'); }
  }, []);

  useEffect(() => {
    void load();
    const unsub = api.subscribeProducts(() => void load());
    const t = setInterval(() => void load(), 20000);
    return () => { unsub(); clearInterval(t); };
  }, [load]);

  const batches = data?.batches ?? [];
  const batch = batches.find((b) => b.id === selectedId) ?? batches[0];
  const products = (data?.products ?? []).filter((p) => p.batch_id === batch?.id);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lines = Object.entries(qty).filter(([, q]) => q > 0).map(([id, q]) => ({ p: byId.get(id)!, q })).filter((l) => l.p);
  const total = lines.reduce((s, l) => s + l.p.price * l.q, 0);
  const count = lines.reduce((s, l) => s + l.q, 0);
  const known = new Set((data?.categories ?? []).map((c) => c.name));
  const extra: CategoryRow[] = [...new Set(products.map((p) => p.category).filter((c) => !known.has(c)))]
    .map((name, i) => ({ id: 'x' + i, name, emoji: null, info_text: null, sort_order: 999 }));
  const cats = [...(data?.categories ?? []), ...extra].filter((c) => products.some((p) => p.category === c.name));

  const change = (p: Product, d: number) =>
    setQty((cur) => ({ ...cur, [p.id]: Math.max(0, Math.min(p.stock_remaining, (cur[p.id] ?? 0) + d)) }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!batch) return;
    setBusy(true); setFormError('');
    try {
      const r = await api.createOrder({
        batch_id: batch.id, ...form, subscribe,
        items: lines.map((l) => ({ product_id: l.p.id, quantity: l.q })),
      });
      if (r.public_token) { try { localStorage.setItem('vg-last-token', r.public_token); } catch { /* ignore */ } }
      const summary = {
        order_number: r.order_number, total: r.total_amount, name: form.name, email: form.email,
        batch, items: lines.map((l) => ({ name: productLabel(l.p).title, q: l.q, price: l.p.price })),
      };
      try { sessionStorage.setItem('vg-last-order', JSON.stringify(summary)); } catch { /* ignore */ }
      nav('/bekraftelse', { state: summary });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Något gick fel');
      void load();
    } finally { setBusy(false); }
  }

  // Beställ igen: matcha förra beställningen mot sortimentet här
  const reorderMatches = (reorder ?? []).map((x) => ({ x, p: products.find((p) => p.name === x.name && p.stock_remaining > 0) })).filter((m) => m.p) as { x: { name: string; quantity: number }; p: Product }[];
  const applyReorder = () => {
    setQty((cur) => { const n = { ...cur }; reorderMatches.forEach(({ x, p }) => { n[p.id] = Math.min(p.stock_remaining, x.quantity); }); return n; });
    setReorderHidden(true);
    toast(`${reorderMatches.length} ${reorderMatches.length === 1 ? 'vara' : 'varor'} i korgen`);
  };

  // Byt utlämning: flytta med varor som finns även där (matchas på namn)
  const selectBatch = (id: string) => {
    if (!data || id === batch?.id) return;
    const next = data.products.filter((p) => p.batch_id === id);
    let moved = 0; let dropped = 0;
    const nq: Record<string, number> = {};
    lines.forEach(({ p, q }) => {
      const m = next.find((x) => x.name === p.name && x.stock_remaining > 0);
      if (m) { nq[m.id] = Math.min(q, m.stock_remaining); moved++; } else dropped++;
    });
    setSelectedId(id); setQty(nq);
    if (dropped) toast(`${dropped} ${dropped === 1 ? 'vara finns' : 'varor finns'} inte på den utlämningen och togs bort ur korgen`, 'warn');
    else if (moved) toast('Varukorgen följde med');
  };

  return (
    <div className="min-h-dvh pb-32">
      <TopBar right={
        <Link to="/admin" aria-label="Admin" title="Admin"
          className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-white text-ink/60 shadow-sm transition hover:rotate-45 hover:text-forest">
          <Icon name="gear" />
        </Link>
      } />
      <main className="mx-auto max-w-5xl space-y-6 px-4 pt-5">
        {!data && !error && <Spinner />}
        {error && <Empty icon="x" title="Något gick fel" text={error} />}
        {data && !batch && (
          <>
            <Empty icon="calendar" title="Ingen bokning öppen just nu" text="Nästa utlämning läggs upp här." />
            <SubscribeCard big />
          </>
        )}

        {batch && (
          <>
            <Hero batch={batch} count={batches.length} />
            {batches.length > 1 && <PickupPicker batches={batches} selected={batch.id} onSelect={selectBatch} />}
            {reorderMatches.length > 0 && !reorderHidden && count === 0 && (
              <div className="fade-in flex flex-wrap items-center gap-3 rounded-2xl border border-forest/20 bg-forest-soft p-4">
                <span className="text-2xl">👋</span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">Välkommen tillbaka!</div>
                  <div className="text-sm text-ink/70">Vill du beställa samma som förra gången? {reorderMatches.length} av {reorder!.length} varor finns här.</div>
                </div>
                <div className="flex w-full gap-2 sm:w-auto">
                  <Button size="md" className="flex-1 sm:flex-none" onClick={applyReorder}>Lägg i korgen</Button>
                  <button onClick={() => setReorderHidden(true)} aria-label="Stäng" className="grid h-11 w-11 place-items-center rounded-xl text-ink/50 hover:bg-white/60"><Icon name="x" className="h-4 w-4" /></button>
                </div>
              </div>
            )}

            {cats.length > 1 && (
              <nav className="no-scrollbar sticky top-16 z-30 -mx-4 flex gap-2 overflow-x-auto bg-linen/90 px-4 py-2.5 backdrop-blur-md">
                {cats.map((c) => (
                  <a key={c.id} href={`#${catId(c.name)}`}
                    onClick={(e) => { e.preventDefault(); document.getElementById(catId(c.name))?.scrollIntoView({ behavior: 'smooth' }); }}
                    className="whitespace-nowrap rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold text-ink/75 shadow-sm hover:border-ink/30">
                    {c.emoji && <span className="mr-1">{c.emoji}</span>}{c.name}
                  </a>
                ))}
              </nav>
            )}

            {cats.map((cat, ci) => (
              <section key={cat.id} id={catId(cat.name)} className="scroll-mt-32">
                <h2 className="font-serif text-2xl font-semibold">{cat.name}</h2>
                {cat.info_text ? (
                  <div className={cx('mb-4 mt-2 inline-flex items-start gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium text-ink/80', TONES[ci % TONES.length])}>
                    {cat.emoji && <span>{cat.emoji}</span>}<span>{cat.info_text}</span>
                  </div>
                ) : <div className="h-3" />}
                <div className="grid items-start gap-3.5 md:grid-cols-2">
                  {products.filter((p) => p.category === cat.name).map((p) => <ProductCard key={p.id} p={p} q={qty[p.id] ?? 0} change={change} onNotify={setNotifyP} />)}
                </div>
              </section>
            ))}

            <SubscribeCard />
            <p className="pb-4 pt-2 text-center text-xs text-ink/45">Värmanshult Gård · Alla priser inkl. moms · <Link to="/admin" className="underline-offset-2 hover:underline">Personal</Link></p>
          </>
        )}
      </main>

      <div className={cx('no-print fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition duration-300',
        count > 0 ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-full opacity-0')}>
        <div className="mx-auto flex max-w-5xl items-center gap-3 rounded-2xl bg-ink p-2 pl-3 text-white shadow-lifted">
          <div className="relative grid h-11 w-11 place-items-center rounded-xl bg-white/10">
            <Icon name="bag" />
            <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-forest-light px-1 text-[11px] font-bold">{count}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-white/55">{count} {count === 1 ? 'vara vald' : 'varor valda'}</div>
            <div className="text-lg font-bold leading-tight">{kr(total)}</div>
          </div>
          <Button onClick={() => setOpen(true)} className="!bg-forest-light hover:!bg-forest">
            Gå till bokning <Icon name="arrow" className="h-4 w-4" strokeWidth={2.2} />
          </Button>
        </div>
      </div>

      {notifyP && <WaitlistSheet p={notifyP} onClose={() => setNotifyP(null)} />}
      {open && batch && (
        <Sheet title="Slutför din bokning" onClose={() => setOpen(false)}
          subtitle={<span className="inline-flex flex-wrap gap-x-3"><span>📍 {batch.location}</span><span className="first-letter:uppercase">🗓 {fmtDate(batch.pickup_date)} · kl. {pickupWindow(batch)}</span></span>}>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2 rounded-2xl border border-line bg-linen p-4">
              {lines.map((l) => (
                <div key={l.p.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium">{l.q} × {productLabel(l.p).title}</span>
                  <span className="font-semibold text-ink/85">{kr(l.p.price * l.q)}</span>
                </div>
              ))}
              <div className="mt-2 flex items-center justify-between border-t border-line pt-2.5 font-bold">
                <span>Totalt att betala</span><span className="text-lg">{kr(total)}</span>
              </div>
            </div>
            <Field label="Ditt namn *"><input required className={inputCls} autoComplete="name" placeholder="T.ex. Sofia Andersson" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Mobilnummer *"><input required type="tel" inputMode="tel" autoComplete="tel" className={inputCls} placeholder="070-123 45 67" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
              <Field label="E-post (för kvitto) *"><input required type="email" autoComplete="email" className={inputCls} placeholder="sofia@exempel.se" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            </div>
            <Field label="Kommentar (valfritt)"><textarea rows={2} className={inputCls + ' py-3'} placeholder="T.ex. om någon annan hämtar åt dig…" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-white px-3.5 py-3 text-sm">
              <input type="checkbox" checked={subscribe} onChange={(e) => setSubscribe(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#3B5240]" />
              <span>Mejla mig när nästa utlämning öppnar</span>
            </label>
            {formError && <div className="rounded-xl border border-terracotta/25 bg-terracotta-soft p-3 text-sm font-medium text-terracotta">{formError}</div>}
            <Button type="submit" disabled={busy} className="w-full">{busy ? 'Skickar…' : <>Skicka bokning · {kr(total)}</>}</Button>
            <p className="text-center text-[11px] text-ink/50">Ingen betalning nu. Du Swishar eller betalar på plats vid utlämningen.</p>
          </form>
        </Sheet>
      )}
    </div>
  );
}
