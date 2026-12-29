import * as XLSX from 'xlsx';
import type {
  PurchaseCurrency,
  PurchaseOrder,
  PurchaseOrderBundle,
  PurchaseOrderItem,
  PurchaseReceipt,
  PurchaseStatus,
  UserRole,
} from '@/types';
import { formatDateVN, formatMoney, removeVietnameseTones, todayIso } from './text';

export const PURCHASE_ATTACHMENTS_BUCKET = 'purchase-attachments';
export const PURCHASE_QUOTES_BUCKET = 'purchase-quotes';
export const MAX_PURCHASE_FILE_BYTES = 25 * 1024 * 1024;
export const RECEIPT_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export const PURCHASE_CURRENCIES: PurchaseCurrency[] = ['VND', 'USD', 'CNY', 'EUR'];

export const PURCHASE_STATUS: Record<
  PurchaseStatus,
  { label: string; shortLabel: string; badge: string; dot: string }
> = {
  processing: {
    label: 'Đang xử lý',
    shortLabel: 'Đang xử lý',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    dot: 'bg-slate-400',
  },
  ordered: {
    label: 'Đã đặt hàng',
    shortLabel: 'Đã đặt hàng',
    badge: 'bg-blue-50 text-blue-800 border-blue-200',
    dot: 'bg-blue-500',
  },
  partial: {
    label: 'Về một phần',
    shortLabel: 'Về 1 phần',
    badge: 'bg-amber-50 text-amber-900 border-amber-200',
    dot: 'bg-amber-500',
  },
  completed: {
    label: 'Đã nhập đủ',
    shortLabel: 'Nhập đủ',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-500',
  },
  closed_short: {
    label: 'Đã chốt đóng (thiếu)',
    shortLabel: 'Đóng thiếu',
    badge: 'bg-purple-50 text-purple-800 border-purple-200',
    dot: 'bg-purple-500',
  },
  cancelled: {
    label: 'Đã hủy',
    shortLabel: 'Đã hủy',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    dot: 'bg-rose-400',
  },
};

export const PURCHASE_STATUS_ORDER: PurchaseStatus[] = [
  'processing',
  'ordered',
  'partial',
  'completed',
  'closed_short',
  'cancelled',
];

export type DetectedPurchaseFile = {
  ext: string;
  mime: string;
  kind: 'pdf' | 'image' | 'excel';
};

/** Inspect file header bytes (plus extension for xlsx/xls) to match bucket allowlist. */
export async function detectPurchaseFileType(file: Blob & { name?: string }): Promise<DetectedPurchaseFile | null> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const startsWith = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  const lowerName = (file.name ?? '').toLowerCase();

  if (startsWith(0xff, 0xd8, 0xff)) {
    return { ext: 'jpg', mime: 'image/jpeg', kind: 'image' };
  }
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return { ext: 'png', mime: 'image/png', kind: 'image' };
  }
  if (
    startsWith(0x52, 0x49, 0x46, 0x46) &&
    head[8] === 0x57 &&
    head[9] === 0x45 &&
    head[10] === 0x42 &&
    head[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp', kind: 'image' };
  }
  if (new TextDecoder('latin1').decode(head).includes('%PDF-')) {
    return { ext: 'pdf', mime: 'application/pdf', kind: 'pdf' };
  }
  if (startsWith(0x50, 0x4b, 0x03, 0x04) && lowerName.endsWith('.xlsx')) {
    return {
      ext: 'xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      kind: 'excel',
    };
  }
  if (startsWith(0xd0, 0xcf, 0x11, 0xe0) && lowerName.endsWith('.xls')) {
    return {
      ext: 'xls',
      mime: 'application/vnd.ms-excel',
      kind: 'excel',
    };
  }
  return null;
}

export function attachmentKindFromMeta(fileName: string, mimeType = ''): 'pdf' | 'image' | 'excel' | 'other' {
  const mime = mimeType.toLowerCase();
  const name = fileName.toLowerCase();
  if (mime.includes('pdf') || name.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/.test(name)) return 'image';
  if (mime.includes('sheet') || mime.includes('excel') || /\.(xlsx|xls)$/.test(name)) return 'excel';
  return 'other';
}

