// Edge Function: notify
// Åtgärder (body.action):
//   reminders  { batch_id }   – påminnelse till alla som inte hämtat ännu (en gång per order)
//   daily      {}             – schemalagt: påminnelser för morgondagens utlämningar (kräver header x-cron-secret)
//   waitlist   { product_id } – mejla väntelistan att varan finns igen
//   newsletter { batch_id }   – mejla prenumeranter att en ny utlämning är öppen
// Secrets: RESEND_API_KEY, RESEND_FROM_EMAIL, SITE_URL, valfritt SWISH_NUMBER, FARM_NAME, CRON_SECRET
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { FARM, SITE, SWISH, authorize, button, cors, esc, json, kr, layout, longDate, sendMail, serviceClient, timeWindow } from '../_shared/mail.ts';

interface Batch { id: string; title: string; location: string; pickup_date: string; pickup_time: string; pickup_end_time: string | null; is_active: boolean; kind: string }
interface Item { product_name: string; quantity: number; unit_price: number; actual_weight: number | null }
interface Order { id: string; order_number: number; customer_name: string; customer_email: string; total_amount: number; payment_status: string; items: Item[] }

const lineTotal = (i: Item) => Number(i.unit_price) * (i.actual_weight ? Number(i.actual_weight) : i.quantity);

async function reminders(db: SupabaseClient, batchId: string) {
  const { data: batch } = await db.from('varmanshult_batches').select('*').eq('id', batchId).single<Batch>();
  if (!batch) throw new Error('Utlämningen finns inte');
  const { data } = await db.from('varmanshult_orders').select('*, items:varmanshult_order_items(*)')
    .eq('batch_id', batchId).eq('pickup_status', 'booked').is('reminder_sent_at', null).neq('customer_email', '');
  const orders = (data ?? []) as Order[];
  let sent = 0; let failed = 0;
  for (const o of orders) {
    const rows = o.items.map((i) => `<tr><td style="padding:4px 0">${i.quantity} × ${esc(i.product_name)}</td><td style="text-align:right">${kr(lineTotal(i))}</td></tr>`).join('');
    const pay = o.payment_status === 'paid'
      ? '<p>Din order är redan betald. Tack!</p>'
      : `<p>Du betalar på plats${SWISH ? `, eller Swisha i förväg till <b>${esc(SWISH)}</b> och märk betalningen <b>Varmanshult ${o.order_number}</b>` : ''}.</p>`;
    const html = layout(`Vi ses ${longDate(batch.pickup_date)}!`, `
      <p>Hej ${esc(o.customer_name.split(' ')[0])}! Här är en påminnelse om din beställning <b>#${o.order_number}</b>.</p>
      <p style="background:#FAF8F5;border-radius:12px;padding:12px 14px;margin:14px 0">
        📍 <b>${esc(batch.location)}</b><br>🗓 ${esc(longDate(batch.pickup_date))}, kl. ${esc(timeWindow(batch))}</p>
      <table width="100%" style="font-size:14px">${rows}
        <tr><td style="padding-top:8px;border-top:1px solid #eee;font-weight:bold">Totalt</td><td style="padding-top:8px;border-top:1px solid #eee;text-align:right;font-weight:bold">${kr(Number(o.total_amount))}</td></tr></table>
      ${pay}`);
    const ok = await sendMail(o.customer_email, `Påminnelse: hämta din beställning ${longDate(batch.pickup_date)} · ${FARM}`, html);
    if (ok) { sent++; await db.from('varmanshult_orders').update({ reminder_sent_at: new Date().toISOString() }).eq('id', o.id); } else failed++;
  }
  return { sent, failed, batch: batch.title };
}

