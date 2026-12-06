export const kr = (n: number) =>
  new Intl.NumberFormat('sv-SE', {
    style: 'currency',
    currency: 'SEK',
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(n);

export const fmtDate = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });

export const fmtTime = (t: string | null | undefined) => (t ? t.slice(0, 5).replace(':', '.') : '');

export const pickupWindow = (b: { pickup_time: string; pickup_end_time: string | null }) =>
  b.pickup_end_time ? `${fmtTime(b.pickup_time)}–${fmtTime(b.pickup_end_time)}` : fmtTime(b.pickup_time);

export const lineTotal = (i: { unit_price: number; quantity: number; actual_weight: number | null }) =>
  i.actual_weight ? i.unit_price * i.actual_weight : i.unit_price * i.quantity;

/** Moms som ingår i ett bruttobelopp (priser är inklusive moms). */
export const vatIncluded = (gross: number, rate: number) => (gross * rate) / (100 + rate);

/** Delar "Lammfärs ca 500g/frp" i titel + undertitel. Ägg får prefixet "Ägg". */
export function productLabel(p: { name: string; description?: string | null; category: string }) {
  let title = p.name;
  let sub = p.description ?? '';
  if (!sub) {
    const m = p.name.match(/^(.*?)\s+(ca\s.*)$/i);
    if (m) { title = m[1]; sub = m[2]; }
  }
  if (p.category === 'Ägg' && !/ägg/i.test(title)) title = `Ägg ${title}`;
  return { title, sub };
}

export function daysUntil(date: string) {
  const a = new Date(date + 'T12:00:00').getTime();
  const t = new Date(); t.setHours(12, 0, 0, 0);
  return Math.round((a - t.getTime()) / 864e5);
}

export function daysUntilLabel(date: string) {
  const d = daysUntil(date);
  if (d < 0) return 'Passerad';
  if (d === 0) return 'Idag';
  if (d === 1) return 'Imorgon';
  return `Om ${d} dagar`;
}

export const shortDate = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' });

/** Absolut länk inom appen (fungerar även med hash-routing i förhandsvisningen). */
export function appUrl(path: string) {
  const hash = import.meta.env.VITE_HASH_ROUTER === '1';
  return hash ? `${location.origin}${location.pathname}#${path}` : `${location.origin}${path}`;
}
