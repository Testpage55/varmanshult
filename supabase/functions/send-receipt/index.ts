// Edge Function: send-receipt
// Skickar HTML-kvitto via Resend. Anropas av inloggad admin med { order_id }.
// Secrets: RESEND_API_KEY, RESEND_FROM_EMAIL, SITE_URL, valfritt FARM_NAME, FARM_ORG_NR, FARM_ADDRESS, FARM_PHONE, FARM_EMAIL
import { FARM, SITE, authorize, button, cors, esc, json, kr, layout, sendMail, serviceClient } from '../_shared/mail.ts';

interface Item { product_name: string; quantity: number; unit_price: number; vat_rate: number; actual_weight: number | null }
const lineTotal = (i: Item) => Number(i.unit_price) * (i.actual_weight ? Number(i.actual_weight) : i.quantity);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = serviceClient();
    if ((await authorize(req, db)) !== 'admin') return json({ error: 'Saknar behörighet' }, 403);

    const { order_id } = await req.json();
    const { data: order, error } = await db
      .from('varmanshult_orders').select('*, items:varmanshult_order_items(*), batch:varmanshult_batches(*)').eq('id', order_id).single();
    if (error || !order) return json({ error: 'Ordern hittades inte' }, 404);
    if (!order.customer_email) return json({ error: 'Ordern saknar e-postadress' }, 400);

    const items = order.items as Item[];
    const total = items.reduce((s, i) => s + lineTotal(i), 0);
    const vat = new Map<number, number>();
    items.forEach((i) => vat.set(i.vat_rate, (vat.get(i.vat_rate) ?? 0) + (lineTotal(i) * i.vat_rate) / (100 + i.vat_rate)));
    const paid = order.payment_status === 'paid';
    const method = ({ swish: 'Swish', cash: 'Kontant', invoice: 'Faktura' } as Record<string, string>)[order.payment_method] ?? '';
    const n2 = (n: number) => n.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kr';

    const rows = items.map((i) => `
      <tr><td style="padding:8px 0;border-bottom:1px solid #eee">${esc(i.product_name)}${i.actual_weight ? ` (${esc(i.actual_weight)} kg)` : ''}<br>
        <span style="color:#888;font-size:12px">${i.quantity} st · moms ${i.vat_rate} %</span></td>
        <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${kr(lineTotal(i))}</td></tr>`).join('');
    const vatRows = [...vat.entries()].sort().map(([r, a]) =>
      `<tr><td style="padding:2px 0;color:#666">Varav moms ${r} %</td><td style="text-align:right;color:#666">${n2(a)}</td></tr>`).join('');
    const links = SITE ? `<p style="margin:22px 0 6px">${button(`${SITE}/kvitto/${order.public_token}`, 'Visa kvittot online')}</p>
      <p style="font-size:13px"><a href="${SITE}/?igen=${order.public_token}" style="color:#3B5240">Beställ samma sak igen nästa gång →</a></p>` : '';
    const org = [Deno.env.get('FARM_ORG_NR') && `Org.nr ${Deno.env.get('FARM_ORG_NR')}`, Deno.env.get('FARM_ADDRESS'), Deno.env.get('FARM_PHONE'), Deno.env.get('FARM_EMAIL')]
      .filter(Boolean).map(esc).join(' · ');

    const html = layout(paid ? 'Betalningsbekräftelse' : 'Kvitto', `
      <p style="margin:0 0 12px;color:#666">Order #${order.order_number} · ${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })}</p>
      <p>Hej ${esc(order.customer_name)}! Tack för ditt köp${paid ? `. Vi har tagit emot din betalning (${method})` : ''}.</p>
      <table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin-top:8px">${rows}</table>
      <table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin-top:12px">
        <tr><td style="font-size:18px;font-weight:bold">Totalt</td><td style="text-align:right;font-size:18px;font-weight:bold;color:#3B5240">${kr(total)}</td></tr>
        ${vatRows}
      </table>
      ${links}`, org);

    const ok = await sendMail(order.customer_email, `${paid ? 'Betalningsbekräftelse' : 'Kvitto'} · Order #${order.order_number} · ${FARM}`, html);
    if (!ok) return json({ error: 'Kunde inte skicka mejlet' }, 502);
    const sent_at = new Date().toISOString();
    await db.from('varmanshult_orders').update({ receipt_sent_at: sent_at }).eq('id', order.id);
    return json({ sent_at });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Okänt fel' }, 500);
  }
});
