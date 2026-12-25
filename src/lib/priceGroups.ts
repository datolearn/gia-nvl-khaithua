import type { PriceItem } from '@/types';

export interface PriceGroup {
  key: string;
  /** From the widest heading to the narrowest, e.g. ["Túi viền", "May quai"] */
  path: string[];
  items: PriceItem[];
}

/** Headings a row belongs under, without repeating a level that says the same thing. */
export function groupPath(item: PriceItem, categoryName: string | null, withSection: boolean): string[] {
  const levels = [categoryName, item.sub_group, withSection ? item.section : null];
  return levels.filter((l, i): l is string => Boolean(l) && levels.indexOf(l) === i);
}

/**
 * Puts rows of the same heading together, headings in order of first appearance, so the
 * best search hit stays on top. Returns null when headings would outnumber useful rows.
 */
export function groupItems(items: PriceItem[], pathOf: (item: PriceItem) => string[]): PriceGroup[] | null {
  const groups = new Map<string, PriceGroup>();
  for (const item of items) {
    const path = pathOf(item);
    if (path.length === 0) return null;
    const key = path.join('|');
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, path, items: [item] });
  }
  return items.length > 3 && groups.size > items.length / 2 ? null : [...groups.values()];
}

/** The unit shared by every row, or null when rows are priced in different units. */
export function commonUnit(items: PriceItem[]): string | null {
  const unit = items[0]?.unit;
  return unit && items.every((i) => i.unit === unit) ? unit : null;
}