export function formatPurchaseNo(orderNo: number): string {
  return `TM-${String(orderNo).padStart(3, '0')}`;
}

export function displayOrderTitle(order: Pick<PurchaseOrder, 'title'>, items: Pick<PurchaseOrderItem, 'item_name'>[]): string {
  const clean = order.title.trim();
  if (clean) return clean;
  if (items.length === 0) return 'Chưa có mặt hàng';
  if (items.length === 1) return items[0].item_name;
  return `${items[0].item_name} (+${items.length - 1} món)`;
}

export function formatSaleLabel(order: Pick<PurchaseOrder, 'sale_name' | 'sale_department'>): string {
  const name = order.sale_name.trim();
  if (!name) return 'Chưa gắn Sale';
  return order.sale_department.trim() ? `${name} (${order.sale_department.trim()})` : name;
}

export interface ItemProgress {
  qtyOrdered: number;
  qtyGood: number;
  qtyDefect: number;
  qtyRemaining: number;
  pctGood: number;
  isComplete: boolean;
  batchCount: number;
}

export function computeItemProgress(
  item: Pick<PurchaseOrderItem, 'id' | 'qty_ordered'>,
  receipts: Pick<PurchaseReceipt, 'item_id' | 'qty_good' | 'qty_defect'>[]
): ItemProgress {
  const mine = receipts.filter((r) => r.item_id === item.id);
  const qtyGood = mine.reduce((s, r) => s + Number(r.qty_good || 0), 0);
  const qtyDefect = mine.reduce((s, r) => s + Number(r.qty_defect || 0), 0);
  const qtyOrdered = Number(item.qty_ordered || 0);
  const qtyRemaining = Math.max(0, qtyOrdered - qtyGood);
  const pctGood = qtyOrdered > 0 ? Math.min(100, Math.round((qtyGood / qtyOrdered) * 100)) : 0;
  return {
    qtyOrdered,
    qtyGood,
    qtyDefect,
    qtyRemaining,
    pctGood,
    isComplete: qtyOrdered > 0 && qtyGood >= qtyOrdered,
    batchCount: mine.length,
  };
}

export interface OrderProgress {
  totalItems: number;
  completedItems: number;
  totalGood: number;
  totalDefect: number;
  totalRemaining: number;
  batchCount: number;
  allComplete: boolean;
}

export function computeOrderProgress(
  items: Pick<PurchaseOrderItem, 'id' | 'qty_ordered'>[],
  receipts: Pick<PurchaseReceipt, 'item_id' | 'qty_good' | 'qty_defect'>[]
): OrderProgress {
  let completedItems = 0;
  let totalGood = 0;
  let totalDefect = 0;
  let totalRemaining = 0;

  for (const item of items) {
    const p = computeItemProgress(item, receipts);
    if (p.isComplete) completedItems += 1;
    totalGood += p.qtyGood;
    totalDefect += p.qtyDefect;
    totalRemaining += p.qtyRemaining;
  }

  return {
    totalItems: items.length,
    completedItems,
    totalGood,
    totalDefect,
    totalRemaining,
    batchCount: receipts.length,
    allComplete: items.length > 0 && completedItems === items.length,
  };
}

export function isOpenPurchaseOrder(order: Pick<PurchaseOrder, 'status'>): boolean {
  return order.status === 'processing' || order.status === 'ordered' || order.status === 'partial';
}

/** Orders currently waiting for goods at the warehouse. */
export function isWaitingDeliveryOrder(order: Pick<PurchaseOrder, 'status'>): boolean {
  return order.status === 'ordered' || order.status === 'partial';
}

/** Matches the database trigger: receipts are allowed once ordered and until closed/cancelled. */
export function canRecordReceiptForOrder(order: Pick<PurchaseOrder, 'status'>): boolean {
  return order.status === 'ordered' || order.status === 'partial' || order.status === 'completed';
}

