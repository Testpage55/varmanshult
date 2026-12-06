// Gemensamt för Edge Functions: CORS, admin-kontroll, mejlmall och utskick via Resend.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export const SITE = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');
export const FARM = Deno.env.get('FARM_NAME') ?? 'Värmanshult Gård';
export const SWISH = Deno.env.get('SWISH_NUMBER') ?? '';

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
}

/** Är anroparen inloggad admin (eller ett schemalagt anrop med rätt CRON_SECRET)? */
export async function authorize(req: Request, db: SupabaseClient): Promise<'admin' | 'cron' | null> {
  const secret = Deno.env.get('CRON_SECRET');
  if (secret && req.headers.get('x-cron-secret') === secret) return 'cron';
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: u } = await userClient.auth.getUser();
  if (!u.user) return null;
  const { data } = await db.from('varmanshult_admins').select('user_id').eq('user_id', u.user.id).maybeSingle();
  return data ? 'admin' : null;
}

export const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const kr = (n: number) =>
  new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'SEK', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
export const longDate = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export const hm = (t?: string | null) => (t ? t.slice(0, 5).replace(':', '.') : '');
export const timeWindow = (b: { pickup_time: string; pickup_end_time: string | null }) =>
  b.pickup_end_time ? `${hm(b.pickup_time)}–${hm(b.pickup_end_time)}` : hm(b.pickup_time);

const GREEN = '#3B5240';
export const button = (href: string, label: string) =>
  `<a href="${esc(href)}" style="display:inline-block;background:${GREEN};color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:12px">${esc(label)}</a>`;

/** Gemensam mejlmall i gårdens stil. */
export function layout(title: string, body: string, footer = '') {
  const logo = SITE ? `<img src="${SITE}/logo.png" width="44" height="44" alt="" style="border-radius:50%;vertical-align:middle;margin-right:10px;background:#fff">` : '';
  return `<!doctype html><html lang="sv"><body style="margin:0;background:#FAF8F5;font-family:Arial,Helvetica,sans-serif;color:#232322">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E6DFD3">
  <tr><td style="background:${GREEN};padding:20px 24px;color:#fff">${logo}<span style="font-size:20px;font-weight:bold;vertical-align:middle;font-family:Georgia,serif">${esc(FARM)}</span></td></tr>
  <tr><td style="padding:24px;font-size:15px;line-height:1.55">
    <h1 style="margin:0 0 12px;font-size:22px;color:${GREEN};font-family:Georgia,serif">${esc(title)}</h1>
    ${body}
  </td></tr>
  <tr><td style="background:#FAF8F5;padding:14px 24px;font-size:12px;color:#777">${esc(FARM)}${footer ? ' · ' + footer : ''}</td></tr>
</table></td></tr></table></body></html>`;
}

/** Skickar ett mejl via Resend. Returnerar true om det gick. */
export async function sendMail(to: string, subject: string, html: string): Promise<boolean> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('RESEND_FROM_EMAIL'), to: [to], subject, html }),
  });
  if (!res.ok) console.error('Resend', res.status, await res.text());
  return res.ok;
}
