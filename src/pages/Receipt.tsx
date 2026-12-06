import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { kr, vatIncluded } from '../lib/format';
import { Button, Empty, Spinner, TopBar } from '../components/ui';
import { Icon } from '../components/icons';
import Logo from '../components/Logo';
import type { ReceiptData } from '../types/database';

const METHOD = { swish: 'Swish', cash: 'Kontant', invoice: 'Faktura' } as const;
const n2 = (n: number) => n.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kr';

/** Publikt kvitto via hemlig länk (QR-koden i kassan eller länken i kvittomejlet). */
export default function Receipt() {
  const { token = '' } = useParams();
  const [r, setR] = useState<ReceiptData | null | undefined>(undefined);
  useEffect(() => { api.getReceipt(token).then(setR).catch(() => setR(null)); }, [token]);

  if (r === undefined) return <><TopBar /><Spinner /></>;
  if (r === null) return <><TopBar /><main className="mx-auto max-w-lg px-4 pt-8"><Empty icon="receipt" title="Kvittot hittades inte" text="Länken kan vara fel eller ordern borttagen." /></main></>;

  const line = (i: ReceiptData['items'][number]) => i.unit_price * (i.actual_weight ?? i.quantity);
  const total = r.items.reduce((s, i) => s + line(i), 0);
  const vat = new Map<number, number>();
  r.items.forEach((i) => vat.set(i.vat_rate, (vat.get(i.vat_rate) ?? 0) + vatIncluded(line(i), i.vat_rate)));
  const date = new Date(r.paid_at ?? r.created_at);

  return (
    <div className="min-h-dvh pb-12">
      <TopBar />
      <main className="mx-auto max-w-lg px-4 pt-6">
        <article id="receipt-printable" className="fade-in rounded-3xl border border-line bg-white p-6 shadow-soft">
          <div className="flex items-center justify-between gap-4 border-b border-line pb-4">
            <div className="flex items-center gap-3">
              <Logo className="h-14 w-14" />
              <div><div className="font-serif text-lg font-bold">Värmanshult Gård</div><div className="text-xs text-ink/55">{r.kind === 'shop' ? 'Gårdsbutiken' : r.location}</div></div>
            </div>
            <div className="text-right"><div className="text-[11px] font-semibold uppercase tracking-wider text-ink/45">Kvitto</div><div className="font-bold">#{r.order_number}</div></div>
          </div>
          <div className="flex justify-between border-b border-line py-3 text-sm">
            <span className="text-ink/60">{date.toLocaleDateString('sv-SE')} {date.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}</span>
            <span className={r.payment_status === 'paid' ? 'font-semibold text-forest' : 'font-semibold text-terracotta'}>{r.payment_status === 'paid' ? `Betald · ${METHOD[r.payment_method]}` : 'Obetald'}</span>
          </div>
          <ul className="space-y-2 border-b border-line py-4 text-sm">
            {r.items.map((i, k) => (
              <li key={k} className="flex justify-between gap-3">
                <span>{i.actual_weight ? `${i.actual_weight.toLocaleString('sv-SE')} kg` : `${i.quantity} ×`} {i.name}<span className="block text-xs text-ink/45">moms {i.vat_rate} %</span></span>
                <b className="whitespace-nowrap">{kr(line(i))}</b>
              </li>
            ))}
          </ul>
          <div className="space-y-1 pt-3 text-sm">
            {[...vat.entries()].sort().map(([rate, a]) => <div key={rate} className="flex justify-between text-ink/60"><span>Varav moms {rate} %</span><span>{n2(a)}</span></div>)}
            <div className="flex justify-between pt-2 text-lg font-bold"><span>Totalt</span><span>{kr(total)}</span></div>
          </div>
          <p className="mt-5 text-center text-xs text-ink/50">Tack för att du handlar från Värmanshult Gård!</p>
        </article>
        <div className="no-print mt-4 grid grid-cols-2 gap-2.5">
          <Button variant="secondary" onClick={() => window.print()}><Icon name="print" className="h-4 w-4" />Spara / skriv ut</Button>
          <Link to={`/?igen=${token}`}><Button className="w-full">Beställ igen</Button></Link>
        </div>
      </main>
    </div>
  );
}