/** Matches RLS on purchase_receipts: Admin any time, or the recording Warehouse user within 24h. */
export function canDeleteReceipt(
  receipt: Pick<PurchaseReceipt, 'received_by' | 'created_at'>,
  userId: string,
  role: UserRole | string,
  nowMs = Date.now()
): boolean {
  if (role === 'admin') return true;
  if (role !== 'warehouse' || receipt.received_by !== userId) return false;
  const createdMs = new Date(receipt.created_at).getTime();
  return Number.isFinite(createdMs) && nowMs - createdMs < RECEIPT_EDIT_WINDOW_MS;
}

/** Past expected delivery date (or needed_by if expected date is empty) while still open. */
export function isLatePurchaseOrder(order: Pick<PurchaseOrder, 'status' | 'expected_delivery_date' | 'needed_by'>, today = todayIso()): boolean {
  if (!isOpenPurchaseOrder(order)) return false;
  const target = order.expected_delivery_date || order.needed_by;
  return Boolean(target && target < today);
}

export function computeLineTotal(qtyOrdered: number, unitPrice: number | null | undefined): number | null {
  if (unitPrice === null || unitPrice === undefined || !Number.isFinite(unitPrice)) return null;
  if (!Number.isFinite(qtyOrdered)) return null;
  return Math.round(qtyOrdered * unitPrice * 100) / 100;
}

/** Sum line totals grouped by currency so VND and USD are never added together blindly. */
export function computeOrderCostTotals(bundle: PurchaseOrderBundle): Array<{ currency: PurchaseCurrency; amount: number }> {
  const sums = new Map<PurchaseCurrency, number>();
  const defaultCurrency = bundle.orderCost?.currency ?? 'VND';

  for (const item of bundle.items) {
    const cost = bundle.itemCostsByItemId[item.id];
    const lineTotal = computeLineTotal(item.qty_ordered, cost?.unit_price);
    if (lineTotal === null) continue;
    const cur = cost?.currency ?? defaultCurrency;
    sums.set(cur, (sums.get(cur) ?? 0) + lineTotal);
  }

  return Array.from(sums.entries()).map(([currency, amount]) => ({
    currency,
    amount: Math.round(amount * 100) / 100,
  }));
}

export function formatTotalsSummary(totals: Array<{ currency: PurchaseCurrency; amount: number }>): string {
  if (totals.length === 0) return 'Chưa nhập giá';
  return totals
    .map((t) => `${formatMoney(t.amount, t.currency)} ${t.currency}`)
    .join(' · ');
}

export type PurchaseSort = 'newest' | 'oldest' | 'delivery' | 'updated';

export interface PurchaseFilters {
  query: string;
  status: PurchaseStatus | 'all' | 'open' | 'waiting';
  saleUserId: string;
  lateOnly: boolean;
  sort: PurchaseSort;
}

export const DEFAULT_PURCHASE_FILTERS: PurchaseFilters = {
  query: '',
  status: 'all',
  saleUserId: '',
  lateOnly: false,
  sort: 'newest',
};

export const DEFAULT_WAREHOUSE_FILTERS: PurchaseFilters = {
  query: '',
  status: 'waiting',
  saleUserId: '',
  lateOnly: false,
  sort: 'delivery',
};

