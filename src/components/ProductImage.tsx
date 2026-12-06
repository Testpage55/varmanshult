import { useState } from 'react';
import { cx } from './ui';
import type { Category, Product } from '../types/database';

// Platshållare per kategori när produkten saknar bild
const PH: Record<Category, { bg: string; emoji: string }> = {
  'Lamm & Chark': { bg: 'from-sand to-[#E6DCCB]', emoji: '🐑' },
  'Ägg': { bg: 'from-ochre-soft to-[#EFE1CC]', emoji: '🥚' },
  'Övrigt': { bg: 'from-forest-soft to-[#DCE6DE]', emoji: '🌿' },
};

export default function ProductImage({ p, className }: { p: Pick<Product, 'image_url' | 'category' | 'name'>; className?: string }) {
  const [err, setErr] = useState(false);
  if (p.image_url && !err) {
    return <img src={p.image_url} alt={p.name} loading="lazy" onError={() => setErr(true)} className={cx('h-full w-full object-cover', className)} />;
  }
  const ph = PH[p.category] ?? PH['Övrigt'];
  return (
    <div className={cx('grid h-full w-full place-items-center bg-gradient-to-br text-5xl', ph.bg, className)}>
      <span className="drop-shadow-sm">{ph.emoji}</span>
    </div>
  );
}
