import type { DiffItemPreview, DiffSummary, PriceItem } from '@/types';
import { secondaryLabel } from './priceText';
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

function changePct(before: number | null, after: number | null): number | null {
  if (before === null || after === null || before <= 0) return null;
  return Number((((after - before) / before) * 100).toFixed(2));
}

function largest(pcts: Array<number | null>): number | null {
  return pcts.reduce((max, p) => (p !== null && (max === null || Math.abs(p) > Math.abs(max)) ? p : max), null);
}

/** Worker, leader, secondary prices, unit and currency changes on a row that exists in both versions. */
function otherPriceChanges(
  oldItem: PriceItem,
  item: PriceItem
): { detail?: string; pcts: Array<number | null>; unitChanged: boolean } {
  const fields = [
    ['Giá CN', oldItem.worker_price, item.worker_price],
    ['Tổ trưởng', oldItem.leader_price, item.leader_price],
    [secondaryLabel(item.secondary_label ? item : oldItem), oldItem.secondary_price, item.secondary_price],
  ] as const;
  const changed = fields.filter(([, before, after]) => !samePrice(before, after));
  const pcts = changed.map(([, before, after]) => changePct(before, after));
  const parts = changed.map(([label, before, after], i) => {
    const pct = pcts[i];
    const suffix = pct === null ? '' : ` (${pct > 0 ? '+' : ''}${pct}%)`;
    return `${label}: ${formatMoney(before, item.currency)} → ${formatMoney(after, item.currency)}${suffix}`;
  });

  const oldUnit = (oldItem.unit || '').trim();
  const newUnit = (item.unit || '').trim();
  const oldCur = (oldItem.currency || 'VND').trim();
  const newCur = (item.currency || 'VND').trim();
  let unitChanged = false;
  if (oldUnit !== newUnit) {
    unitChanged = true;
    parts.push(`ĐVT: ${oldUnit || '—'} → ${newUnit || '—'}`);
  }
  if (oldCur !== newCur) {
    unitChanged = true;
    parts.push(`Tiền tệ: ${oldCur} → ${newCur}`);
  }

  return { detail: parts.join(' · ') || undefined, pcts, unitChanged };
}

/** Count parsed rows that have an explicit 0 in any price column (often a typo or broken formula). */
export function countZeroPriceItems(items: PriceItem[]): number {
  return items.filter(
    (it) => it.sell_price === 0 || it.worker_price === 0 || it.secondary_price === 0
  ).length;
}

/** Biggest price moves first; rows without a percentage (new, removed) keep their order after them. */
export function sortByChange(rows: DiffItemPreview[]): DiffItemPreview[] {
  const size = (r: DiffItemPreview) => (r.max_change_pct === null ? -1 : Math.abs(r.max_change_pct));
  return [...rows].sort((a, b) => size(b) - size(a));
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
        max_change_pct: null,
        unit: item.unit,
        currency: item.currency,
      });
      return { ...item, prev_sell_price: null, price_change_pct: null };
    }

    const oldPrice = oldItem.sell_price;
    const newPrice = item.sell_price;
    const { detail, pcts, unitChanged } = otherPriceChanges(oldItem, item);

    if (oldPrice !== null && newPrice !== null && Math.abs(newPrice - oldPrice) > 0.0001) {
      const pct = changePct(oldPrice, newPrice);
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
        max_change_pct: largest([pct, ...pcts]),
        unit: item.unit,
        currency: item.currency,
        unit_changed: unitChanged || undefined,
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
        max_change_pct: largest(pcts),
        unit: item.unit,
        currency: item.currency,
        unit_changed: unitChanged || undefined,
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
        max_change_pct: null,
        unit: oldItem.unit,
        currency: oldItem.currency,
      });
    }
  }

  return { enrichedItems, diffRows, summary };
}
