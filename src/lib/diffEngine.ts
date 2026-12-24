import type { DiffItemPreview, DiffSummary, PriceItem } from '@/types';
import { formatMoney } from './text';

export interface ComputedDiffResult {
  enrichedItems: PriceItem[];
  diffRows: DiffItemPreview[];
  summary: DiffSummary;
}

function samePrice(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) <= 0.0001;
}

function describeOtherPrices(oldItem: PriceItem, item: PriceItem): string {
  const fields = [
    ['Giá CN', oldItem.worker_price, item.worker_price],
    ['Tổ trưởng', oldItem.leader_price, item.leader_price],
    [item.secondary_label || oldItem.secondary_label || 'Giá phụ', oldItem.secondary_price, item.secondary_price],
  ] as const;
  return fields
    .filter(([, before, after]) => !samePrice(before, after))
    .map(([label, before, after]) => `${label}: ${formatMoney(before, item.currency)} → ${formatMoney(after, item.currency)}`)
    .join(' · ');
}

/**
 * Compare newly parsed items against the currently active version's items.
 * Enriches each new item with `prev_sell_price` and `price_change_pct` so the UI
 * can show instant +X% / -Y% badges without extra joins.
 */
export function computePriceDiff(
  newItems: PriceItem[],
  currentItems: PriceItem[]
): ComputedDiffResult {
  const oldMap = new Map<string, PriceItem>();
  for (const item of currentItems) {
    oldMap.set(item.item_key, item);
  }

  const newKeys = new Set<string>();
  const diffRows: DiffItemPreview[] = [];
  const summary: DiffSummary = {
    added: 0,
    updated: 0,
    increased: 0,
    decreased: 0,
    removed: 0,
    unchanged: 0,
  };

  const enrichedItems = newItems.map((item) => {
    newKeys.add(item.item_key);
    const oldItem = oldMap.get(item.item_key);

    if (!oldItem) {
      summary.added += 1;
      diffRows.push({
        status: 'added',
        item_key: item.item_key,
        sub_group: item.sub_group,
        item_name: item.item_name,
        spec: item.spec,
        old_price: null,
        new_price: item.sell_price,
        change_pct: null,
        unit: item.unit,
      });
      return { ...item, prev_sell_price: null, price_change_pct: null };
    }

    const oldPrice = oldItem.sell_price;
    const newPrice = item.sell_price;
    const detail = describeOtherPrices(oldItem, item) || undefined;

    if (oldPrice !== null && newPrice !== null && Math.abs(newPrice - oldPrice) > 0.0001) {
      const pct = oldPrice > 0 ? Number((((newPrice - oldPrice) / oldPrice) * 100).toFixed(2)) : null;
      const status = newPrice > oldPrice ? 'increased' : 'decreased';
      summary.updated += 1;
      if (status === 'increased') summary.increased += 1;
      else summary.decreased += 1;

      diffRows.push({
        status,
        item_key: item.item_key,
        sub_group: item.sub_group,
        item_name: item.item_name,
        spec: item.spec,
        old_price: oldPrice,
        new_price: newPrice,
        change_pct: pct,
        unit: item.unit,
        detail,
      });

      return { ...item, prev_sell_price: oldPrice, price_change_pct: pct };
    }

    if (detail || !samePrice(oldPrice, newPrice)) {
      summary.updated += 1;
      diffRows.push({
        status: 'other',
        item_key: item.item_key,
        sub_group: item.sub_group,
        item_name: item.item_name,
        spec: item.spec,
        old_price: oldPrice,
        new_price: newPrice,
        change_pct: null,
        unit: item.unit,
        detail,
      });
    } else {
      summary.unchanged += 1;
    }
    return {
      ...item,
      prev_sell_price: oldPrice,
      price_change_pct: 0,
    };
  });

  // Track removed items
  for (const oldItem of currentItems) {
    if (!newKeys.has(oldItem.item_key)) {
      summary.removed += 1;
      diffRows.push({
        status: 'removed',
        item_key: oldItem.item_key,
        sub_group: oldItem.sub_group,
        item_name: oldItem.item_name,
        spec: oldItem.spec,
        old_price: oldItem.sell_price,
        new_price: null,
        change_pct: null,
        unit: oldItem.unit,
      });
    }
  }

  return { enrichedItems, diffRows, summary };
}