export function filterPurchaseBundles(
  bundles: PurchaseOrderBundle[],
  f: PurchaseFilters,
  today = todayIso()
): PurchaseOrderBundle[] {
  const rawQ = f.query.trim();
  const q = removeVietnameseTones(rawQ);
  const noMatch = rawQ.match(/^#?(?:tm-?)?(\d+)$/i);
  const targetNo = noMatch ? Number(noMatch[1]) : null;

  const filtered = bundles.filter((b) => {
    const o = b.order;
    if (f.status === 'open' && !isOpenPurchaseOrder(o)) return false;
    if (f.status === 'waiting' && !isWaitingDeliveryOrder(o)) return false;
    if (f.status !== 'all' && f.status !== 'open' && f.status !== 'waiting' && o.status !== f.status) return false;
    if (f.saleUserId && o.sale_user_id !== f.saleUserId) return false;
    if (f.lateOnly && !isLatePurchaseOrder(o, today)) return false;

    if (q) {
      if (targetNo !== null && o.order_no === targetNo) return true;
      const supplierParts = [
        b.orderCost?.supplier_name ?? '',
        b.orderCost?.supplier_po ?? '',
        ...b.items.map((it) => b.itemCostsByItemId[it.id]?.supplier_name ?? ''),
      ];
      const itemParts = b.items.flatMap((it) => [it.item_name, it.spec, it.note]);
      const haystack = removeVietnameseTones(
        [
          formatPurchaseNo(o.order_no),
          String(o.order_no),
          o.title,
          o.customer_name,
          o.po_number,
          o.sale_name,
          o.sale_department,
          o.note,
          ...itemParts,
          ...supplierParts,
        ].join(' ')
      );
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (f.sort === 'oldest') return a.order.order_no - b.order.order_no;
    if (f.sort === 'updated') return b.order.updated_at.localeCompare(a.order.updated_at);
    if (f.sort === 'delivery') {
      const da = a.order.expected_delivery_date || a.order.needed_by || '9999-12-31';
      const db = b.order.expected_delivery_date || b.order.needed_by || '9999-12-31';
      return da.localeCompare(db) || b.order.order_no - a.order.order_no;
    }
    return b.order.order_no - a.order.order_no;
  });
}

export function buildPurchaseExportRows(bundles: PurchaseOrderBundle[], includeCosts: boolean) {
  const rows: Record<string, string | number>[] = [];

  for (const b of bundles) {
    const o = b.order;
    const statusLabel = PURCHASE_STATUS[o.status].label;
    const items = b.items.length > 0 ? b.items : [null];

    for (const item of items) {
      const p = item ? computeItemProgress(item, b.receipts) : null;
      const itemCost = item ? b.itemCostsByItemId[item.id] : undefined;
      const unitPrice = itemCost?.unit_price ?? null;
      const currency = itemCost?.currency ?? b.orderCost?.currency ?? 'VND';
      const lineTotal = item && unitPrice !== null ? computeLineTotal(item.qty_ordered, unitPrice) : null;

      const row: Record<string, string | number> = {
        'Mã đơn': formatPurchaseNo(o.order_no),
        'Tiêu đề đơn': displayOrderTitle(o, b.items),
        'Trạng thái': statusLabel,
        'Sale phụ trách': formatSaleLabel(o),
        'Khách hàng': o.customer_name,
        'Mã PO': o.po_number,
        'Ngày cần hàng': o.needed_by ? formatDateVN(o.needed_by) : '',
        'Giao dự kiến': o.expected_delivery_date ? formatDateVN(o.expected_delivery_date) : '',
        'Mặt hàng': item?.item_name ?? '',
        'Quy cách': item?.spec ?? '',
        'ĐVT': item?.unit ?? '',
        'SL đặt': item?.qty_ordered ?? 0,
        'Đã về đạt': p?.qtyGood ?? 0,
        'SL lỗi': p?.qtyDefect ?? 0,
        'Còn thiếu': p?.qtyRemaining ?? 0,
      };

      if (includeCosts) {
        row['NCC'] = itemCost?.supplier_name || b.orderCost?.supplier_name || '';
        row['Số PO mua NCC'] = b.orderCost?.supplier_po ?? '';
        row['Đơn giá mua'] = unitPrice ?? '';
        row['Tiền tệ'] = currency;
        row['Thành tiền'] = lineTotal ?? '';
        row['Ghi chú nội bộ'] = b.orderCost?.internal_note ?? '';
      }

      row['Ghi chú chung'] = o.note;
      rows.push(row);
    }
  }

  return rows;
}

export function exportPurchaseOrdersExcel(bundles: PurchaseOrderBundle[], includeCosts: boolean): void {
  const rows = buildPurchaseExportRows(bundles, includeCosts);
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Thu mua');
  XLSX.writeFile(wb, `Thu_mua_${todayIso()}.xlsx`);
}
