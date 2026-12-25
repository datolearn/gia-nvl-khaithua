import type { PriceItem } from '@/types';
import { formatDateVN, formatMoney } from './text';

const CJK = /[\u3400-\u9fff]+/g;

/** Only for rows whose sheet left the label blank */
const DEFAULT_SECONDARY_LABEL: Record<string, string> = {
  cat_manh: 'ĐG cơ bản',
  cat_quai: 'ĐG cơ bản',
  nvl_quai: 'Loại AB',
  nvl_vkd_pe: 'Màu trắng',
  nvl_opp: 'Màng 18µm',
};

export const GENERIC_SECONDARY_LABEL = 'Giá khác';

/** What `secondary_price` means on this row: every price list stores something different there. */
export function secondaryLabel(item: PriceItem): string {
  const fromSheet = item.secondary_label.replace(CJK, ' ').replace(/\s+/g, ' ').trim();
  return fromSheet || DEFAULT_SECONDARY_LABEL[item.category_code] || GENERIC_SECONDARY_LABEL;
}

/** Column title for these rows. Falls back to a neutral title when the rows disagree. */
export function secondaryHeader(items: PriceItem[]): string {
  const labels = new Set(items.filter((i) => i.secondary_price !== null).map(secondaryLabel));
  return labels.size === 1 ? [...labels][0] : GENERIC_SECONDARY_LABEL;
}

/** Quai rows that only exist as grade AB keep that price in the main column. */
export function isOnlyGradeAB(item: PriceItem): boolean {
  return item.secondary_price === null && (/AB/i.test(item.spec) || /Đen\s*AB/i.test(item.item_name));
}

/** Which variant the main price is for, '' when the list has a single selling price. */
export function mainPriceLabel(item: PriceItem): string {
  switch (item.category_code) {
    case 'nvl_quai':
      return isOnlyGradeAB(item) ? 'Loại AB' : 'Loại A';
    case 'nvl_vkd_pe':
      return item.secondary_price !== null || /loại\s*(a|ba)\b/i.test(`${item.sub_group} ${item.section}`) ? 'Màu đen' : '';
    case 'nvl_opp':
      return 'Màng 15µm';
    default:
      return '';
  }
}

export interface CopyContext {
  /** Effective date of the price list the row was read from */
  effectiveDate?: string | null;
  /** True when that list is no longer the current one */
  isOld?: boolean;
}

/** Everything that leaves the app says which price list it came from. */
export function stampCopy(text: string, { effectiveDate, isOld }: CopyContext): string {
  return [isOld ? 'GIÁ CŨ, không dùng để báo giá' : '', text, effectiveDate ? `Hiệu lực từ ${formatDateVN(effectiveDate)}` : '']
    .filter(Boolean)
    .join(' | ');
}

function describeItem(item: PriceItem): string {
  const isNvl = item.category_code.startsWith('nvl_');
  const has = (part: string) => item.item_name.toLowerCase().includes(part.toLowerCase());
  const parts: string[] = [];
  if (item.sub_group && !has(item.sub_group)) parts.push(`[${item.sub_group}]`);
  if (item.section && item.section !== item.sub_group && !item.gsm && !isNvl && !has(item.section)) parts.push(`(${item.section})`);
  parts.push(item.item_name);
  // "Cột Giá bán = Loại A" is an instruction for whoever edits the Excel file, not a spec
  const specIsUseful =
    item.spec &&
    !item.gsm &&
    item.category_code !== 'nvl_opp' &&
    !/^cột giá bán/i.test(item.spec) &&
    item.spec !== mainPriceLabel(item) &&
    !has(item.spec);
  if (specIsUseful) parts.push(`— ${item.spec}`);
  return parts.join(' ');
}

/** Selling prices only. The worker price is internal and has its own copy text below. */
export function formatCopyText(item: PriceItem, context: CopyContext): string {
  const money = (n: number) => formatMoney(n, item.currency);
  if (item.sell_price === null) return stampCopy(`${describeItem(item)} | Chưa có giá`, context);

  const variant = mainPriceLabel(item);
  // Parsers fill a missing selling price with the worker price. In the Bao tấn lists the two really are the same.
  const isFilledIn = item.sell_price === item.worker_price && !item.category_code.startsWith('bao_tan_');
  const label = variant || (isFilledIn ? 'Đơn giá (chưa có giá bán riêng)' : 'Bán');
  const prices = [`${label}: ${money(item.sell_price)}`];
  if (variant && item.secondary_price !== null) prices.push(`${secondaryLabel(item)}: ${money(item.secondary_price)}`);
  return stampCopy(`${describeItem(item)} | ${prices.join(' · ')} ${item.unit}`, context);
}

export function formatWorkerCopyText(item: PriceItem, context: CopyContext): string {
  return stampCopy(
    `NỘI BỘ | ${describeItem(item)} | Giá CN: ${formatMoney(item.worker_price, item.currency)} ${item.unit}`,
    context
  );
}
