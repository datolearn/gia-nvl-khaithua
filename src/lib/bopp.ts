import type { PriceItem, PriceNote } from '@/types';
import { formatMoney } from './text';

export type OppColumn = 'std' | 'cov20' | 'cov50' | 'blk50' | 'blk90' | 'pinkLe50' | 'pinkGt50';

export interface OppRow {
  key: string;
  stt: string;
  label: string;
  cells: Partial<Record<OppColumn, PriceItem>>;
}

function classify(item: PriceItem): OppColumn | null {
  // The names repeat their surcharge, e.g. "(-150 đ/m²)", whose digits must not be read as a percentage
  const text = `${item.spec} ${item.item_name}`.toLowerCase().replace(/\([^)]*đ[^)]*\)/g, ' ');
  const black = /đen|黑/.test(text);
  const pink = /hồng|tím|红|紫/.test(text);
  if (/标准|tiêu chuẩn/.test(text)) return 'std';
  if (/(≤|<=)\s*20/.test(text)) return 'cov20';
  if (/20\s*%?\s*[–-]\s*50/.test(text)) return 'cov50';
  if (black && text.includes('50')) return 'blk50';
  if (black && text.includes('90')) return 'blk90';
  if (pink && text.includes('>')) return 'pinkGt50';
  if (pink && /≤|<=/.test(text)) return 'pinkLe50';
  return null;
}

/** One row per number of colors, one cell per ink coverage. */
export function groupOppRows(items: PriceItem[]): OppRow[] {
  const map = new Map<string, OppRow>();
  for (const item of items) {
    const key = item.sub_group || item.section || item.item_code;
    let row = map.get(key);
    if (!row) {
      row = { key, stt: String(map.size + 1), label: item.section || item.sub_group || key, cells: {} };
      map.set(key, row);
    }
    const column = classify(item);
    if (column) row.cells[column] = item;
  }
  return [...map.values()];
}

function signed(n: number): string {
  return `${n < 0 ? '-' : '+'}${formatMoney(Math.abs(n))}`;
}

function describeDeltas(deltas: number[]): string {
  if (deltas.length === 0) return '';
  const min = Math.min(...deltas);
  const max = Math.max(...deltas);
  if (min !== max) return `(${signed(min)} đến ${signed(max)} đ)`;
  return min === 0 ? '(bằng giá chuẩn)' : `(${signed(min)} đ)`;
}

/** Difference to the standard price, read from the price list itself so it can never disagree with it. */
export function oppColumnDelta(rows: OppRow[], column: OppColumn): string {
  return describeDeltas(
    rows.flatMap(({ cells }) => {
      const base = cells.std?.sell_price ?? null;
      const price = cells[column]?.sell_price ?? null;
      return base === null || price === null ? [] : [price - base];
    })
  );
}

/** Extra charge of 18µm film over 15µm film. */
export function oppFilm18Delta(rows: OppRow[]): string {
  return describeDeltas(
    rows.flatMap(({ cells: { std } }) =>
      std && std.sell_price !== null && std.secondary_price !== null ? [std.secondary_price - std.sell_price] : []
    )
  );
}

/** Surcharges that are only written as text in the notes of the price list. */
export function findOppNotes(notes: PriceNote[]) {
  const find = (re: RegExp) => notes.find((n) => re.test(n.note_text));
  return {
    header: find(/giá màng trắng|白膜价格/i),
    metallic: find(/ánh\s*kim|ánh\s*bạc|金色|银色/i),
    whiteBase: find(/nền trắng nhiều|打白底/i),
    customerFilm: find(/hao tổn/i),
    matte: find(/màng mờ/i),
  };
}

/** The "+100 đ" amounts written after `keyword`, in the order they appear. */
export function surchargeAmounts(note: PriceNote | undefined, keyword: RegExp): string[] {
  const text = note?.note_text ?? '';
  const start = text.search(keyword);
  if (start < 0) return [];
  return [...text.slice(start).matchAll(/\+\s*(\d[\d.,]*)\s*đ/gi)].map((m) => m[1]);
}
