import { supabase, isDemo } from './supabase';
import { lineTotal } from './format';
import type { ReportOrder } from './reports';
import type {
  Batch, CategoryRow, CreateOrderInput, CreateOrderResult, Order, OrderItem, OrderWithItems, PaymentMethod, PosLine, Product, PublicData,
  ReceiptData, Subscriber, WaitlistEntry,
} from '../types/database';

export interface Api {
  getPublic(): Promise<PublicData>;
  subscribeProducts(cb: () => void): () => void;
  createOrder(input: CreateOrderInput): Promise<CreateOrderResult>;
  // admin
  getSession(): Promise<{ email: string } | null>;
  isAdmin(): Promise<boolean>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  listBatches(): Promise<Batch[]>;
  saveBatch(b: Partial<Batch>): Promise<void>;
  createBatch(b: Partial<Batch>): Promise<Batch>;
  setBatchOpen(id: string, open: boolean): Promise<void>;
  listProducts(batchId: string): Promise<Product[]>;
  saveProduct(p: Partial<Product> & { batch_id: string }): Promise<void>;
  deleteProduct(id: string): Promise<void>;
  listOrders(batchId: string): Promise<OrderWithItems[]>;
  updateOrder(id: string, patch: Partial<Order>): Promise<void>;
  updateItems(orderId: string, items: OrderItem[]): Promise<number>;
  deleteOrder(orderId: string): Promise<void>;
  sendReceipt(orderId: string): Promise<string>;
  posSale(batchId: string, lines: PosLine[], method: PaymentMethod, opts?: { name?: string; email?: string }): Promise<CreateOrderResult>;
  getShopBatch(): Promise<Batch>;
  notify(action: 'reminders' | 'waitlist' | 'newsletter', payload: Record<string, string>): Promise<{ sent: number; failed: number }>;
  listSubscribers(): Promise<Subscriber[]>;
  removeSubscriber(id: string): Promise<void>;
  listWaitlist(): Promise<WaitlistEntry[]>;
  deleteWaitlist(id: string): Promise<void>;
  // publikt
  subscribe(email: string, name?: string): Promise<void>;
  unsubscribe(token: string): Promise<boolean>;
  joinWaitlist(productId: string, email: string, name?: string): Promise<void>;
  reorderItems(token: string): Promise<{ name: string; quantity: number }[]>;
  getReceipt(token: string): Promise<ReceiptData | null>;
  // sortiment
  listCategories(): Promise<CategoryRow[]>;
  saveCategory(c: Partial<CategoryRow>): Promise<CategoryRow>;
  deleteCategory(id: string): Promise<void>;
  uploadImage(file: Blob, batchId: string): Promise<string>;
  copyProducts(fromBatchId: string, toBatchId: string, pick?: { id: string; stock: number }[]): Promise<number>;
  deleteBatch(id: string): Promise<void>;
  // ekonomi
  listAllOrders(): Promise<ReportOrder[]>;
  getSetting<T>(key: string): Promise<T | null>;
  saveSetting(key: string, value: unknown): Promise<void>;
  // packlista
  getPackChecks(batchId: string): Promise<string[]>;
  setPackCheck(batchId: string, key: string, on: boolean): Promise<void>;
  clearPackChecks(batchId: string, prefix: string): Promise<void>;
}

const BUCKET = 'varmanshult-products';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const copyFields = (p: Product, batchId: string) => ({
  batch_id: batchId, name: p.name, description: p.description, image_url: p.image_url, category: p.category,
  storage_type: p.storage_type, price: p.price, vat_rate: p.vat_rate, stock_total: p.stock_total, stock_remaining: p.stock_total,
  is_weight_based: p.is_weight_based, is_visible: p.is_visible, sort_order: p.sort_order,
});

const INFO_DEFAULT: Record<string, string> = {
  'Lamm & Chark': 'Grillkorv, lammfärs och hamburgare säljs frysta. Kallrökt korv och ölpinne säljs kylda.',
  'Ägg': 'Våra ägg säljs osorterade, från 53 g och uppåt.',
};

const num = (n: unknown) => Number(n);

