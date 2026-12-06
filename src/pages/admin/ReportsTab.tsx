import { useEffect, useMemo, useState } from 'react';
import { lineTotal, productLabel, shortDate } from '../../lib/format';
import type { Batch } from '../../types/database';
import { api } from '../../lib/api';
import { kr } from '../../lib/format';
import {
  ACC_LABEL, DEFAULT_SETTINGS, csv, download, sie4, summarize, totals, vouchers,
  type BookkeepingSettings, type Method, type ReportOrder,
} from '../../lib/reports';
import { Button, Empty, Field, Segmented, Sheet, Spinner, cx, inputCls, toast } from '../../components/ui';
import { Icon } from '../../components/icons';
import Logo from '../../components/Logo';

type Period = 'month' | 'year';
const n2 = (n: number) => n.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();
const monthName = (y: number, m: number, style: 'long' | 'short' = 'long') => new Date(y, m - 1, 1).toLocaleDateString('sv-SE', { month: style, ...(style === 'long' ? { year: 'numeric' } : {}) }).replace('.', '');
const range = (p: Period, y: number, m: number): [string, string] =>
  p === 'year' ? [`${y}-01-01`, `${y}-12-31`] : [`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(lastDay(y, m))}`];

function SalesView() {
  const now = new Date();
  const [orders, setOrders] = useState<ReportOrder[] | null>(null);
  const [settings, setSettings] = useState<BookkeepingSettings>(DEFAULT_SETTINGS);
  const [period, setPeriod] = useState<Period>('month');
  const [y, setY] = useState(now.getFullYear());
  const [m, setM] = useState(now.getMonth() + 1);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    void Promise.all([api.listAllOrders(), api.getSetting<Partial<BookkeepingSettings>>('bookkeeping')])
      .then(([o, s]) => { setOrders(o); if (s) setSettings({ ...DEFAULT_SETTINGS, ...s, acc: { ...DEFAULT_SETTINGS.acc, ...(s.acc ?? {}) } }); })
      .catch((e) => { toast(e instanceof Error ? e.message : 'Kunde inte hämta ordrar', 'err'); setOrders([]); });
  }, []);

  const [from, to] = range(period, y, m);
  const sum = useMemo(() => (orders ? summarize(orders, settings, from, to) : null), [orders, settings, from, to]);
  const prev = useMemo(() => {
    if (!orders) return null;
    const [pf, pt] = period === 'year' ? range('year', y - 1, 1) : range('month', m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1);
    return summarize(orders, settings, pf, pt);
  }, [orders, settings, period, y, m]);
  const series = useMemo(() => {
    if (!orders) return [];
    return Array.from({ length: 12 }, (_, k) => {
      const d = period === 'year' ? new Date(y, k, 1) : new Date(y, m - 12 + k, 1);
      const yy = d.getFullYear(); const mm = d.getMonth() + 1;
      const [f, t] = range('month', yy, mm);
      return { y: yy, m: mm, gross: summarize(orders, settings, f, t).gross };
    });
  }, [orders, settings, period, y, m]);
  const vs = useMemo(() => (sum ? vouchers(sum, settings) : []), [sum, settings]);
  const tot = useMemo(() => totals(vs), [vs]);
  // Obetalt som inte syns med kontantmetoden
  const pendingUnpaid = useMemo(() => (orders ?? []).filter((o) => o.payment_status === 'unpaid' && o.pickup_date >= from && o.pickup_date <= to), [orders, from, to]);

  if (!orders || !sum || !prev) return <Spinner />;

  const step = (d: -1 | 1) => {
    if (period === 'year') return setY(y + d);
    const t = new Date(y, m - 1 + d, 1); setY(t.getFullYear()); setM(t.getMonth() + 1);
  };
  const label = period === 'year' ? String(y) : monthName(y, m);
  const fileTag = period === 'year' ? String(y) : `${y}-${pad(m)}`;
  const delta = prev.gross ? Math.round(((sum.gross - prev.gross) / prev.gross) * 100) : null;
  const vatTotal = Object.values(sum.vat).reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...series.map((s) => s.gross));
  const debit = tot.reduce((a, l) => a + l.debit, 0);
  const credit = tot.reduce((a, l) => a + l.credit, 0);
  const balanced = Math.abs(debit - credit) < 0.005;
  const topMax = Math.max(1, ...sum.products.map((p) => p.gross));
  const methods: [string, number, string][] = [['Swish', sum.byMethod.swish, 'bg-forest'], ['Kontant', sum.byMethod.cash, 'bg-ochre'], ['Faktura', sum.byMethod.invoice, 'bg-frost']];
  const methodMax = Math.max(1, ...methods.map((x) => x[1]));

  const copyKontering = async () => {
    const lines = [`Kontering ${label} (${settings.method === 'kontant' ? 'kontantmetoden' : 'faktureringsmetoden'})`, 'Konto\tBenämning\tDebet\tKredit',
      ...tot.map((l) => `${l.acc}\t${l.name}\t${l.debit ? n2(l.debit) : ''}\t${l.credit ? n2(l.credit) : ''}`)];
    try { await navigator.clipboard.writeText(lines.join('\n')); toast('Konteringen är kopierad'); } catch { toast('Kunde inte kopiera', 'warn'); }
  };

  return (
    <div className="print-area space-y-5">
      {/* Huvud */}
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 shadow-soft sm:flex-row sm:items-center">
        <div className="flex items-center gap-1">
          <button onClick={() => step(-1)} aria-label="Föregående" className="no-print grid h-10 w-10 place-items-center rounded-xl text-ink/60 hover:bg-sand"><Icon name="arrow" className="h-4 w-4 rotate-180" /></button>
          <div className="min-w-[170px] text-center">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-ink/45">Försäljning</div>
            <div className="font-serif text-xl font-semibold first-letter:uppercase">{label}</div>
          </div>
          <button onClick={() => step(1)} aria-label="Nästa" className="no-print grid h-10 w-10 place-items-center rounded-xl text-ink/60 hover:bg-sand"><Icon name="arrow" className="h-4 w-4" /></button>
        </div>
        <div className="no-print flex flex-1 flex-wrap items-center gap-2 sm:justify-end">
          <Segmented value={period} onChange={setPeriod} options={[['month', 'Månad'], ['year', 'År']] as const} />
          <button onClick={() => setShowSettings(true)} className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 text-sm font-semibold text-ink/70 hover:border-ink/30">
            <Icon name="gear" className="h-4 w-4" />{settings.method === 'kontant' ? 'Kontantmetoden' : 'Faktureringsmetoden'}
          </button>
        </div>
      </div>

      {/* Utskriftshuvud */}
      <div className="hidden items-center gap-3 print:flex">
        <Logo className="h-14 w-14" />
        <div><div className="font-serif text-xl font-bold">{settings.company} – månadsrapport</div><div className="text-sm">{label}{settings.orgnr && ` · Org.nr ${settings.orgnr}`} · {settings.method === 'kontant' ? 'Kontantmetoden' : 'Faktureringsmetoden'}</div></div>
      </div>

      {/* KPI */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl bg-forest p-4 text-white shadow-soft">
          <div className="text-xs font-medium text-white/70">Försäljning inkl. moms</div>
          <div className="mt-1 text-2xl font-bold">{kr(sum.gross)}</div>
          <div className="mt-0.5 text-xs text-white/70">
            {delta === null ? 'Ingen jämförelse' : <><span className={cx('font-bold', delta >= 0 ? 'text-emerald-300' : 'text-[#F5B8AC]')}>{delta >= 0 ? '▲' : '▼'} {Math.abs(delta)} %</span> mot {period === 'year' ? 'förra året' : 'förra månaden'}</>}
          </div>
        </div>
        <Kpi label="Netto exkl. moms" value={kr(sum.net)} sub="Intäkt att bokföra" />
        <Kpi label="Utgående moms" value={kr(vatTotal)} sub={Object.entries(sum.vat).map(([r, v]) => `${r} %: ${kr(v)}`).join(' · ') || '–'} />
        <Kpi label="Ordrar" value={String(sum.orders.length)} sub={sum.orders.length ? `Snitt ${kr(sum.gross / sum.orders.length)}` : '–'} />
      </div>

      {/* Graf */}
      <section className="rounded-2xl border border-line bg-white p-4 shadow-soft sm:p-5">
        <div className="mb-4 flex items-baseline justify-between">
          <h3 className="font-serif text-lg font-semibold">{period === 'year' ? `Månad för månad ${y}` : 'Senaste 12 månaderna'}</h3>
          <span className="text-xs text-ink/50">inkl. moms</span>
        </div>
        <div className="flex h-44 items-end gap-1.5 sm:gap-2.5">
          {series.map((s) => {
            const active = period === 'month' ? s.y === y && s.m === m : s.m === m;
            return (
              <button key={`${s.y}-${s.m}`} onClick={() => { setY(s.y); setM(s.m); setPeriod('month'); }}
                className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${monthName(s.y, s.m)}: ${kr(s.gross)}`}>
                <span className={cx('text-[10px] font-semibold tabular-nums transition', active ? 'text-forest' : 'text-transparent group-hover:text-ink/60')}>{s.gross ? Math.round(s.gross / 100) / 10 + 'k' : ''}</span>
                <div className={cx('w-full rounded-t-lg transition-all', active ? 'bg-forest' : 'bg-forest/20 group-hover:bg-forest/40')} style={{ height: `${Math.max(s.gross ? 4 : 1.5, (s.gross / max) * 100)}%` }} />
                <span className={cx('text-[10px] font-semibold capitalize', active ? 'text-ink' : 'text-ink/45')}>{monthName(s.y, s.m, 'short')}</span>
              </button>
            );
          })}
        </div>
      </section>

      {sum.orders.length === 0 ? (
        <Empty icon="chart" title={`Ingen försäljning ${period === 'year' ? 'under ' + y : 'i ' + label}`} text={settings.method === 'kontant' ? 'Med kontantmetoden räknas ordrar när de är betalda.' : 'Med faktureringsmetoden räknas ordrar när de är utlämnade.'} />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <section className="rounded-2xl border border-line bg-white p-4 shadow-soft sm:p-5">
              <h3 className="mb-3 font-serif text-lg font-semibold">Mest sålda</h3>
              <div className="space-y-2.5">
                {sum.products.slice(0, 8).map((p, i) => (
                  <div key={p.name}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate"><span className="mr-2 inline-block w-4 text-right text-xs font-bold text-ink/35">{i + 1}</span>{p.name}</span>
                      <span className="shrink-0 tabular-nums"><span className="text-ink/50">{p.qty} st · </span><b>{kr(p.gross)}</b></span>
                    </div>
                    <div className="ml-6 mt-1 h-1.5 overflow-hidden rounded-full bg-sand"><div className="h-full rounded-full bg-forest/70" style={{ width: `${(p.gross / topMax) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-4">
              <div className="rounded-2xl border border-line bg-white p-4 shadow-soft sm:p-5">
                <h3 className="mb-3 font-serif text-lg font-semibold">Betalsätt</h3>
                <div className="space-y-3">
                  {methods.map(([l, v, c]) => (
                    <div key={l}>
                      <div className="flex justify-between text-sm"><span>{l}</span><b className="tabular-nums">{kr(v)}</b></div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-sand"><div className={cx('h-full rounded-full', c)} style={{ width: `${(v / methodMax) * 100}%` }} /></div>
                    </div>
                  ))}
                </div>
              </div>
              {(settings.method === 'faktura' ? sum.unpaidN > 0 : pendingUnpaid.length > 0) && (
                <div className="rounded-2xl border border-honey/25 bg-honey-soft p-4 text-sm text-honey">
                  <div className="font-bold">
                    {settings.method === 'faktura'
                      ? `${sum.unpaidN} obetalda · ${kr(sum.unpaid)} som kundfordran`
                      : `${pendingUnpaid.length} obetalda ordrar · ${kr(pendingUnpaid.reduce((a, o) => a + o.total_amount, 0))}`}
                  </div>
                  <div className="mt-0.5 text-honey/90">{settings.method === 'faktura' ? 'Bokas på kundfordringar tills de betalas.' : 'Räknas in i den månad de blir betalda.'}</div>
                </div>
              )}
            </section>
          </div>

          {/* Bokföring */}
          <section className="rounded-2xl border border-line bg-white shadow-soft">
            <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="flex-1">
                <h3 className="font-serif text-lg font-semibold">Bokföringsunderlag</h3>
                <p className="text-xs text-ink/55">Konteringsförslag enligt BAS · {vs.length} verifikationer (en per försäljningsdag)</p>
              </div>
              <div className="no-print flex flex-wrap gap-2">
                <Button size="md" onClick={() => { download(sie4(vs, settings, from, to), `varmanshult-${fileTag}.se`); toast('SIE4-filen är nedladdad'); }}><Icon name="download" className="h-4 w-4" />SIE4</Button>
                <Button size="md" variant="secondary" onClick={() => { download(csv(sum), `varmanshult-ordrar-${fileTag}.csv`); toast('CSV-filen är nedladdad'); }}><Icon name="download" className="h-4 w-4" />Excel (CSV)</Button>
                <Button size="md" variant="secondary" onClick={copyKontering}><Icon name="copy" className="h-4 w-4" />Kopiera</Button>
                <Button size="md" variant="secondary" onClick={() => window.print()}><Icon name="print" className="h-4 w-4" /><span className="hidden sm:inline">Skriv ut</span></Button>
              </div>
            </div>
            <div className="overflow-x-auto p-4 sm:p-5">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-ink/45">
                  <th className="pb-2 pr-3">Konto</th><th className="hidden pb-2 pr-3 sm:table-cell">Benämning</th><th className="pb-2 pr-3 text-right">Debet</th><th className="pb-2 text-right">Kredit</th>
                </tr></thead>
                <tbody>
                  {tot.map((l) => (
                    <tr key={l.acc} className="border-t border-line/70">
                      <td className="py-2 pr-3 font-semibold tabular-nums">{l.acc}<div className="text-[11px] font-normal text-ink/55 sm:hidden">{l.name}</div></td>
                      <td className="hidden py-2 pr-3 text-ink/75 sm:table-cell">{l.name}</td>
                      <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{l.debit ? n2(l.debit) : ''}</td>
                      <td className="whitespace-nowrap py-2 text-right tabular-nums">{l.credit ? n2(l.credit) : ''}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-ink/80 font-bold">
                    <td className="py-2.5 pr-3 sm:hidden"><span className={cx('text-xs', balanced ? 'text-forest' : 'text-terracotta')}>{balanced ? '✓ Balans' : 'Obalans'}</span></td>
                    <td className="hidden py-2.5 pr-3 sm:table-cell" colSpan={2}>
                      <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs', balanced ? 'bg-forest-soft text-forest' : 'bg-terracotta-soft text-terracotta')}>
                        {balanced ? <><Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.6} />Balanserar</> : 'Balanserar inte'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums">{n2(debit)}</td>
                    <td className="whitespace-nowrap py-2.5 text-right tabular-nums">{n2(credit)}</td>
                  </tr>
                </tbody>
              </table>

              <details className="group mt-4 rounded-xl border border-line">
                <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-semibold">
                  Verifikationer per dag ({vs.length})<Icon name="chevron" className="h-4 w-4 text-ink/45 transition group-open:rotate-180" />
                </summary>
                <div className="space-y-3 border-t border-line p-4">
                  {vs.map((v) => (
                    <div key={v.date} className="rounded-lg bg-linen p-3">
                      <div className="mb-1.5 flex justify-between text-xs font-bold"><span>{v.date}</span><span className="tabular-nums">{n2(v.lines.reduce((a, l) => a + l.debit, 0))} kr</span></div>
                      {v.lines.map((l, i) => (
                        <div key={i} className="grid grid-cols-[3.5rem_1fr_5.5rem_5.5rem] gap-2 text-xs tabular-nums">
                          <span className="font-semibold">{l.acc}</span><span className="truncate text-ink/65">{l.name}</span>
                          <span className="text-right">{l.debit ? n2(l.debit) : ''}</span><span className="text-right">{l.credit ? n2(l.credit) : ''}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </details>

              <details className="group mt-3 rounded-xl border border-line">
                <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-semibold">
                  Ordrar i perioden ({sum.orders.length})<Icon name="chevron" className="h-4 w-4 text-ink/45 transition group-open:rotate-180" />
                </summary>
                <div className="overflow-x-auto border-t border-line">
                  <table className="w-full min-w-[520px] text-xs">
                    <tbody>
                      {sum.orders.map((o) => (
                        <tr key={o.id} className="border-b border-line/60 last:border-0">
                          <td className="px-4 py-2 tabular-nums">{o.date}</td>
                          <td className="py-2 pr-3 font-semibold">#{o.order_number}</td>
                          <td className="py-2 pr-3">{o.customer_name}</td>
                          <td className="py-2 pr-3 text-ink/60">{o.payment_status === 'paid' ? { swish: 'Swish', cash: 'Kontant', invoice: 'Faktura' }[o.payment_method] : 'Obetald'}</td>
                          <td className="px-4 py-2 text-right font-semibold tabular-nums">{kr(o.gross)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
              <p className="mt-3 text-[11px] text-ink/45">Konteringen är ett förslag. Stäm av kontoplan och metod med din redovisningskonsult. SIE4-filen kan importeras i de flesta svenska bokföringsprogram.</p>
            </div>
          </section>
        </>
      )}

      {showSettings && <SettingsSheet value={settings} onClose={() => setShowSettings(false)} onSaved={(s) => { setSettings(s); setShowSettings(false); }} />}
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 shadow-soft">
      <div className="text-xs font-medium text-ink/55">{label}</div>
      <div className="mt-1 text-xl font-bold sm:text-2xl">{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-ink/50">{sub}</div>}
    </div>
  );
}

function SettingsSheet({ value, onClose, onSaved }: { value: BookkeepingSettings; onClose: () => void; onSaved: (s: BookkeepingSettings) => void }) {
  const [v, setV] = useState(value);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api.saveSetting('bookkeeping', v); toast('Inställningarna är sparade'); onSaved(v); }
    catch (e) { toast(e instanceof Error ? e.message : 'Kunde inte spara', 'err'); setBusy(false); }
  };
  const methods: [Method, string, string][] = [
    ['kontant', 'Kontantmetoden', 'Intäkten bokförs när kunden betalar. Vanligast för mindre företag.'],
    ['faktura', 'Faktureringsmetoden', 'Intäkten bokförs vid utlämning, obetalt bokas som kundfordran.'],
  ];
  return (
    <Sheet title="Bokföringsinställningar" subtitle="Sparas i Supabase" onClose={onClose} wide>
      <div className="space-y-5">
        <div className="grid gap-2 sm:grid-cols-2">
          {methods.map(([k, t, d]) => (
            <button key={k} type="button" onClick={() => setV({ ...v, method: k })}
              className={cx('rounded-2xl border p-4 text-left transition', v.method === k ? 'border-forest bg-forest-soft ring-2 ring-forest/20' : 'border-line bg-white hover:border-ink/30')}>
              <div className="flex items-center gap-2 font-semibold">
                <span className={cx('grid h-5 w-5 place-items-center rounded-full border-2', v.method === k ? 'border-forest' : 'border-line')}>{v.method === k && <span className="h-2.5 w-2.5 rounded-full bg-forest" />}</span>{t}
              </div>
              <p className="mt-1 pl-7 text-xs text-ink/60">{d}</p>
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Företagsnamn"><input className={inputCls} value={v.company} onChange={(e) => setV({ ...v, company: e.target.value })} /></Field>
          <Field label="Org.nr" hint="Med i SIE-filen"><input className={inputCls} placeholder="ÅÅMMDD-XXXX" value={v.orgnr} onChange={(e) => setV({ ...v, orgnr: e.target.value })} /></Field>
        </div>
        <div>
          <div className="mb-2 text-xs font-semibold text-ink/75">Konton (BAS)</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(ACC_LABEL) as (keyof BookkeepingSettings['acc'])[]).map((k) => (
              <label key={k} className="rounded-xl border border-line bg-linen p-2.5">
                <span className="block truncate text-[11px] font-medium text-ink/60">{ACC_LABEL[k]}</span>
                <input inputMode="numeric" maxLength={4} className="mt-1 w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-sm font-bold tabular-nums focus:border-forest focus:outline-none"
                  value={v.acc[k]} onChange={(e) => setV({ ...v, acc: { ...v.acc, [k]: e.target.value.replace(/\D/g, '') } })} />
              </label>
            ))}
          </div>
          <button type="button" onClick={() => setV({ ...v, acc: DEFAULT_SETTINGS.acc })} className="mt-2 text-xs font-semibold text-ink/50 hover:text-ink">Återställ standardkonton</button>
        </div>
        <Button className="w-full" disabled={busy} onClick={save}>{busy ? 'Sparar…' : 'Spara inställningar'}</Button>
      </div>
    </Sheet>
  );
}

/* =====================================================================
   STATISTIK: UTLÄMNINGAR OCH PRODUKTER
   ===================================================================== */
type StatView = 'sales' | 'batches' | 'products';

export default function ReportsTab({ onOpenBatch }: { onOpenBatch?: (id: string) => void }) {
  const [view, setView] = useState<StatView>('sales');
  return (
    <div className="space-y-4">
      <Segmented value={view} onChange={setView} className="w-full sm:w-auto"
        options={[['sales', 'Försäljning & bokföring'], ['batches', 'Per utlämning'], ['products', 'Produkter']] as const} />
      {view === 'sales' && <SalesView />}
      {view !== 'sales' && <Compare view={view} onOpenBatch={onOpenBatch} />}
    </div>
  );
}

function Compare({ view, onOpenBatch }: { view: 'batches' | 'products'; onOpenBatch?: (id: string) => void }) {
  const [data, setData] = useState<{ orders: ReportOrder[]; batches: Batch[] } | null>(null);
  const [place, setPlace] = useState('all');
  useEffect(() => { void Promise.all([api.listAllOrders(), api.listBatches()]).then(([orders, batches]) => setData({ orders, batches: batches.filter((b) => b.kind !== 'shop') })); }, []);
  if (!data) return <Spinner />;

  const places = [...new Set(data.batches.map((b) => b.location))];
  const batches = data.batches.filter((b) => place === 'all' || b.location === place).sort((a, b) => b.pickup_date.localeCompare(a.pickup_date));
  const stats = batches.map((b) => {
    const os = data.orders.filter((o) => o.batch_id === b.id);
    const gross = os.reduce((s, o) => s + o.items.reduce((t, i) => t + lineTotal(i), 0), 0);
    const prod = new Map<string, number>(); os.forEach((o) => o.items.forEach((i) => prod.set(i.product_name, (prod.get(i.product_name) ?? 0) + i.quantity)));
    const top = [...prod.entries()].sort((a, c) => c[1] - a[1])[0];
    return { b, n: os.length, gross, picked: os.filter((o) => o.pickup_status === 'picked_up').length, top, prod };
  });
  const maxGross = Math.max(1, ...stats.map((x) => x.gross));

  const placeChips = places.length > 1 && (
    <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
      {['all', ...places].map((p) => (
        <button key={p} onClick={() => setPlace(p)} className={cx('min-h-[40px] whitespace-nowrap rounded-full border px-4 text-sm font-semibold', place === p ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink/70')}>
          {p === 'all' ? 'Alla platser' : p}
        </button>
      ))}
    </div>
  );

  if (!stats.length) return <>{placeChips}<Empty icon="calendar" title="Inga utlämningar än" /></>;

  if (view === 'batches') {
    return (
      <div className="space-y-3">
        {placeChips}
        <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
          {stats.map(({ b, n, gross, picked, top }) => (
            <button key={b.id} onClick={() => onOpenBatch?.(b.id)} className="block w-full border-b border-line px-4 py-3 text-left last:border-0 hover:bg-linen">
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0"><span className="font-semibold capitalize">{shortDate(b.pickup_date)}</span><span className="ml-2 truncate text-sm text-ink/60">{b.location}</span></div>
                <b className="shrink-0 tabular-nums">{kr(gross)}</b>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sand"><div className="h-full rounded-full bg-forest" style={{ width: `${(gross / maxGross) * 100}%` }} /></div>
              <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink/55">
                <span>{n} bokningar</span>{n > 0 && <span>snitt {kr(gross / n)}</span>}{n > 0 && <span>{Math.round((picked / n) * 100)} % utlämnat</span>}
                {top && <span>populärast: {productLabel({ name: top[0], category: '' }).title}</span>}
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // Produkter × senaste utlämningarna
  const cols = stats.slice(0, 6).reverse();
  const names = [...new Set(cols.flatMap((c) => [...c.prod.keys()]))];
  const rows = names.map((name) => ({ name, q: cols.map((c) => c.prod.get(name) ?? 0) })).map((r) => ({ ...r, sum: r.q.reduce((a, b) => a + b, 0) })).sort((a, b) => b.sum - a.sum);
  const max = Math.max(1, ...rows.flatMap((r) => r.q));
  return (
    <div className="space-y-3">
      {placeChips}
      <div className="overflow-x-auto rounded-2xl border border-line bg-white shadow-soft">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wider text-ink/45">
              <th className="sticky left-0 bg-white px-4 py-3 text-left">Produkt</th>
              {cols.map((c) => <th key={c.b.id} className="px-2 py-3 text-center font-semibold normal-case" title={c.b.location}><div className="capitalize">{shortDate(c.b.pickup_date)}</div><div className="max-w-[80px] truncate font-normal text-ink/40">{c.b.location.split(',').pop()?.trim()}</div></th>)}
              <th className="px-4 py-3 text-right">Totalt</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-b border-line/70 last:border-0">
                <td className="sticky left-0 max-w-[180px] truncate bg-white px-4 py-2 font-medium">{productLabel({ name: r.name, category: '' }).title}</td>
                {r.q.map((v, i) => (
                  <td key={i} className="px-1 py-1 text-center">
                    <span className="inline-grid h-9 w-11 place-items-center rounded-lg text-sm font-semibold tabular-nums"
                      style={{ background: v ? `rgba(59,82,64,${0.08 + (v / max) * 0.6})` : 'transparent', color: v / max > 0.55 ? '#fff' : undefined }}>{v || '·'}</span>
                  </td>
                ))}
                <td className="px-4 py-2 text-right font-bold tabular-nums">{r.sum}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink/50">Antal sålda förpackningar per utlämning. Mörkare = fler. Visar de senaste {cols.length} utlämningarna{place !== 'all' ? ` i ${place}` : ''}.</p>
    </div>
  );
}
