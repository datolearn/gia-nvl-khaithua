import * as XLSX from 'xlsx';
import type {
  SaleCurrency,
  SaleOrder,
  SaleOrderInput,
  SalePayment,
  SalePaymentInput,
  SalePaymentStatus,
  SaleShipment,
  SaleShipmentInput,
} from '@/types';
import { removeVietnameseTones } from './text';

export const PRODUCTION_STATUS_OPTIONS = [
  'Pending',
  'Extruding',
  'Weaving',
  'Printing',
  'Heat sealing',
  'Sewing',
  'Packing',
  'Finished',
  'Shipped',
] as const;

export const SHIPMENT_STATUS_OPTIONS = [
  'Đợi booking',
  'Đã book',
  'Gọi xe',
  'Packing',
  'Đang đóng',
  'Packed',
  'Loaded',
  'Đã xuất',
] as const;

export const CTN_TYPE_OPTIONS = ['FCL', 'LCL', 'AIR'] as const;

export const PAYMENT_STATUS_META: Record<
  SalePaymentStatus,
  { label: string; badgeCls: string }
> = {
  unpaid: {
    label: 'Chưa thanh toán',
    badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  deposit_paid: {
    label: 'Đã đặt cọc',
    badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  paid: {
    label: 'Đã thanh toán đủ',
    badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
};

export type OrderScheduleState = 'shipped' | 'delay' | 'due_soon' | 'on_time' | 'unscheduled';

export interface OrderScheduleInfo {
  state: OrderScheduleState;
  label: string;
  /** Positive = days remaining, negative = days overdue */
  daysDelta: number | null;
  referenceDate: string | null;
  referenceKind: 'ETD' | 'CRD' | null;
}

export function todayIsoLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

export function isShippedStatus(status: string): boolean {
  const s = removeVietnameseTones(status).toLowerCase();
  return s === 'shipped' || s.includes('da xuat') || s.includes('hoan thanh') || s === 'loaded';
}

/**
 * Computes live schedule/delay status for a Sale production order.
 * Unlike the Excel formula `=IF(AND(Q2<>"",TODAY()>Q2),"DELAY","ON TIME")`,
 * shipped orders are cleanly marked `shipped` instead of false-positive DELAY!
 */
export function computeOrderSchedule(
  order: Pick<SaleOrderInput, 'production_status' | 'factory_etd' | 'crd_date'>,
  todayIso: string = todayIsoLocal()
): OrderScheduleInfo {
  if (isShippedStatus(order.production_status)) {
    return {
      state: 'shipped',
      label: 'Đã xuất',
      daysDelta: null,
      referenceDate: order.factory_etd || order.crd_date,
      referenceKind: order.factory_etd ? 'ETD' : order.crd_date ? 'CRD' : null,
    };
  }

  const refDate = order.factory_etd || order.crd_date;
  const refKind: 'ETD' | 'CRD' | null = order.factory_etd ? 'ETD' : order.crd_date ? 'CRD' : null;

  if (!refDate) {
    return {
      state: 'unscheduled',
      label: 'Chưa lịch',
      daysDelta: null,
      referenceDate: null,
      referenceKind: null,
    };
  }

  const delta = diffDaysIso(todayIso, refDate);
  if (delta < 0) {
    return {
      state: 'delay',
      label: `Trễ ${Math.abs(delta)} ngày`,
      daysDelta: delta,
      referenceDate: refDate,
      referenceKind: refKind,
    };
  }
  if (delta === 0) {
    return {
      state: 'due_soon',
      label: 'Hạn hôm nay',
      daysDelta: 0,
      referenceDate: refDate,
      referenceKind: refKind,
    };
  }
  if (delta <= 5) {
    return {
      state: 'due_soon',
      label: `Còn ${delta} ngày`,
      daysDelta: delta,
      referenceDate: refDate,
      referenceKind: refKind,
    };
  }
  return {
    state: 'on_time',
    label: 'Đúng tiến độ',
    daysDelta: delta,
    referenceDate: refDate,
    referenceKind: refKind,
  };
}

export function computePaymentSummary(
  p: Pick<SalePaymentInput, 'total_amount' | 'deposit_amount' | 'status' | 'due_date'>,
  todayIso: string = todayIsoLocal()
): { balance: number; isOverdue: boolean; daysOverdue: number } {
  const total = Number(p.total_amount) || 0;
  const deposit = Number(p.deposit_amount) || 0;
  const balance = p.status === 'paid' ? 0 : Math.max(0, total - deposit);
  const isOverdue = p.status !== 'paid' && Boolean(p.due_date) && todayIso > (p.due_date as string);
  const daysOverdue = isOverdue && p.due_date ? Math.abs(diffDaysIso(todayIso, p.due_date)) : 0;
  return { balance, isOverdue, daysOverdue };
}

export function formatShortDateVN(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}

export function formatSaleMoney(amount: number, currency: SaleCurrency): string {
  const n = Number(amount) || 0;
  if (currency === 'VND') {
    return `${Math.round(n).toLocaleString('vi-VN')} đ`;
  }
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '¥';
  return `${symbol}${n.toLocaleString('en-US', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function productionStatusBadgeClass(status: string): string {
  const s = removeVietnameseTones(status).toLowerCase();
  if (!s || s === 'pending') return 'bg-slate-100 text-slate-600 border-slate-200';
  if (s === 'shipped' || s.includes('da xuat')) return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (s === 'finished' || s.includes('xong')) return 'bg-teal-100 text-teal-800 border-teal-200';
  if (s.includes('pack') || s.includes('dong')) return 'bg-sky-100 text-sky-800 border-sky-200';
  if (s.includes('sew') || s.includes('may')) return 'bg-indigo-100 text-indigo-800 border-indigo-200';
  if (s.includes('heat') || s.includes('ep')) return 'bg-amber-100 text-amber-800 border-amber-200';
  if (s.includes('print') || s.includes('in')) return 'bg-violet-100 text-violet-800 border-violet-200';
  if (s.includes('weav') || s.includes('extrud') || s.includes('det')) return 'bg-blue-100 text-blue-800 border-blue-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

// ============================================================================
// Excel Date & Value Normalization
// ============================================================================

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Converts Excel serial numbers or date strings (DD/MM/YYYY, D/M/YY, M/D/YYYY, YYYY-MM-DD)
 * into ISO `YYYY-MM-DD`. Returns null for non-date notes like `-`, `N/A`, `Đã mua`.
 */
export function parseFlexibleDateToIso(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && isValidYmd(parsed.y, parsed.m, parsed.d)) {
      return `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`;
    }
    return null;
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getFullYear()}-${pad2(raw.getMonth() + 1)}-${pad2(raw.getDate())}`;
  }

  const s = String(raw).trim();
  if (!s || s === '-' || /^n\/?a$/i.test(s)) return null;

  // ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    return isValidYmd(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  // Slash or dash date: D/M/YY, DD/MM/YYYY, or M/D/YYYY
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    const rawYear = Number(dmy[3]);
    const y = rawYear < 100 ? 2000 + rawYear : rawYear;

    // Prefer Vietnam DD/MM unless second number > 12 (unambiguous US M/D/YYYY like 3/26/2026)
    if (b > 12 && a <= 12 && isValidYmd(y, a, b)) {
      return `${y}-${pad2(a)}-${pad2(b)}`;
    }
    if (isValidYmd(y, b, a)) {
      return `${y}-${pad2(b)}-${pad2(a)}`;
    }
    if (isValidYmd(y, a, b)) {
      return `${y}-${pad2(a)}-${pad2(b)}`;
    }
  }

  return null;
}

/**
 * Formats an Excel cell cleanly as display text (converts Excel date serials into `D/M/YY`).
 */
export function formatExcelCellText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Likely an Excel date serial (years 2020..2040 -> ~43831..51135)
    if (raw >= 40000 && raw <= 60000) {
      const parsed = XLSX.SSF.parse_date_code(raw);
      if (parsed && isValidYmd(parsed.y, parsed.m, parsed.d)) {
        return `${parsed.d}/${parsed.m}/${String(parsed.y).slice(-2)}`;
      }
    }
    return String(raw);
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getDate()}/${raw.getMonth() + 1}/${String(raw.getFullYear()).slice(-2)}`;
  }
  return String(raw).replace(/\s+/g, ' ').trim();
}

function parseQtyCell(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  const cleaned = String(raw).replace(/[,\s.]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function parseAmountCell(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
  const cleaned = String(raw).replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function readSheetMatrixWithMerges(ws: XLSX.WorkSheet): unknown[][] {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: true,
    defval: '',
  });

  // Propagate top-left value across merged ranges (e.g., I6:I9 "20/4 về", K6:K7 "20/4 về")
  const merges = ws['!merges'] ?? [];
  for (const m of merges) {
    const topVal = rows[m.s.r]?.[m.s.c];
    if (topVal === undefined || topVal === '') continue;
    for (let r = m.s.r; r <= m.e.r; r++) {
      if (!rows[r]) rows[r] = [];
      for (let c = m.s.c; c <= m.e.c; c++) {
        if (rows[r][c] === undefined || rows[r][c] === '') {
          rows[r][c] = topVal;
        }
      }
    }
  }
  return rows;
}

function normHeader(v: unknown): string {
  return removeVietnameseTones(String(v ?? '')).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function findCol(headers: string[], patterns: string[]): number {
  for (const pat of patterns) {
    const idx = headers.findIndex((h) => h.includes(pat));
    if (idx !== -1) return idx;
  }
  return -1;
}

export interface ParsedSaleWorkbook {
  orders: SaleOrderInput[];
  shipments: SaleShipmentInput[];
  payments: SalePaymentInput[];
  customers: string[];
  skippedSheets: string[];
}

/**
 * Parses a Sale Order Tracking Excel workbook (multi-sheet Customer tabs + Shipping Status + Payment Status).
 */
export function parseSaleOrdersWorkbook(buffer: ArrayBuffer): ParsedSaleWorkbook {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const hiddenSheets = new Set<string>();
  const sheetMeta = wb.Workbook?.Sheets ?? [];
  sheetMeta.forEach((s, i) => {
    if (s && s.Hidden && wb.SheetNames[i]) {
      hiddenSheets.add(wb.SheetNames[i]);
    }
  });

  const orders: SaleOrderInput[] = [];
  const shipments: SaleShipmentInput[] = [];
  const payments: SalePaymentInput[] = [];
  const customersSet = new Set<string>();
  const skippedSheets: string[] = [];

  for (const sheetName of wb.SheetNames) {
    if (hiddenSheets.has(sheetName)) {
      skippedSheets.push(`${sheetName} (ẩn)`);
      continue;
    }

    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const rows = readSheetMatrixWithMerges(ws);
    if (rows.length < 2) continue;

    // Locate header row within first 5 rows
    let headerIdx = -1;
    let headers: string[] = [];
    for (let r = 0; r < Math.min(5, rows.length); r++) {
      const h = (rows[r] ?? []).map(normHeader);
      const nonEmpty = h.filter(Boolean).length;
      if (nonEmpty >= 3) {
        headerIdx = r;
        headers = h;
        break;
      }
    }
    if (headerIdx === -1) continue;

    const sheetNorm = normHeader(sheetName);
    const isShipping =
      sheetNorm.includes('shipping') ||
      sheetNorm.includes('lich tau') ||
      (findCol(headers, ['booking no', 'forwarder', 'cy cutoff']) !== -1 &&
        findCol(headers, ['pod', 'ctn type', 'si cutoff']) !== -1);
    const isPayment =
      sheetNorm.includes('payment') ||
      sheetNorm.includes('thanh toan') ||
      findCol(headers, ['total amount', 'deposit', 'payment term']) !== -1;

    if (isShipping) {
      const cCust = findCol(headers, ['customer', 'khach']);
      const cPo = findCol(headers, ['po / so', 'po so', 'po', 'order']);
      const cBkg = findCol(headers, ['booking']);
      const cFwd = findCol(headers, ['forwarder', 'fwd']);
      const cPod = findCol(headers, ['pod', 'cang']);
      const cCtn = findCol(headers, ['ctn type', 'container', 'loai cont', 'ctn']);
      const cEtd = findCol(headers, ['etd']);
      const cEta = findCol(headers, ['eta']);
      const cCy = findCol(headers, ['cy cutoff', 'cy']);
      const cSi = findCol(headers, ['si cutoff', 'si']);
      const cVgm = findCol(headers, ['vgm cutoff', 'vgm']);
      const cCrd = findCol(headers, ['crd']);
      const cLoad = findCol(headers, ['loading']);
      const cStatus = findCol(headers, ['status', 'trang thai']);
      const cNote = findCol(headers, ['note', 'ghi chu']);

      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r] ?? [];
        const customer = cCust >= 0 ? formatExcelCellText(row[cCust]) : '';
        const poSo = cPo >= 0 ? formatExcelCellText(row[cPo]) : '';
        const booking = cBkg >= 0 ? formatExcelCellText(row[cBkg]) : '';
        if (!customer && !poSo && !booking) continue;

        shipments.push({
          customer_name: customer || 'CHƯA RÕ KHÁCH',
          po_so: poSo,
          booking_no: booking,
          forwarder: cFwd >= 0 ? formatExcelCellText(row[cFwd]) : '',
          pod: cPod >= 0 ? formatExcelCellText(row[cPod]) : '',
          ctn_type: (cCtn >= 0 ? formatExcelCellText(row[cCtn]) : '') || 'FCL',
          etd: cEtd >= 0 ? parseFlexibleDateToIso(row[cEtd]) : null,
          eta: cEta >= 0 ? parseFlexibleDateToIso(row[cEta]) : null,
          cy_cutoff: cCy >= 0 ? formatExcelCellText(row[cCy]) : '',
          si_cutoff: cSi >= 0 ? formatExcelCellText(row[cSi]) : '',
          vgm_cutoff: cVgm >= 0 ? formatExcelCellText(row[cVgm]) : '',
          crd_date: cCrd >= 0 ? formatExcelCellText(row[cCrd]) : '',
          loading_date: cLoad >= 0 ? formatExcelCellText(row[cLoad]) : '',
          status: cStatus >= 0 ? formatExcelCellText(row[cStatus]) : '',
          note: cNote >= 0 ? formatExcelCellText(row[cNote]) : '',
          sort_order: shipments.length + 1,
        });
      }
      continue;
    }

    if (isPayment) {
      const cCust = findCol(headers, ['customer', 'khach']);
      const cPo = findCol(headers, ['po', 'invoice', 'so hd']);
      const cCur = findCol(headers, ['currency', 'tien te']);
      const cTotal = findCol(headers, ['total', 'tong tien', 'amount']);
      const cDep = findCol(headers, ['deposit amount', 'deposit', 'dat coc']);
      const cDepDate = findCol(headers, ['deposit date', 'ngay coc']);
      const cTerm = findCol(headers, ['term', 'dieu khoan']);
      const cDue = findCol(headers, ['due', 'han thanh toan']);
      const cPaid = findCol(headers, ['paid date', 'ngay tt']);
      const cStatus = findCol(headers, ['status', 'trang thai']);
      const cNote = findCol(headers, ['note', 'ghi chu']);

      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r] ?? [];
        const customer = cCust >= 0 ? formatExcelCellText(row[cCust]) : '';
        const poInv = cPo >= 0 ? formatExcelCellText(row[cPo]) : '';
        if (!customer && !poInv) continue;

        const rawCur = (cCur >= 0 ? formatExcelCellText(row[cCur]) : 'USD').toUpperCase();
        const currency: SaleCurrency =
          rawCur === 'VND' || rawCur === 'EUR' || rawCur === 'CNY' ? rawCur : 'USD';
        const rawStatus = normHeader(cStatus >= 0 ? row[cStatus] : '');
        const totalAmount = cTotal >= 0 ? parseAmountCell(row[cTotal]) : 0;
        const depositAmount = cDep >= 0 ? parseAmountCell(row[cDep]) : 0;
        let status: SalePaymentStatus = 'unpaid';
        if (rawStatus.includes('paid') && !rawStatus.includes('unpaid') && !rawStatus.includes('deposit')) {
          status = 'paid';
        } else if (rawStatus.includes('du') || rawStatus.includes('hoan tat')) {
          status = 'paid';
        } else if (rawStatus.includes('deposit') || rawStatus.includes('coc') || depositAmount > 0) {
          status = 'deposit_paid';
        }

        payments.push({
          customer_name: customer || 'CHƯA RÕ KHÁCH',
          po_invoice: poInv,
          currency,
          total_amount: totalAmount,
          deposit_amount: depositAmount,
          deposit_date: cDepDate >= 0 ? parseFlexibleDateToIso(row[cDepDate]) : null,
          payment_term: cTerm >= 0 ? formatExcelCellText(row[cTerm]) : '',
          due_date: cDue >= 0 ? parseFlexibleDateToIso(row[cDue]) : null,
          paid_date: cPaid >= 0 ? parseFlexibleDateToIso(row[cPaid]) : null,
          status,
          note: cNote >= 0 ? formatExcelCellText(row[cNote]) : '',
          sort_order: payments.length + 1,
        });
      }
      continue;
    }

    // Customer Production Sheet (PO / Order No | Product | Qty | ...)
    const cPo = findCol(headers, ['po / order', 'po order', 'order no', 'po']);
    const cProd = findCol(headers, ['product', 'san pham', 'item']);
    const cQty = findCol(headers, ['qty', 'so luong', 'quantity']);
    if (cPo === -1 && cProd === -1) {
      skippedSheets.push(sheetName);
      continue;
    }

    const cWeav = findCol(headers, ['weaving', 'det']);
    const cPrint = findCol(headers, ['printing', 'in']);
    const cHeat = findCol(headers, ['heat seal', 'ep nhiet']);
    const cSew = findCol(headers, ['sewing', 'may']);
    const cSub = findCol(headers, ['subcontract', 'gia cong']);
    const cLabel = findCol(headers, ['label', 'tem']);
    const cOther = findCol(headers, ['other item', 'phu lieu']);
    const cCarton = findCol(headers, ['carton', 'thung']);
    const cPack = findCol(headers, ['packing', 'dong goi']);
    const cBook = findCol(headers, ['ship booking', 'booking']);
    const cCrd = findCol(headers, ['crd']);
    const cReqEtd = findCol(headers, ['request fty etd', 'request']);
    const cInsp = findCol(headers, ['inspection', 'kiem hang']);
    const cFtyEtd = findCol(headers, ['factory etd', 'fty etd']);
    const cProdStatus = findCol(headers, ['production status', 'trang thai sx']);
    const cNote = findCol(headers, ['note', 'ghi chu']);

    const customerName = sheetName.trim();
    let lastPo = '';

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const rawPo = cPo >= 0 ? formatExcelCellText(row[cPo]) : '';
      const product = cProd >= 0 ? formatExcelCellText(row[cProd]) : '';
      const qty = cQty >= 0 ? parseQtyCell(row[cQty]) : null;

      // Skip blank template rows that only contain Delay Check formulas ("ON TIME")
      if (!rawPo && !product && qty === null) continue;

      const poNumber = rawPo || lastPo || 'N/A';
      if (rawPo) lastPo = rawPo;

      customersSet.add(customerName);
      orders.push({
        customer_name: customerName,
        po_number: poNumber,
        product,
        qty,
        weaving_start: cWeav >= 0 ? formatExcelCellText(row[cWeav]) : '',
        printing_start: cPrint >= 0 ? formatExcelCellText(row[cPrint]) : '',
        heat_seal_start: cHeat >= 0 ? formatExcelCellText(row[cHeat]) : '',
        sewing_start: cSew >= 0 ? formatExcelCellText(row[cSew]) : '',
        subcontract_return: cSub >= 0 ? formatExcelCellText(row[cSub]) : '',
        label_order: cLabel >= 0 ? formatExcelCellText(row[cLabel]) : '',
        other_item_order: cOther >= 0 ? formatExcelCellText(row[cOther]) : '',
        carton_order: cCarton >= 0 ? formatExcelCellText(row[cCarton]) : '',
        packing_status: cPack >= 0 ? formatExcelCellText(row[cPack]) : '',
        ship_booking: cBook >= 0 ? formatExcelCellText(row[cBook]) : '',
        crd_date: cCrd >= 0 ? parseFlexibleDateToIso(row[cCrd]) : null,
        request_fty_etd: cReqEtd >= 0 ? parseFlexibleDateToIso(row[cReqEtd]) : null,
        inspection_date: cInsp >= 0 ? formatExcelCellText(row[cInsp]) : '',
        factory_etd: cFtyEtd >= 0 ? parseFlexibleDateToIso(row[cFtyEtd]) : null,
        production_status: cProdStatus >= 0 ? formatExcelCellText(row[cProdStatus]) : '',
        note: cNote >= 0 ? formatExcelCellText(row[cNote]) : '',
        sort_order: orders.length + 1,
      });
    }
  }

  return {
    orders,
    shipments,
    payments,
    customers: Array.from(customersSet),
    skippedSheets,
  };
}

// ============================================================================
// Multi-Sheet Excel Export (Customer tabs + Shipping Status + Payment Status)
// ============================================================================

const ORDER_EXPORT_HEADERS = [
  'PO / Order No',
  'Product',
  'Qty',
  'Weaving Start',
  'Printing Start',
  'Heat Seal Start',
  'Sewing Start',
  'Subcontract Return',
  'Label Order Date',
  'Other Item Order Date',
  'Carton Order',
  'Packing Status',
  'Ship Booking',
  'CRD',
  'Request Fty ETD',
  'Inspection Date',
  'Factory ETD',
  'Production Status',
  'Delay Check',
  'Note',
];

const SHIPMENT_EXPORT_HEADERS = [
  'No',
  'Customer',
  'PO / SO',
  'Booking No',
  'Forwarder',
  'POD',
  'Ctn Type',
  'ETD',
  'ETA Đích',
  'CY Cutoff',
  'SI Cutoff',
  'VGM Cutoff',
  'CRD Date',
  'Loading Date',
  'Status',
  'Note',
];

const PAYMENT_EXPORT_HEADERS = [
  'No',
  'Customer',
  'PO / Invoice',
  'Currency',
  'Total Amount',
  'Deposit Amount',
  'Balance',
  'Deposit Date',
  'Payment Term',
  'Due Date',
  'Paid Date',
  'Status',
  'Note',
];

function safeSheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Customer';
  let name = base;
  let n = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = `_${n++}`;
    name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(name.toLowerCase());
  return name;
}

export function exportSaleOrdersWorkbook(
  orders: SaleOrder[],
  shipments: SaleShipment[],
  payments: SalePayment[],
  ownerLabel = 'Sale'
): void {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const today = todayIsoLocal();

  // Group production orders by customer sheet
  const byCustomer = new Map<string, SaleOrder[]>();
  for (const o of orders) {
    const key = o.customer_name.trim() || 'KHÁC';
    const arr = byCustomer.get(key) ?? [];
    arr.push(o);
    byCustomer.set(key, arr);
  }

  if (byCustomer.size === 0) {
    byCustomer.set('KHACH_MAU', []);
  }

  for (const [customer, list] of byCustomer.entries()) {
    const rows: unknown[][] = [ORDER_EXPORT_HEADERS];
    for (const o of list) {
      const sched = computeOrderSchedule(o, today);
      rows.push([
        o.po_number,
        o.product,
        o.qty ?? '',
        o.weaving_start,
        o.printing_start,
        o.heat_seal_start,
        o.sewing_start,
        o.subcontract_return,
        o.label_order,
        o.other_item_order,
        o.carton_order,
        o.packing_status,
        o.ship_booking,
        o.crd_date ? formatShortDateVN(o.crd_date) : '',
        o.request_fty_etd ? formatShortDateVN(o.request_fty_etd) : '',
        o.inspection_date,
        o.factory_etd ? formatShortDateVN(o.factory_etd) : '',
        o.production_status,
        sched.state === 'delay' ? 'DELAY' : sched.state === 'shipped' ? 'SHIPPED' : 'ON TIME',
        o.note,
      ]);
    }
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 16 }, { wch: 18 }, { wch: 11 }, { wch: 12 }, { wch: 12 },
      { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 13 }, { wch: 13 },
      { wch: 14 }, { wch: 13 }, { wch: 13 }, { wch: 11 }, { wch: 13 },
      { wch: 13 }, { wch: 11 }, { wch: 15 }, { wch: 11 }, { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName(customer, usedNames));
  }

  // Shipping Status sheet
  const shipRows: unknown[][] = [SHIPMENT_EXPORT_HEADERS];
  shipments.forEach((s, idx) => {
    shipRows.push([
      idx + 1,
      s.customer_name,
      s.po_so,
      s.booking_no,
      s.forwarder,
      s.pod,
      s.ctn_type,
      s.etd ? formatShortDateVN(s.etd) : '',
      s.eta ? formatShortDateVN(s.eta) : '',
      s.cy_cutoff,
      s.si_cutoff,
      s.vgm_cutoff,
      s.crd_date,
      s.loading_date,
      s.status,
      s.note,
    ]);
  });
  const wsShip = XLSX.utils.aoa_to_sheet(shipRows);
  wsShip['!cols'] = [
    { wch: 5 }, { wch: 15 }, { wch: 16 }, { wch: 18 }, { wch: 14 }, { wch: 14 },
    { wch: 9 }, { wch: 11 }, { wch: 11 }, { wch: 15 }, { wch: 14 }, { wch: 14 },
    { wch: 12 }, { wch: 12 }, { wch: 13 }, { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsShip, safeSheetName('Shipping Status', usedNames));

  // Payment Status sheet
  const payRows: unknown[][] = [PAYMENT_EXPORT_HEADERS];
  payments.forEach((p, idx) => {
    const { balance } = computePaymentSummary(p, today);
    payRows.push([
      idx + 1,
      p.customer_name,
      p.po_invoice,
      p.currency,
      p.total_amount,
      p.deposit_amount,
      balance,
      p.deposit_date ? formatShortDateVN(p.deposit_date) : '',
      p.payment_term,
      p.due_date ? formatShortDateVN(p.due_date) : '',
      p.paid_date ? formatShortDateVN(p.paid_date) : '',
      PAYMENT_STATUS_META[p.status]?.label ?? p.status,
      p.note,
    ]);
  });
  const wsPay = XLSX.utils.aoa_to_sheet(payRows);
  wsPay['!cols'] = [
    { wch: 5 }, { wch: 16 }, { wch: 18 }, { wch: 9 }, { wch: 14 }, { wch: 14 },
    { wch: 14 }, { wch: 12 }, { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPay, safeSheetName('Payment Status', usedNames));

  const safeOwner = removeVietnameseTones(ownerLabel).replace(/[^a-zA-Z0-9_-]/g, '_') || 'Sale';
  XLSX.writeFile(wb, `Theo_Doi_Don_Hang_${safeOwner}_${today}.xlsx`);
}