async function waitlist(db: SupabaseClient, productId: string) {
  const { data: p } = await db.from('varmanshult_products').select('*, batch:varmanshult_batches(*)').eq('id', productId).single();
  if (!p) throw new Error('Produkten finns inte');
  if (p.stock_remaining <= 0) throw new Error('Produkten är fortfarande slutsåld');
  const { data } = await db.from('varmanshult_waitlist').select('*').eq('product_id', productId).is('notified_at', null);
  const list = (data ?? []) as { id: string; email: string; name: string | null }[];
  const b = p.batch as Batch;
  let sent = 0; let failed = 0;
  for (const w of list) {
    const html = layout(`${p.name} finns igen!`, `
      <p>Hej${w.name ? ' ' + esc(w.name.split(' ')[0]) : ''}! Du bad oss höra av oss när <b>${esc(p.name)}</b> fanns att boka igen. Nu finns det ${p.stock_remaining} st.</p>
      <p>📍 ${esc(b.location)} · 🗓 ${esc(longDate(b.pickup_date))}, kl. ${esc(timeWindow(b))}</p>
      ${SITE ? `<p style="margin:20px 0">${button(SITE + '/', 'Boka nu')}</p>` : ''}
      <p style="font-size:13px;color:#777">Först till kvarn gäller.</p>`);
    const ok = await sendMail(w.email, `${p.name} finns igen · ${FARM}`, html);
    if (ok) { sent++; await db.from('varmanshult_waitlist').update({ notified_at: new Date().toISOString() }).eq('id', w.id); } else failed++;
  }
  return { sent, failed };
}

async function newsletter(db: SupabaseClient, batchId: string) {
  const { data: b } = await db.from('varmanshult_batches').select('*').eq('id', batchId).single<Batch>();
  if (!b) throw new Error('Utlämningen finns inte');
  if (!b.is_active) throw new Error('Öppna utlämningen för bokning innan du skickar utskicket');
  const { data } = await db.from('varmanshult_subscribers').select('*').is('unsubscribed_at', null);
  const subs = (data ?? []) as { email: string; name: string | null; token: string }[];
  let sent = 0; let failed = 0;
  for (const s of subs) {
    const unsub = SITE ? `<a href="${SITE}/avregistrera?t=${s.token}" style="color:#777">Avregistrera</a>` : '';
    const html = layout('Ny utlämning – nu kan du boka', `
      <p>Hej${s.name ? ' ' + esc(s.name.split(' ')[0]) : ''}! Nu är bokningen öppen för nästa utlämning.</p>
      <p style="background:#FAF8F5;border-radius:12px;padding:12px 14px;margin:14px 0">
        📍 <b>${esc(b.location)}</b><br>🗓 ${esc(longDate(b.pickup_date))}, kl. ${esc(timeWindow(b))}</p>
      ${SITE ? `<p style="margin:20px 0">${button(SITE + '/', 'Se sortimentet och boka')}</p>` : ''}`, unsub);
    if (await sendMail(s.email, `Ny utlämning ${longDate(b.pickup_date)} · ${FARM}`, html)) sent++; else failed++;
  }
  await db.from('varmanshult_batches').update({ announced_at: new Date().toISOString() }).eq('id', batchId);
  return { sent, failed };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = serviceClient();
    const who = await authorize(req, db);
    if (!who) return json({ error: 'Saknar behörighet' }, 401);
    const body = await req.json().catch(() => ({}));

    if (body.action === 'daily') {
      const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
      const { data } = await db.from('varmanshult_batches').select('id').eq('pickup_date', tomorrow).eq('is_active', true).eq('kind', 'pickup');
      const results = [];
      for (const b of data ?? []) results.push(await reminders(db, b.id));
      return json({ date: tomorrow, results });
    }
    if (who !== 'admin') return json({ error: 'Saknar behörighet' }, 403);
    if (body.action === 'reminders') return json(await reminders(db, body.batch_id));
    if (body.action === 'waitlist') return json(await waitlist(db, body.product_id));
    if (body.action === 'newsletter') return json(await newsletter(db, body.batch_id));
    return json({ error: 'Okänd åtgärd' }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Okänt fel' }, 500);
  }
});
