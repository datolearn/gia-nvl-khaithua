import type { PriceItem } from '@/types';
import { amountToInput, parseAmount } from './numberInput';
import { buildSearchText, normalizeKeySegment } from './text';

export interface QuickRow {
  /** Row this was loaded from; keeps its key (price history) and hidden fields. */
  source?: PriceItem;
  sub_group: string;
  section: string;
  item_code: string;
  item_name: string;
  spec: string;
  unit: string;
  worker_price: string;
  sell_price: string;
  secondary_price: string;
  secondary_label: string;
  note: string;
}

export function itemToQuickRow(item: PriceItem): QuickRow {
  return {
    source: item,
    sub_group: item.sub_group,
    section: item.section,
    item_code: item.item_code,
    item_name: item.item_name,
    spec: item.spec,
    unit: item.unit,
    worker_price: amountToInput(item.worker_price),
    sell_price: amountToInput(item.sell_price),
    secondary_price: amountToInput(item.secondary_price),
    secondary_label: item.secondary_label,
    note: item.note,
  };
}

export function quickRowsToItems(
  rows: QuickRow[],
  opts: { categoryCode: string; defaultGroup: string; effectiveDate: string }
): { items: PriceItem[]; errors: string[] } {
  const items: PriceItem[] = [];
  const errors: string[] = [];
  const usedKeys = new Set(rows.flatMap((r) => (r.source ? [r.source.item_key] : [])));

  rows.forEach((r, idx) => {
    const name = r.item_name.trim();
    const rawPrices = [r.worker_price, r.sell_price, r.secondary_price];
    if (!name && rawPrices.every((p) => !p.trim())) return;
    const label = `Dòng ${idx + 1}${name ? ` (${name})` : ''}`;
    if (!name) {
      errors.push(`${label}: chưa có tên mặt hàng.`);
      return;
    }
    const prices = rawPrices.map((p) => (p.trim() ? parseAmount(p) : null));
    if (prices.some((p, i) => p === null && rawPrices[i].trim())) {
      errors.push(`${label}: đơn giá không hợp lệ.`);
      return;
    }
    if (prices.every((p) => p === null)) {
      errors.push(`${label}: chưa có đơn giá. Nếu muốn gỡ mặt hàng, hãy bấm × ở cuối dòng.`);
      return;
    }
    const [worker, sell, secondary] = prices;
    const sub = r.sub_group.trim() || opts.defaultGroup;
    const section = r.section.trim() || sub;
    const spec = r.spec.trim();
    const unit = r.unit.trim() || 'đ/kg';
    const note = r.note.trim();
    const itemCode = r.item_code.trim() || String(idx + 1);
    const src = r.source;
    const sameIdentity =
      src !== undefined &&
      src.sub_group === sub &&
      (src.section || src.sub_group) === section &&
      src.item_name === name &&
      src.spec === spec;

    let key: string;
    if (src && sameIdentity) {
      key = src.item_key;
    } else {
      // Same key format as parseStandardTemplate, so Excel uploads and quick edits line up
      const base = [opts.categoryCode, sub, section, name, spec || 'STD'].map(normalizeKeySegment).join('|');
      key = base;
      let dup = 2;
      while (usedKeys.has(key)) key = `${base}_${dup++}`;
      usedKeys.add(key);
    }

    items.push({
      category_code: opts.categoryCode,
      item_key: key,
      sub_group: sub,
      section,
      item_code: itemCode,
      item_name: name,
      spec,
      gsm: src?.gsm ?? null,
      width_cm: src?.width_cm ?? null,
      unit,
      currency: src?.currency ?? 'VND',
      worker_price: worker,
      leader_price: src?.leader_price ?? null,
      sell_price: sell,
      secondary_price: secondary,
      secondary_label: r.secondary_label.trim(),
      prev_sell_price: null,
      price_change_pct: null,
      sheet_effective_date: opts.effectiveDate,
      note,
      search_text: buildSearchText(sub, section, itemCode, name, spec, unit, note),
      sort_order: items.length + 1,
    });
  });

  return { items, errors };
}
