import { lineTotal } from './format';
import type { OrderWithItems, PaymentMethod } from '../types/database';

/* ---------------- Inställningar (sparas i varmanshult_settings) ---------------- */
export type Method = 'kontant' | 'faktura';
export interface BookkeepingSettings {
  method: Method;
  company: string;
  orgnr: string;
  acc: { bank: string; cash: string; receivable: string; sales12: string; sales25: string; vat12: string; vat25: string; rounding: string };
}
export const DEFAULT_SETTINGS: BookkeepingSettings = {
  method: 'kontant',
  company: 'Värmanshult Gård',
  orgnr: '',
  acc: { bank: '1930', cash: '1910', receivable: '1510', sales12: '3002', sales25: '3001', vat12: '2621', vat25: '2611', rounding: '3740' },
};
export const ACC_LABEL: Record<keyof BookkeepingSettings['acc'], string> = {
  bank: 'Företagskonto (Swish)', cash: 'Kassa (kontant)', receivable: 'Kundfordringar',
  sales12: 'Försäljning 12 % moms', sales25: 'Försäljning 25 % moms',
  vat12: 'Utgående moms 12 %', vat25: 'Utgående moms 25 %', rounding: 'Öresutjämning',
};

export type ReportOrder = OrderWithItems & { pickup_date: string; batch_title: string; batch_kind?: 'pickup' | 'shop' };

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const localDate = (ts: string) => new Date(ts).toLocaleDateString('sv-SE');
export const monthKey = (d: string) => d.slice(0, 7);

/** Bokföringsdatum: kontantmetoden = betalningsdag, faktureringsmetoden = utlämningsdag. null = ska inte med. */
export function saleDate(o: ReportOrder, method: Method): string | null {
  if (method === 'kontant') {
    if (o.payment_status !== 'paid') return null;
    return o.paid_at ? localDate(o.paid_at) : o.pickup_date;
  }
  if (o.pickup_status !== 'picked_up' && o.payment_status !== 'paid') return null;
  if (o.batch_kind === 'shop') return localDate(o.paid_at ?? o.created_at);
  return o.pickup_date;
}

const grossOf = (o: OrderWithItems) => o.items.reduce((s, i) => s + lineTotal(i), 0);

export interface Summary {
  orders: (ReportOrder & { date: string; gross: number })[];
  gross: number; net: number; vat: Record<number, number>; grossByRate: Record<number, number>;
  byMethod: Record<PaymentMethod, number>; unpaid: number; unpaidN: number;
  products: { name: string; qty: number; gross: number }[];
  days: Record<string, { gross: number; byRate: Record<number, number>; debit: Record<string, number> }>;
}

export function summarize(all: ReportOrder[], s: BookkeepingSettings, from: string, to: string): Summary {
  const out: Summary = { orders: [], gross: 0, net: 0, vat: {}, grossByRate: {}, byMethod: { swish: 0, cash: 0, invoice: 0 }, unpaid: 0, unpaidN: 0, products: [], days: {} };
  const prod = new Map<string, { name: string; qty: number; gross: number }>();
  for (const o of all) {
    const date = saleDate(o, s.method);
    if (!date || date < from || date > to) continue;
    const gross = grossOf(o);
    out.orders.push({ ...o, date, gross });
    out.gross += gross;
    const paid = o.payment_status === 'paid';
    if (paid) out.byMethod[o.payment_method] += gross; else { out.unpaid += gross; out.unpaidN++; }
    const day = (out.days[date] ??= { gross: 0, byRate: {}, debit: {} });
    day.gross += gross;
    const acc = !paid ? s.acc.receivable : o.payment_method === 'cash' ? s.acc.cash : s.acc.bank;
    day.debit[acc] = (day.debit[acc] ?? 0) + gross;
    for (const i of o.items) {
      const g = lineTotal(i);
      out.grossByRate[i.vat_rate] = (out.grossByRate[i.vat_rate] ?? 0) + g;
      day.byRate[i.vat_rate] = (day.byRate[i.vat_rate] ?? 0) + g;
      const key = i.product_name.toLowerCase();
      const p = prod.get(key) ?? { name: i.product_name, qty: 0, gross: 0 };
      p.qty += i.quantity; p.gross += g; prod.set(key, p);
    }
  }
  for (const [rate, g] of Object.entries(out.grossByRate)) out.vat[+rate] = r2((g * +rate) / (100 + +rate));
  out.gross = r2(out.gross);
  out.net = r2(out.gross - Object.values(out.vat).reduce((a, b) => a + b, 0));
  out.products = [...prod.values()].sort((a, b) => b.gross - a.gross);
  out.orders.sort((a, b) => a.date.localeCompare(b.date) || a.order_number - b.order_number);
  return out;
}

/* ---------------- Kontering ---------------- */
export interface Line { acc: string; name: string; debit: number; credit: number }
export interface Voucher { date: string; text: string; lines: Line[] }

function accName(s: BookkeepingSettings, acc: string) {
  const k = (Object.keys(s.acc) as (keyof BookkeepingSettings['acc'])[]).find((x) => s.acc[x] === acc);
  return k ? ACC_LABEL[k] : acc;
}

