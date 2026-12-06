export type Category = string;
export type StorageType = 'Fryst' | 'Kyld' | 'Rumstemperatur';
export type VatRate = 12 | 25;
export type PaymentStatus = 'unpaid' | 'paid';
export type PaymentMethod = 'swish' | 'cash' | 'invoice';
export type PickupStatus = 'booked' | 'picked_up';

export const STORAGE_TYPES: StorageType[] = ['Fryst', 'Kyld', 'Rumstemperatur'];

export interface Batch {
  id: string;
  title: string;
  location: string;
  pickup_date: string;
  pickup_time: string;
  pickup_end_time: string | null;
  is_active: boolean;
  created_at: string;
  kind?: 'pickup' | 'shop';
  announced_at?: string | null;
}

export interface Product {
  id: string;
  batch_id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  category: Category;
  storage_type: StorageType;
  price: number;
  vat_rate: VatRate;
  stock_total: number;
  stock_remaining: number;
  is_weight_based: boolean;
  is_visible: boolean;
  sort_order: number;
}

export interface CategoryRow {
  id: string;
  name: string;
  emoji: string | null;
  info_text: string | null;
  sort_order: number;
}

export interface Order {
  id: string;
  order_number: number;
  batch_id: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  notes: string | null;
  total_amount: number;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod;
  pickup_status: PickupStatus;
  receipt_sent_at: string | null;
  paid_at?: string | null;
  public_token?: string;
  reminder_sent_at?: string | null;
  created_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  vat_rate: VatRate;
  actual_weight: number | null;
}

export interface OrderWithItems extends Order {
  items: OrderItem[];
}

export interface CreateOrderResult {
  order_id: string;
  order_number: number;
  total_amount: number;
  public_token?: string;
}

export interface PublicData {
  batches: Batch[];
  products: Product[];
  categories: CategoryRow[];
}

export interface CreateOrderInput {
  batch_id: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
  items: { product_id: string; quantity: number }[];
  subscribe?: boolean;
}

export interface PosLine { product_id: string; quantity: number; weight?: number | null }

export interface Subscriber { id: string; email: string; name: string | null; token: string; created_at: string; unsubscribed_at: string | null }

export interface WaitlistEntry {
  id: string; product_id: string | null; batch_id: string | null; product_name: string;
  email: string; name: string | null; created_at: string; notified_at: string | null;
}

export interface ReceiptData {
  order_number: number; customer_name: string; created_at: string; paid_at: string | null;
  payment_status: PaymentStatus; payment_method: PaymentMethod; total_amount: number;
  location: string; pickup_date: string; kind: 'pickup' | 'shop';
  items: { name: string; quantity: number; unit_price: number; vat_rate: number; actual_weight: number | null }[];
}
