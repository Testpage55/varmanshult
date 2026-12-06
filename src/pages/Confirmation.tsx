import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { fmtDate, kr, pickupWindow } from '../lib/format';
import { buildSwishPayload, swishNumber } from '../lib/swish';
import { Button, Empty, TopBar } from '../components/ui';
import { Icon } from '../components/icons';
import type { Batch } from '../types/database';

interface Summary {
  order_number: number; total: number; name: string; email: string; batch: Batch;
  items: { name: string; q: number; price: number }[];
}

function downloadIcs(b: Batch, nr: number) {
  const d = b.pickup_date.replace(/-/g, '');
  const t = (s: string) => s.slice(0, 5).replace(':', '') + '00';
  const body = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Varmanshult Gard//SV', 'BEGIN:VEVENT',
    `UID:vg-${nr}@varmanshult`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;TZID=Europe/Stockholm:${d}T${t(b.pickup_time)}`,
    `DTEND;TZID=Europe/Stockholm:${d}T${t(b.pickup_end_time ?? b.pickup_time)}`,
    `SUMMARY:Hämta order #${nr} – Värmanshult Gård`, `LOCATION:${b.location}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Dags att hämta din gårdsbeställning', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([body], { type: 'text/calendar' }));
  const a = document.createElement('a'); a.href = url; a.download = `varmanshult-order-${nr}.ics`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Confirmation() {
  const { state } = useLocation();
  const [showSwish, setShowSwish] = useState(false);
  let s = state as Summary | null;
  if (!s) { try { s = JSON.parse(sessionStorage.getItem('vg-last-order') ?? 'null') as Summary | null; } catch { s = null; } }

  if (!s) {
    return (
      <div className="min-h-dvh"><TopBar />
        <main className="mx-auto max-w-lg px-4 pt-8">
          <Empty icon="bag" title="Ingen bokning hittades" />
          <Link to="/"><Button className="mt-4 w-full">Till butiken</Button></Link>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-dvh pb-12">
      <TopBar />
      <main className="mx-auto max-w-lg px-4 pt-6">
        <div className="fade-in overflow-hidden rounded-3xl border border-line bg-white shadow-soft">
          <div className="relative bg-forest px-6 pb-8 pt-8 text-center text-white">
            <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/5" />
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white/15"><Icon name="check" className="h-8 w-8" strokeWidth={2.6} /></div>
            <div className="mt-4 inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-bold tracking-wide">Bokning #{s.order_number}</div>
            <h1 className="mt-2 font-serif text-3xl font-semibold">Tack {s.name.split(' ')[0]}!</h1>
            <p className="mt-1 text-sm text-white/75">Din bokning är bekräftad. Vi ses vid utlämningen.</p>
          </div>

          <div className="space-y-4 p-5 sm:p-6">
            <div className="rounded-2xl border border-line bg-linen p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-forest">Utlämning</div>
              <div className="mt-1.5 text-sm font-semibold">📍 {s.batch.location}</div>
              <div className="text-sm text-ink/75 first-letter:uppercase">🗓 {fmtDate(s.batch.pickup_date)} · kl. {pickupWindow(s.batch)}</div>
              <div className="mt-3 space-y-1 border-t border-line pt-3">
                {s.items.map((i) => (
                  <div key={i.name} className="flex justify-between gap-3 text-sm"><span>{i.q} × {i.name}</span><span className="font-semibold">{kr(i.price * i.q)}</span></div>
                ))}
                <div className="flex justify-between border-t border-line/70 pt-2 font-bold"><span>Att betala</span><span>{kr(s.total)}</span></div>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <Button variant="secondary" onClick={() => downloadIcs(s!.batch, s!.order_number)}><Icon name="calendar" className="h-4 w-4" /> Lägg i kalendern</Button>
              <Button variant="secondary" onClick={() => setShowSwish((v) => !v)}><Icon name="qr" className="h-4 w-4" /> Betala nu med Swish</Button>
            </div>

            {showSwish && (
              <div className="fade-in rounded-2xl border border-line p-4 text-center">
                <div className="mx-auto w-fit rounded-2xl border border-line bg-white p-3">
                  <QRCodeSVG value={buildSwishPayload(s.total, `Varmanshult ${s.order_number}`)} size={180} fgColor="#232322" />
                </div>
                <div className="mt-3 space-y-1 text-sm">
                  <div className="flex justify-between"><span className="text-ink/55">Swish-nummer</span><b>{swishNumber}</b></div>
                  <div className="flex justify-between"><span className="text-ink/55">Belopp</span><b className="text-forest">{kr(s.total)}</b></div>
                  <div className="flex justify-between"><span className="text-ink/55">Meddelande</span><b>Varmanshult {s.order_number}</b></div>
                </div>
              </div>
            )}

            <Link to="/" className="block"><Button variant="ghost" className="w-full">Tillbaka till butiken</Button></Link>
          </div>
        </div>
        <p className="mt-4 text-center text-xs text-ink/45">Kvitto skickas till {s.email} när ordern är betald.</p>
      </main>
    </div>
  );
}
