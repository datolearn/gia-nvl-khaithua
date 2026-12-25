import React from 'react';
import type { PriceItem } from '@/types';
import { formatMoney, formatPct } from '@/lib/text';

/** How the selling price moved: the old price, then an arrow, sign and percentage. Renders nothing when it did not move. */
export const PriceChange: React.FC<{ item: PriceItem; className?: string }> = ({ item, className = '' }) => {
  const pct = item.price_change_pct ?? 0;
  if (pct === 0) return null;
  return (
    <span className={`text-[13px] font-normal tabular-nums whitespace-nowrap ${className}`}>
      <span className="text-slate-600">trước {formatMoney(item.prev_sell_price, item.currency)}</span>{' '}
      <span className={`font-bold ${pct > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
        {pct > 0 ? '▲' : '▼'} {formatPct(pct)}
      </span>
    </span>
  );
};