/** En verifikation per försäljningsdag. Balanseras alltid (ev. öresutjämning). */
export function vouchers(sum: Summary, s: BookkeepingSettings): Voucher[] {
  return Object.entries(sum.days).sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) => {
    const lines: Line[] = [];
    for (const [acc, amt] of Object.entries(d.debit)) lines.push({ acc, name: accName(s, acc), debit: r2(amt), credit: 0 });
    for (const [rateS, g] of Object.entries(d.byRate)) {
      const rate = +rateS; const gross = r2(g); const vat = r2((gross * rate) / (100 + rate));
      const sales = rate === 25 ? s.acc.sales25 : s.acc.sales12; const vacc = rate === 25 ? s.acc.vat25 : s.acc.vat12;
      lines.push({ acc: sales, name: accName(s, sales), debit: 0, credit: r2(gross - vat) });
      lines.push({ acc: vacc, name: accName(s, vacc), debit: 0, credit: vat });
    }
    const diff = r2(lines.reduce((t, l) => t + l.debit - l.credit, 0));
    if (diff !== 0) lines.push({ acc: s.acc.rounding, name: accName(s, s.acc.rounding), debit: diff < 0 ? -diff : 0, credit: diff > 0 ? diff : 0 });
    return { date, text: `Försäljning ${s.company} ${date}`, lines };
  });
}

/** Summerad kontering för hela perioden. */
export function totals(vs: Voucher[]): Line[] {
  const m = new Map<string, Line>();
  vs.forEach((v) => v.lines.forEach((l) => {
    const t = m.get(l.acc) ?? { acc: l.acc, name: l.name, debit: 0, credit: 0 };
    t.debit = r2(t.debit + l.debit); t.credit = r2(t.credit + l.credit); m.set(l.acc, t);
  }));
  return [...m.values()].map((l) => { const n = r2(l.debit - l.credit); return { ...l, debit: n > 0 ? n : 0, credit: n < 0 ? -n : 0 }; })
    .sort((a, b) => a.acc.localeCompare(b.acc));
}

/* ---------------- Export ---------------- */
const CP437: Record<string, number> = { 'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86, 'ç': 0x87, 'ê': 0x88, 'ë': 0x89, 'è': 0x8a, 'ï': 0x8b, 'î': 0x8c, 'ì': 0x8d, 'Ä': 0x8e, 'Å': 0x8f, 'É': 0x90, 'æ': 0x91, 'Æ': 0x92, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97, 'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9a, 'ø': 0x9b, '£': 0x9c, 'Ø': 0x9d, 'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5 };
function toCp437(text: string): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  for (const ch of text) { const c = ch.charCodeAt(0); out.push(c < 128 ? c : CP437[ch] ?? 0x3f); }
  return new Uint8Array(new ArrayBuffer(out.length)).map((_, i) => out[i]) as Uint8Array<ArrayBuffer>;
}
const q = (s: string) => `"${s.replace(/"/g, "'")}"`;
const amt = (n: number) => n.toFixed(2);

/** SIE typ 4 (verifikationer), teckenkodning PC8 (CP437). */
export function sie4(vs: Voucher[], s: BookkeepingSettings, from: string, to: string): Blob {
  const today = new Date().toLocaleDateString('sv-SE').replace(/-/g, '');
  const year = from.slice(0, 4);
  const used = new Map<string, string>();
  vs.forEach((v) => v.lines.forEach((l) => used.set(l.acc, l.name)));
  const rows = [
    '#FLAGGA 0', '#PROGRAM "Varmanshult Gard" 1.0', '#FORMAT PC8', `#GEN ${today}`, '#SIETYP 4',
    `#FNAMN ${q(s.company)}`, ...(s.orgnr ? [`#ORGNR ${s.orgnr.replace(/\s/g, '')}`] : []),
    `#RAR 0 ${year}0101 ${year}1231`, `#KPTYP BAS2014`,
    ...[...used.entries()].sort().map(([a, n]) => `#KONTO ${a} ${q(n)}`),
    '',
  ];
  vs.forEach((v) => {
    const d = v.date.replace(/-/g, '');
    rows.push(`#VER "" "" ${d} ${q(v.text)}`, '{');
    v.lines.forEach((l) => rows.push(`   #TRANS ${l.acc} {} ${amt(r2(l.debit - l.credit))} ${d}`));
    rows.push('}');
  });
  void to;
  return new Blob([toCp437(rows.join('\r\n') + '\r\n')], { type: 'text/plain' });
}

const sek = (n: number) => r2(n).toFixed(2).replace('.', ',');
const METHOD: Record<PaymentMethod, string> = { swish: 'Swish', cash: 'Kontant', invoice: 'Faktura' };

/** CSV för Excel (semikolon, decimalkomma, UTF-8 med BOM). */
export function csv(sum: Summary): Blob {
  const head = ['Bokföringsdatum', 'Ordernr', 'Utlämning', 'Kund', 'Betalsätt', 'Status', 'Belopp inkl moms', 'Moms 12%', 'Moms 25%', 'Netto'];
  const rows = sum.orders.map((o) => {
    const v: Record<number, number> = {};
    o.items.forEach((i) => { const g = lineTotal(i); v[i.vat_rate] = (v[i.vat_rate] ?? 0) + (g * i.vat_rate) / (100 + i.vat_rate); });
    const vat = r2((v[12] ?? 0) + (v[25] ?? 0));
    return [o.date, o.order_number, o.batch_title, o.customer_name, METHOD[o.payment_method], o.payment_status === 'paid' ? 'Betald' : 'Obetald',
      sek(o.gross), sek(v[12] ?? 0), sek(v[25] ?? 0), sek(o.gross - vat)];
  });
  const esc = (x: unknown) => { const t = String(x); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const body = [head, ...rows].map((r) => r.map(esc).join(';')).join('\r\n');
  return new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' });
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
