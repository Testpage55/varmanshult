import { QRCodeSVG } from 'qrcode.react';
import { kr } from '../lib/format';
import { buildSwishPayload, swishNumber } from '../lib/swish';
import { Sheet } from './ui';
import type { Order } from '../types/database';

export default function SwishModal({ order, onClose }: { order: Order; onClose: () => void }) {
  return (
    <Sheet title={`Swish · Order #${order.order_number}`} onClose={onClose}>
      <div className="text-center">
        <div className="mx-auto w-fit rounded-3xl bg-white p-4 shadow ring-1 ring-line">
          <QRCodeSVG value={buildSwishPayload(order.total_amount, `Order ${order.order_number}`)} size={Math.min(300, window.innerWidth - 100)} />
        </div>
        <div className="mt-4 text-4xl font-extrabold text-forest">{kr(order.total_amount)}</div>
        <div className="mt-1 text-ink/60">{order.customer_name} · Meddelande: Order {order.order_number}</div>
        <div className="mt-1 text-sm text-ink/50">Swish-nummer {swishNumber}</div>
      </div>
    </Sheet>
  );
}