/* ======================= SUPABASE ======================= */
function makeSupabaseApi(): Api {
  const sb = supabase!;
  const fail = (e: { message: string } | null) => {
    if (e) throw new Error(e.message);
  };

  return {
    async getPublic() {
      const today = new Date().toLocaleDateString('sv-SE');
      const { data: bs, error } = await sb.from('varmanshult_batches').select('*')
        .eq('is_active', true).eq('kind', 'pickup').gte('pickup_date', today).order('pickup_date').order('pickup_time');
      fail(error);
      const batches = (bs ?? []) as Batch[];
      if (!batches.length) return { batches: [], products: [], categories: [] };
      const [p, c] = await Promise.all([
        sb.from('varmanshult_products').select('*').in('batch_id', batches.map((b) => b.id)).eq('is_visible', true).order('sort_order'),
        sb.from('varmanshult_categories').select('*').order('sort_order'),
      ]);
      fail(p.error); fail(c.error);
      return { batches, products: (p.data ?? []).map(normProduct), categories: (c.data ?? []) as CategoryRow[] };
    },

    subscribeProducts(cb) {
      const ch = sb.channel('products-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'varmanshult_products' }, cb)
        .subscribe();
      return () => { void sb.removeChannel(ch); };
    },

    async createOrder(input) {
      const { data, error } = await sb.rpc('varmanshult_create_order', {
        p_batch_id: input.batch_id,
        p_customer_name: input.name,
        p_customer_phone: input.phone,
        p_customer_email: input.email,
        p_notes: input.notes,
        p_items: input.items,
        p_subscribe: !!input.subscribe,
      });
      fail(error);
      return data as CreateOrderResult;
    },

    async getSession() {
      const { data } = await sb.auth.getSession();
      return data.session ? { email: data.session.user.email ?? '' } : null;
    },
    async isAdmin() {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) return false;
      const { data } = await sb.from('varmanshult_admins').select('user_id').eq('user_id', u.user.id).maybeSingle();
      return !!data;
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      fail(error);
    },
    async signOut() { await sb.auth.signOut(); },

    async listBatches() {
      const { data, error } = await sb.from('varmanshult_batches').select('*').order('pickup_date', { ascending: false });
      fail(error);
      return (data ?? []) as Batch[];
    },
    async saveBatch(b) {
      const { id, ...rest } = b;
      const { error } = id
        ? await sb.from('varmanshult_batches').update(rest).eq('id', id)
        : await sb.from('varmanshult_batches').insert({ ...rest, is_active: false });
      fail(error);
    },
    async createBatch(b) {
      const { data, error } = await sb.from('varmanshult_batches').insert({ ...b, is_active: false }).select().single();
      fail(error);
      return data as Batch;
    },
    async setBatchOpen(id, open) {
      const { error } = await sb.from('varmanshult_batches').update({ is_active: open }).eq('id', id);
      if (error?.code === '23505') throw new Error('Databasen tillåter bara en öppen utlämning. Kör varmanshult_upgrade_5.sql i Supabase.');
      fail(error);
    },
    async listProducts(batchId) {
      const { data, error } = await sb.from('varmanshult_products').select('*').eq('batch_id', batchId).order('sort_order');
      fail(error);
      return (data ?? []).map(normProduct);
    },
    async saveProduct(p) {
      const { id, ...rest } = p;
      const { error } = id
        ? await sb.from('varmanshult_products').update(rest).eq('id', id)
        : await sb.from('varmanshult_products').insert(rest);
      fail(error);
    },
    async deleteProduct(id) {
      const { error } = await sb.from('varmanshult_products').delete().eq('id', id);
      fail(error);
    },
    async listOrders(batchId) {
      const { data, error } = await sb
        .from('varmanshult_orders').select('*, items:varmanshult_order_items(*)').eq('batch_id', batchId).order('order_number');
      fail(error);
      return (data ?? []).map((o: Record<string, unknown>) => ({
        ...(o as unknown as OrderWithItems),
        total_amount: num(o.total_amount),
        items: ((o.items as OrderItem[]) ?? []).map((i) => ({
          ...i, unit_price: num(i.unit_price), actual_weight: i.actual_weight == null ? null : num(i.actual_weight),
        })),
      }));
    },
    async updateOrder(id, patch) {
      const { error } = await sb.from('varmanshult_orders').update(patch).eq('id', id);
      fail(error);
    },
    async deleteOrder(orderId) {
      const { error } = await sb.rpc('varmanshult_delete_order', { p_order_id: orderId });
      if (error && (error.code === 'PGRST202' || /varmanshult_delete_order/.test(error.message)))
        throw new Error('Databasen saknar funktionen för att ta bort ordrar. Kör varmanshult_upgrade_3.sql i Supabase.');
      fail(error);
    },
    async updateItems(orderId, items) {
      for (const i of items) {
        const { error } = await sb.from('varmanshult_order_items')
          .update({ unit_price: i.unit_price, actual_weight: i.actual_weight, quantity: i.quantity }).eq('id', i.id);
        fail(error);
      }
      const total = items.reduce((s, i) => s + lineTotal(i), 0);
      const { error } = await sb.from('varmanshult_orders').update({ total_amount: total }).eq('id', orderId);
      fail(error);
      return total;
    },
    async sendReceipt(orderId) {
      const { data, error } = await sb.functions.invoke('send-receipt', { body: { order_id: orderId } });
      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);
      return data.sent_at as string;
    },
    async posSale(batchId, lines, method, opts) {
      const { data, error } = await sb.rpc('varmanshult_create_order', {
        p_batch_id: batchId, p_customer_name: opts?.name || 'Kassaköp', p_customer_phone: '', p_customer_email: (opts?.email ?? '').trim().toLowerCase(),
        p_notes: 'Köp på plats (kassa)', p_items: lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity })), p_subscribe: false,
      });
      fail(error);
      const r = data as CreateOrderResult;
      const weighted = lines.filter((l) => l.weight);
      if (weighted.length) {
        const { data: its, error: e2 } = await sb.from('varmanshult_order_items').select('*').eq('order_id', r.order_id);
        fail(e2);
        let total = 0;
        for (const i of (its ?? []) as OrderItem[]) {
          const w = weighted.find((x) => x.product_id === i.product_id)?.weight ?? null;
          const unit = num(i.unit_price);
          total += w ? unit * w : unit * i.quantity;
          if (w) { const u = await sb.from('varmanshult_order_items').update({ actual_weight: w }).eq('id', i.id); fail(u.error); }
        }
        r.total_amount = Math.round(total * 100) / 100;
      }
      const u = await sb.from('varmanshult_orders')
        .update({ payment_status: 'paid', pickup_status: 'picked_up', payment_method: method, total_amount: r.total_amount }).eq('id', r.order_id);
      fail(u.error);
      return r;
    },
    async getShopBatch() {
      const { data, error } = await sb.from('varmanshult_batches').select('*').eq('kind', 'shop').order('created_at').limit(1).maybeSingle();
      fail(error);
      if (data) return data as Batch;
      const ins = await sb.from('varmanshult_batches').insert({ title: 'Gårdsbutiken', location: 'På gården', pickup_date: new Date().toLocaleDateString('sv-SE'), pickup_time: '00:00', kind: 'shop', is_active: false }).select().single();
      fail(ins.error);
      return ins.data as Batch;
    },
    async notify(action, payload) {
      const { data, error } = await sb.functions.invoke('notify', { body: { action, ...payload } });
      if (error) throw new Error(error.message.includes('Failed to send') ? 'Mejlfunktionen notify är inte driftsatt i Supabase' : error.message);
      if (data?.error) throw new Error(data.error);
      return data as { sent: number; failed: number };
    },
    async listSubscribers() {
      const { data, error } = await sb.from('varmanshult_subscribers').select('*').order('created_at', { ascending: false });
      fail(error); return (data ?? []) as Subscriber[];
    },
    async removeSubscriber(id) { const { error } = await sb.from('varmanshult_subscribers').delete().eq('id', id); fail(error); },
    async listWaitlist() {
      const { data, error } = await sb.from('varmanshult_waitlist').select('*').order('created_at', { ascending: false });
      fail(error); return (data ?? []) as WaitlistEntry[];
    },
    async deleteWaitlist(id) { const { error } = await sb.from('varmanshult_waitlist').delete().eq('id', id); fail(error); },
    async subscribe(email, name) { const { error } = await sb.rpc('varmanshult_subscribe', { p_email: email, p_name: name ?? null }); fail(error); },
    async unsubscribe(token) { const { data, error } = await sb.rpc('varmanshult_unsubscribe', { p_token: token }); fail(error); return !!data; },
    async joinWaitlist(productId, email, name) { const { error } = await sb.rpc('varmanshult_join_waitlist', { p_product_id: productId, p_email: email, p_name: name ?? null }); fail(error); },
    async reorderItems(token) { const { data, error } = await sb.rpc('varmanshult_reorder_items', { p_token: token }); if (error) return []; return (data ?? []) as { name: string; quantity: number }[]; },
    async getReceipt(token) {
      const { data, error } = await sb.rpc('varmanshult_receipt', { p_token: token });
      if (error || !data) return null;
      const r = data as ReceiptData;
      return { ...r, total_amount: num(r.total_amount), items: r.items.map((i) => ({ ...i, unit_price: num(i.unit_price), actual_weight: i.actual_weight == null ? null : num(i.actual_weight) })) };
    },
    async listCategories() {
      const { data, error } = await sb.from('varmanshult_categories').select('*').order('sort_order');
      fail(error);
      return (data ?? []) as CategoryRow[];
    },
    async saveCategory(c) {
      const { id, ...rest } = c;
      const q = id
        ? sb.from('varmanshult_categories').update(rest).eq('id', id).select().single()
        : sb.from('varmanshult_categories').insert(rest).select().single();
      const { data, error } = await q;
      if (error?.code === '23505') throw new Error('Det finns redan en kategori med det namnet');
      fail(error);
      return data as CategoryRow;
    },
    async deleteCategory(id) {
      const { error } = await sb.from('varmanshult_categories').delete().eq('id', id);
      if (error?.code === '23503') throw new Error('Kategorin används av produkter. Flytta dem först.');
      fail(error);
    },
    async uploadImage(file, batchId) {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : 'webp';
      const path = `${batchId}/${uid()}.${ext}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'image/webp', cacheControl: '31536000', upsert: false });
      fail(error);
      return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    },
    async copyProducts(from, to, pick) {
      const { data, error } = await sb.from('varmanshult_products').select('*').eq('batch_id', from);
      fail(error);
      const rows = ((data ?? []) as Product[])
        .filter((p) => !pick || pick.some((x) => x.id === p.id))
        .map((p) => { const r = copyFields(normProduct(p), to); const st = pick?.find((x) => x.id === p.id)?.stock; return st === undefined ? r : { ...r, stock_total: st, stock_remaining: st }; });
      if (!rows.length) return 0;
      const ins = await sb.from('varmanshult_products').insert(rows);
      fail(ins.error);
      return rows.length;
    },
    async deleteBatch(id) {
      const { error } = await sb.from('varmanshult_batches').delete().eq('id', id);
      if (error?.code === '23503') throw new Error('Utlämningen har ordrar och kan inte tas bort.');
      fail(error);
    },
    async listAllOrders() {
      const { data, error } = await sb.from('varmanshult_orders')
        .select('*, items:varmanshult_order_items(*), batch:varmanshult_batches(pickup_date,title,kind)').order('order_number');
      fail(error);
      return (data ?? []).map((o: Record<string, unknown>) => {
        const b = o.batch as { pickup_date: string; title: string; kind?: 'pickup' | 'shop' } | null;
        return {
          ...(o as unknown as OrderWithItems), total_amount: num(o.total_amount),
          items: ((o.items as OrderItem[]) ?? []).map((i) => ({ ...i, unit_price: num(i.unit_price), actual_weight: i.actual_weight == null ? null : num(i.actual_weight) })),
          pickup_date: b?.pickup_date ?? String(o.created_at).slice(0, 10), batch_title: b?.title ?? '', batch_kind: b?.kind ?? 'pickup',
        };
      });
    },
    async getSetting(key) {
      const { data, error } = await sb.from('varmanshult_settings').select('value').eq('key', key).maybeSingle();
      fail(error);
      return (data?.value ?? null) as never;
    },
    async saveSetting(key, value) {
      const { error } = await sb.from('varmanshult_settings').upsert({ key, value, updated_at: new Date().toISOString() });
      fail(error);
    },
    async getPackChecks(batchId) {
      const { data, error } = await sb.from('varmanshult_pack_checks').select('item_key').eq('batch_id', batchId);
      fail(error);
      return (data ?? []).map((r: { item_key: string }) => r.item_key);
    },
    async setPackCheck(batchId, key, on) {
      const { error } = on
        ? await sb.from('varmanshult_pack_checks').upsert({ batch_id: batchId, item_key: key })
        : await sb.from('varmanshult_pack_checks').delete().eq('batch_id', batchId).eq('item_key', key);
      fail(error);
    },
    async clearPackChecks(batchId, prefix) {
      const { error } = await sb.from('varmanshult_pack_checks').delete().eq('batch_id', batchId).like('item_key', `${prefix}%`);
      fail(error);
    },
  };
}

const normProduct = (p: Product): Product => ({ ...p, price: num(p.price) });

/* ======================= DEMO ======================= */
interface DemoState { batches: Batch[]; products: Product[]; orders: OrderWithItems[]; seq: number; categories: CategoryRow[]; pack: Record<string, string[]>; settings: Record<string, unknown>; subscribers: Subscriber[]; waitlist: WaitlistEntry[] }
const KEY = 'vg-demo-v6';

function seedState(): DemoState {
  const bid = 'demo-batch';
  const d = new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10);
  const mk = (n: number, name: string, category: Product['category'], storage: Product['storage_type'], price: number, stock: number): Product => ({
    id: `demo-p${n}`, batch_id: bid, name, description: null, image_url: null, category, storage_type: storage, price,
    vat_rate: 12, stock_total: stock, stock_remaining: stock, is_weight_based: false, is_visible: true, sort_order: n,
  });
  const s: DemoState = {
    batches: [{ id: bid, title: 'Utlämning Vislanda', location: 'Kupans parkering, Vislanda', pickup_date: d,
      pickup_time: '16:00:00', pickup_end_time: '17:00:00', is_active: true, created_at: new Date().toISOString() }],
    products: [
      mk(1, 'Kallrökt lammkorv ca 250g', 'Lamm & Chark', 'Kyld', 69, 20),
      mk(2, 'Lammgrillkorv ca 280g (3 st)/frp', 'Lamm & Chark', 'Fryst', 79, 20),
      mk(3, 'Ölpinne ca 160g (5 st)/frp', 'Lamm & Chark', 'Kyld', 59, 20),
      mk(4, 'Lammfärs ca 500g/frp', 'Lamm & Chark', 'Fryst', 95, 20),
      mk(5, 'Hamburgare av tackakött ca 650g (5 st)/frp', 'Lamm & Chark', 'Fryst', 125, 20),
      mk(6, '15-pack', 'Ägg', 'Rumstemperatur', 65, 30),
      mk(7, '1 flak (30 st)', 'Ägg', 'Rumstemperatur', 125, 10),
      mk(8, '2 flak (60 st)', 'Ägg', 'Rumstemperatur', 240, 5),
    ],
    orders: [], seq: 101, pack: {}, settings: {}, subscribers: [], waitlist: [],
    categories: [
      { id: 'demo-c1', name: 'Lamm & Chark', emoji: '🐑', info_text: INFO_DEFAULT['Lamm & Chark'], sort_order: 1 },
      { id: 'demo-c2', name: 'Ägg', emoji: '🥚', info_text: INFO_DEFAULT['Ägg'], sort_order: 2 },
      { id: 'demo-c3', name: 'Övrigt', emoji: '🌿', info_text: null, sort_order: 3 },
    ],
  };
  // En andra öppen utlämning på annan plats, med mindre sortiment
  const d2 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  s.batches.push({ id: 'demo-batch-2', title: 'Utlämning Alvesta', location: 'Torget, Alvesta', pickup_date: d2,
    pickup_time: '10:00:00', pickup_end_time: '11:00:00', is_active: true, created_at: new Date().toISOString() });
  s.products.filter((p) => ['demo-p1', 'demo-p2', 'demo-p4', 'demo-p6', 'demo-p7'].includes(p.id))
    .forEach((p) => s.products.push({ ...p, id: `demo2-${p.id}`, batch_id: 'demo-batch-2', stock_total: 10, stock_remaining: 10 }));

  // Väntelista och prenumeranter i demot
  const sold = s.products.find((p) => p.id === 'demo2-demo-p7');
  if (sold) { sold.stock_remaining = 0; }
  s.waitlist = [
    { id: 'demo-w1', product_id: 'demo2-demo-p7', batch_id: 'demo-batch-2', product_name: '1 flak (30 st)', email: 'lena@exempel.se', name: 'Lena', created_at: new Date().toISOString(), notified_at: null },
    { id: 'demo-w2', product_id: 'demo2-demo-p7', batch_id: 'demo-batch-2', product_name: '1 flak (30 st)', email: 'olle@exempel.se', name: 'Olle', created_at: new Date().toISOString(), notified_at: null },
  ];
  ['anna.lindqvist@exempel.se', 'erik.j@exempel.se', 'lisa.berg@exempel.se', 'per.nilsson@exempel.se', 'ida.bjork@exempel.se'].forEach((e) => demoSubscribe(s, e, e.split('@')[0].split('.')[0].replace(/^./, (c) => c.toUpperCase())));

  // Historik: tidigare utlämningar med betalda ordrar, så att Ekonomi-fliken har data att visa
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const names = ['Lisa Berg', 'Per Nilsson', 'Eva Lund', 'Olof Ek', 'Sara Holm', 'Nils Strand', 'Emma Sjö', 'Anders Dahl', 'Klara Ström', 'Jonas Viklund', 'Ida Björk', 'Gustav Lind'];
  const tpl = s.products.filter((p) => p.batch_id === bid);
  const pastDates: string[] = [];
  const today = new Date();
  const recent = new Date(today); recent.setDate(today.getDate() - 4); pastDates.push(recent.toISOString().slice(0, 10));
  for (let m = 1; m <= 5; m++) { const x = new Date(today.getFullYear(), today.getMonth() - m, 14, 12); pastDates.push(x.toLocaleDateString('sv-SE')); }
  pastDates.reverse().forEach((date, bi) => {
    const hb = `demo-hist-${bi}`;
    s.batches.push({ id: hb, title: 'Utlämning Vislanda', location: 'Kupans parkering, Vislanda', pickup_date: date, pickup_time: '16:00:00', pickup_end_time: '17:00:00', is_active: false, created_at: date + 'T08:00:00Z' });
    tpl.forEach((p) => s.products.push({ ...p, id: `${hb}-${p.id}`, batch_id: hb, stock_total: p.stock_total * 10, stock_remaining: p.stock_total * 10 }));
    s.products.push({ ...tpl[0], id: `${hb}-skinn`, batch_id: hb, name: 'Fårskinn, garvat', category: 'Övrigt', storage_type: 'Rumstemperatur', price: 795, vat_rate: 25, stock_total: 4, stock_remaining: 4, sort_order: 20 });
    const n = 7 + Math.floor(rnd() * 7);
    for (let k = 0; k < n; k++) {
      const picks = new Map<string, number>();
      const lines = 1 + Math.floor(rnd() * 3);
      for (let l = 0; l < lines; l++) { const pi = Math.floor(rnd() * tpl.length); picks.set(`${hb}-${tpl[pi].id}`, 1 + Math.floor(rnd() * 3)); }
      if (rnd() < 0.08) picks.set(`${hb}-skinn`, 1);
      const nm = names[Math.floor(rnd() * names.length)];
      const r = placeOrder(s, { batch_id: hb, name: nm, phone: '070-000 00 00', email: nm.toLowerCase().replace(/[^a-z]/g, '.') + '@exempel.se', notes: '',
        items: [...picks].map(([product_id, quantity]) => ({ product_id, quantity })) }, true);
      const o = s.orders.find((x) => x.id === r.order_id)!;
      const roll = rnd();
      const method = roll < 0.7 ? 'swish' : roll < 0.9 ? 'cash' : 'invoice';
      const unpaid = method === 'invoice' && bi === pastDates.length - 1;
      Object.assign(o, { payment_method: method, payment_status: unpaid ? 'unpaid' : 'paid', pickup_status: 'picked_up', created_at: date + 'T09:00:00Z',
        paid_at: unpaid ? null : `${date}T${String(15 + Math.floor(rnd() * 2)).padStart(2, '0')}:${String(Math.floor(rnd() * 59)).padStart(2, '0')}:00Z` });
    }
  });

  const samples: [string, string, string, string, [number, number][]][] = [
    ['Anna Lindqvist', '070-512 34 89', 'anna.lindqvist@exempel.se', 'Kommer direkt kl 16.00!', [[1, 2], [4, 2], [7, 1]]],
    ['Erik Johansson', '073-844 19 02', 'erik.j@exempel.se', '', [[5, 2], [2, 1], [3, 2]]],
    ['Karin Holm', '076-219 88 45', 'karin.holm@exempel.se', 'Swishar på plats vid Kupans parkering.', [[8, 1], [1, 1]]],
    ['Johan Svensson', '070-933 61 10', 'johan.svensson@exempel.se', '', [[4, 3], [3, 1], [6, 2]]],
    ['Maria Ek', '072-401 77 23', 'maria.ek@exempel.se', 'Min man hämtar åt mig.', [[2, 2], [6, 1]]],
  ];
  samples.forEach(([name, phone, email, notes, items]) =>
    placeOrder(s, { batch_id: bid, name, phone, email, notes,
      items: items.map(([p, q]) => ({ product_id: `demo-p${p}`, quantity: q })) }));
  Object.assign(s.orders[1], { payment_status: 'paid', pickup_status: 'picked_up', receipt_sent_at: new Date().toISOString() });
  Object.assign(s.orders[3], { payment_status: 'paid' });
  return s;
}

function demoSubscribe(s: DemoState, email: string, name?: string) {
  const e = email.trim().toLowerCase();
  const ex = s.subscribers.find((x) => x.email === e);
  if (ex) { ex.unsubscribed_at = null; if (name) ex.name = name; return; }
  s.subscribers.unshift({ id: `demo-s${Date.now()}${Math.random()}`, email: e, name: name ?? null, token: Math.random().toString(36).slice(2), created_at: new Date().toISOString(), unsubscribed_at: null });
}

function placeOrder(s: DemoState, input: CreateOrderInput, admin = false): CreateOrderResult {
  const batch = s.batches.find((b) => b.id === input.batch_id);
  if (!batch || (!batch.is_active && !admin)) throw new Error('Utlämningen är inte öppen för bokning');
  if (!input.items.length) throw new Error('Varukorgen är tom');
  for (const it of input.items) {
    const p = s.products.find((x) => x.id === it.product_id);
    if (!p) throw new Error('Produkten finns inte i denna utlämning');
    if (p.stock_remaining < it.quantity) throw new Error(`Slut i lager: ${p.name}`);
  }
  const id = `demo-o${s.seq}`;
  const items: OrderItem[] = input.items.map((it, n) => {
    const p = s.products.find((x) => x.id === it.product_id)!;
    p.stock_remaining -= it.quantity;
    return { id: `${id}-i${n}`, order_id: id, product_id: p.id, product_name: p.name, quantity: it.quantity,
      unit_price: p.price, vat_rate: p.vat_rate, actual_weight: null };
  });
  const total = items.reduce((t, i) => t + lineTotal(i), 0);
  s.orders.push({ id, order_number: s.seq, batch_id: input.batch_id, customer_name: input.name,
    customer_phone: input.phone, customer_email: input.email, notes: input.notes || null, total_amount: total,
    payment_status: 'unpaid', payment_method: 'swish', pickup_status: 'booked', receipt_sent_at: null,
    created_at: new Date().toISOString(), public_token: `t${s.seq}-${Math.random().toString(36).slice(2, 10)}`, items });
  if (input.subscribe && input.email) demoSubscribe(s, input.email, input.name);
  return { order_id: id, order_number: s.seq++, total_amount: total, public_token: s.orders[s.orders.length - 1].public_token };
}

function makeDemoApi(): Api {
  let state: DemoState;
  try { state = JSON.parse(localStorage.getItem(KEY) ?? '') as DemoState; } catch { state = seedState(); }
  if (!state?.batches) state = seedState();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } };
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  const wait = () => new Promise((r) => setTimeout(r, 150));

  return {
    async getPublic() {
      await wait();
      const today = new Date().toLocaleDateString('sv-SE');
      const batches = state.batches.filter((b) => b.is_active && b.kind !== 'shop' && b.pickup_date >= today).sort((a, b) => (a.pickup_date + a.pickup_time).localeCompare(b.pickup_date + b.pickup_time));
      const ids = new Set(batches.map((b) => b.id));
      return clone({ batches, products: state.products.filter((p) => ids.has(p.batch_id) && p.is_visible).sort((a, b) => a.sort_order - b.sort_order), categories: [...state.categories].sort((a, b) => a.sort_order - b.sort_order) });
    },
    subscribeProducts() { return () => {}; },
    async createOrder(input) { await wait(); const r = placeOrder(state, input); save(); return r; },
    async getSession() { return localStorage.getItem('vg-demo-login') ? { email: 'demo@varmanshult.se' } : null; },
    async isAdmin() { return true; },
    async signIn() { localStorage.setItem('vg-demo-login', '1'); },
    async signOut() { localStorage.removeItem('vg-demo-login'); },
    async listBatches() { return clone(state.batches).sort((a, b) => b.pickup_date.localeCompare(a.pickup_date)); },
    async saveBatch(b) {
      if (b.id) Object.assign(state.batches.find((x) => x.id === b.id)!, b);
      else state.batches.push({ id: `demo-b${Date.now()}`, title: '', location: '', pickup_date: '', pickup_time: '16:00',
        pickup_end_time: null, is_active: false, created_at: new Date().toISOString(), ...b } as Batch);
      save();
    },
    async createBatch(b) {
      const nb = { id: `demo-b${Date.now()}`, title: '', location: '', pickup_date: '', pickup_time: '16:00', pickup_end_time: null, created_at: new Date().toISOString(), ...b, is_active: false } as Batch;
      state.batches.push(nb); save(); return clone(nb);
    },
    async setBatchOpen(id, open) { state.batches.find((b) => b.id === id)!.is_active = open; save(); },
    async listProducts(batchId) { return clone(state.products.filter((p) => p.batch_id === batchId)).sort((a, b) => a.sort_order - b.sort_order); },
    async saveProduct(p) {
      if (p.id) Object.assign(state.products.find((x) => x.id === p.id)!, p);
      else state.products.push({ id: `demo-p${Date.now()}`, description: null, image_url: null, is_visible: true, category: 'Övrigt', storage_type: 'Kyld',
        price: 0, vat_rate: 12, stock_total: 0, stock_remaining: 0, is_weight_based: false, sort_order: 99, name: '', ...p } as Product);
      save();
    },
    async deleteProduct(id) { state.products = state.products.filter((p) => p.id !== id); save(); },
    async listOrders(batchId) { return clone(state.orders.filter((o) => o.batch_id === batchId)); },
    async updateOrder(id, patch) {
      const o = state.orders.find((x) => x.id === id)!;
      if (patch.payment_status === 'paid' && o.payment_status !== 'paid') patch = { ...patch, paid_at: new Date().toISOString() };
      if (patch.payment_status === 'unpaid') patch = { ...patch, paid_at: null };
      Object.assign(o, patch); save();
    },
    async deleteOrder(orderId) {
      const o = state.orders.find((x) => x.id === orderId);
      if (!o) throw new Error('Ordern finns inte');
      o.items.forEach((i) => {
        const p = state.products.find((x) => x.id === i.product_id);
        if (p) p.stock_remaining = Math.min(p.stock_total, p.stock_remaining + i.quantity);
      });
      state.orders = state.orders.filter((x) => x.id !== orderId);
      save();
    },
    async updateItems(orderId, items) {
      const o = state.orders.find((x) => x.id === orderId)!;
      o.items = clone(items);
      o.total_amount = items.reduce((s, i) => s + lineTotal(i), 0);
      save();
      return o.total_amount;
    },
    async sendReceipt(orderId) {
      await wait();
      const at = new Date().toISOString();
      state.orders.find((o) => o.id === orderId)!.receipt_sent_at = at;
      save();
      return at;
    },
    async posSale(batchId, lines, method, opts) {
      await wait();
      const r = placeOrder(state, { batch_id: batchId, name: opts?.name || 'Kassaköp', phone: '', email: (opts?.email ?? '').trim().toLowerCase(), notes: 'Köp på plats (kassa)', items: lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity })) }, true);
      const o = state.orders.find((x) => x.id === r.order_id)!;
      o.items.forEach((i) => { const w = lines.find((l) => l.product_id === i.product_id)?.weight; if (w) i.actual_weight = w; });
      o.total_amount = Math.round(o.items.reduce((t, i) => t + lineTotal(i), 0) * 100) / 100;
      Object.assign(o, { payment_status: 'paid', pickup_status: 'picked_up', payment_method: method, paid_at: new Date().toISOString() });
      save();
      return { ...r, total_amount: o.total_amount };
    },
    async getShopBatch() {
      let b = state.batches.find((x) => x.kind === 'shop');
      if (!b) {
        b = { id: 'demo-shop', title: 'Gårdsbutiken', location: 'På gården', pickup_date: new Date().toLocaleDateString('sv-SE'), pickup_time: '00:00', pickup_end_time: null, is_active: false, kind: 'shop', created_at: new Date().toISOString() };
        state.batches.push(b);
        const tpl = state.products.filter((p) => p.batch_id === 'demo-batch');
        tpl.forEach((p, i) => state.products.push({ ...p, id: `demo-shop-p${i}`, batch_id: 'demo-shop', stock_total: 15, stock_remaining: 15 }));
        state.products.push({ ...tpl[0], id: 'demo-shop-box', batch_id: 'demo-shop', name: 'Köttlåda lamm', description: 'blandade styckdetaljer', price: 189, is_weight_based: true, stock_total: 6, stock_remaining: 6, sort_order: 0 });
        save();
      }
      return clone(b);
    },
    async notify(action, payload) {
      await wait(); let sent = 0; const now = new Date().toISOString();
      if (action === 'reminders') state.orders.filter((o) => o.batch_id === payload.batch_id && o.pickup_status === 'booked' && o.customer_email && !o.reminder_sent_at).forEach((o) => { o.reminder_sent_at = now; sent++; });
      if (action === 'waitlist') {
        const p = state.products.find((x) => x.id === payload.product_id);
        if (!p || p.stock_remaining <= 0) throw new Error('Produkten är fortfarande slutsåld');
        state.waitlist.filter((w) => w.product_id === payload.product_id && !w.notified_at).forEach((w) => { w.notified_at = now; sent++; });
      }
      if (action === 'newsletter') {
        const b = state.batches.find((x) => x.id === payload.batch_id);
        if (!b?.is_active) throw new Error('Öppna utlämningen för bokning innan du skickar utskicket');
        sent = state.subscribers.filter((x) => !x.unsubscribed_at).length; b.announced_at = now;
      }
      save(); return { sent, failed: 0 };
    },
    async listSubscribers() { return clone(state.subscribers); },
    async removeSubscriber(id) { state.subscribers = state.subscribers.filter((x) => x.id !== id); save(); },
    async listWaitlist() { return clone(state.waitlist); },
    async deleteWaitlist(id) { state.waitlist = state.waitlist.filter((x) => x.id !== id); save(); },
    async subscribe(email, name) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Ogiltig e-postadress');
      demoSubscribe(state, email, name); save();
    },
    async unsubscribe(token) { const x = state.subscribers.find((s) => s.token === token); if (x) { x.unsubscribed_at = new Date().toISOString(); save(); } return !!x; },
    async joinWaitlist(productId, email, name) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Ogiltig e-postadress');
      const p = state.products.find((x) => x.id === productId); if (!p) throw new Error('Produkten finns inte');
      const e = email.trim().toLowerCase();
      if (!state.waitlist.some((w) => w.product_id === productId && w.email === e))
        state.waitlist.unshift({ id: `demo-w${Date.now()}`, product_id: productId, batch_id: p.batch_id, product_name: p.name, email: e, name: name ?? null, created_at: new Date().toISOString(), notified_at: null });
      save();
    },
    async reorderItems(token) { const o = state.orders.find((x) => x.public_token === token); return o ? o.items.map((i) => ({ name: i.product_name, quantity: i.quantity })) : []; },
    async getReceipt(token) {
      const o = state.orders.find((x) => x.public_token === token); if (!o) return null;
      const b = state.batches.find((x) => x.id === o.batch_id);
      return clone({ order_number: o.order_number, customer_name: o.customer_name, created_at: o.created_at, paid_at: o.paid_at ?? null, payment_status: o.payment_status,
        payment_method: o.payment_method, total_amount: o.total_amount, location: b?.location ?? '', pickup_date: b?.pickup_date ?? '', kind: b?.kind ?? 'pickup',
        items: o.items.map((i) => ({ name: i.product_name, quantity: i.quantity, unit_price: i.unit_price, vat_rate: i.vat_rate, actual_weight: i.actual_weight })) });
    },
    async listCategories() { return clone(state.categories).sort((a, b) => a.sort_order - b.sort_order); },
    async saveCategory(c) {
      const dup = state.categories.find((x) => x.name.toLowerCase() === (c.name ?? '').toLowerCase() && x.id !== c.id);
      if (c.name !== undefined && dup) throw new Error('Det finns redan en kategori med det namnet');
      let row = state.categories.find((x) => x.id === c.id);
      if (row) {
        if (c.name && c.name !== row.name) state.products.forEach((p) => { if (p.category === row!.name) p.category = c.name!; });
        Object.assign(row, c);
      } else {
        row = { id: `demo-c${Date.now()}`, name: '', emoji: null, info_text: null, sort_order: state.categories.length + 1, ...c } as CategoryRow;
        state.categories.push(row);
      }
      save(); return clone(row);
    },
    async deleteCategory(id) {
      const c = state.categories.find((x) => x.id === id);
      if (c && state.products.some((p) => p.category === c.name)) throw new Error('Kategorin används av produkter. Flytta dem först.');
      state.categories = state.categories.filter((x) => x.id !== id); save();
    },
    async uploadImage(file) {
      await wait();
      return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('Kunde inte läsa bilden')); r.readAsDataURL(file); });
    },
    async copyProducts(from, to, pick) {
      const src = state.products.filter((p) => p.batch_id === from && (!pick || pick.some((x) => x.id === p.id)));
      src.forEach((p, i) => {
        const st = pick?.find((x) => x.id === p.id)?.stock;
        state.products.push({ ...copyFields(p, to), ...(st === undefined ? {} : { stock_total: st, stock_remaining: st }), id: `demo-p${Date.now()}-${i}` } as Product);
      });
      save(); return src.length;
    },
    async deleteBatch(id) {
      if (state.orders.some((o) => o.batch_id === id)) throw new Error('Utlämningen har ordrar och kan inte tas bort.');
      state.batches = state.batches.filter((b) => b.id !== id);
      state.products = state.products.filter((p) => p.batch_id !== id); save();
    },
    async listAllOrders() {
      return clone(state.orders.map((o) => {
        const b = state.batches.find((x) => x.id === o.batch_id);
        return { ...o, pickup_date: b?.pickup_date ?? o.created_at.slice(0, 10), batch_title: b?.title ?? '', batch_kind: b?.kind ?? 'pickup' };
      }));
    },
    async getSetting(key) { return (clone(state.settings[key] ?? null)) as never; },
    async saveSetting(key, value) { state.settings[key] = clone(value); save(); },
    async getPackChecks(batchId) { return [...(state.pack[batchId] ?? [])]; },
    async setPackCheck(batchId, key, on) {
      const cur = new Set(state.pack[batchId] ?? []); if (on) cur.add(key); else cur.delete(key);
      state.pack[batchId] = [...cur]; save();
    },
    async clearPackChecks(batchId, prefix) { state.pack[batchId] = (state.pack[batchId] ?? []).filter((k) => !k.startsWith(prefix)); save(); },
  };
}

export const api: Api = isDemo ? makeDemoApi() : makeSupabaseApi();
