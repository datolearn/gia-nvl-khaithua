import type { CylinderOrder, CylinderRole, CylinderStatus } from '@/types';
import { formatDateVN, formatMoney, removeVietnameseTones, todayIso } from './text';

export const CYLINDER_STATUS: Record<CylinderStatus, { label: string; color: string }> = {
  new: { label: 'Mới gửi', color: 'bg-rose-100 text-rose-800' },
  received: { label: 'Đã nhận', color: 'bg-amber-100 text-amber-900' },
  ordered: { label: 'Đã đặt trục', color: 'bg-blue-100 text-blue-800' },
  arrived: { label: 'Trục đã về', color: 'bg-emerald-100 text-emerald-800' },
  cancelled: { label: 'Đã hủy', color: 'bg-slate-200 text-slate-600' },
};

/** The normal path of an order, in order. */
export const CYLINDER_STEPS: CylinderStatus[] = ['new', 'received', 'ordered', 'arrived'];

export const MAX_CYLINDER_FILE_BYTES = 25 * 1024 * 1024;

/** Must match the types the `cylinder-files` bucket accepts. */
const DESIGN_FILE_TYPES = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png',
} as const;

/** What the file really is, from its first bytes: the name and the type Windows reports can be wrong. */
export async function designFileType(file: Blob): Promise<{ ext: string; mime: string } | null> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const startsWith = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  let ext: keyof typeof DESIGN_FILE_TYPES;
  if (startsWith(0xff, 0xd8, 0xff)) ext = 'jpg';
  else if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) ext = 'png';
  // A PDF may have a few bytes before its header
  else if (new TextDecoder('latin1').decode(head).includes('%PDF-')) ext = 'pdf';
  else return null;
  return { ext, mime: DESIGN_FILE_TYPES[ext] };
}

export const isImageDesign = (o: Pick<CylinderOrder, 'file_path'>) => /\.(jpg|png)$/.test(o.file_path);

/** A length in cm: "44", "44,5" or "44.5". Undefined when it is not a usable number. */
export function parseCm(raw: string): number | undefined {
  const s = raw.trim().replace(/\s*cm$/i, '').replace(',', '.');
  if (!/^\d{1,4}(\.\d+)?$/.test(s)) return undefined;
  const n = Number(s);
  return n > 0 ? n : undefined;
}

/** "K, P534C; P2040C" -> ["K", "P534C", "P2040C"], without blanks or repeats. */
export function parseColors(raw: string): string[] {
  const seen = new Set<string>();
  return raw
    .split(/[,;\n]+/)
    .map((c) => c.trim().replace(/\s+/g, ' '))
    .filter((c) => {
      const key = c.toUpperCase();
      if (!c || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

const cm = (n: number) => formatMoney(n);

export function formatBagSize(o: Pick<CylinderOrder, 'width_cm' | 'height_cm' | 'gusset_cm'>): string {
  return `W${cm(o.width_cm)}xH${cm(o.height_cm)}${o.gusset_cm ? `xG${cm(o.gusset_cm)}` : ''}`;
}

/** "OPP mờ" -> "In màng OPP mờ"; no film -> "Màng: không ghi". */
export function filmText(film: string): string {
  if (!film) return 'Màng: không ghi';
  return /^màng\b/i.test(film) ? `In ${film}` : `In màng ${film}`;
}

/** "Lan (KD)": the department tells apart two people with the same name. */
export function senderLabel(o: Pick<CylinderOrder, 'sender_name' | 'sender_department'>): string {
  const name = o.sender_name || 'Không rõ';
  return o.sender_department ? `${name} (${o.sender_department})` : name;
}

export const isOpenOrder = (o: CylinderOrder) =>
  o.status === 'new' || o.status === 'received' || o.status === 'ordered';

/** Still not here although the day it was needed has passed. */
export const isLateOrder = (o: CylinderOrder, today = todayIso()) =>
  isOpenOrder(o) && o.needed_by !== null && o.needed_by < today;

export type CylinderSort = 'newest' | 'oldest' | 'needed';

export interface CylinderFilters {
  query: string;
  /** Account id, or '' for everyone */
  senderId: string;
  /** Sent within this many days, 0 for any time */
  days: number;
  lateOnly: boolean;
  sort: CylinderSort;
}

export const NO_CYLINDER_FILTERS: CylinderFilters = {
  query: '',
  senderId: '',
  days: 0,
  lateOnly: false,
  sort: 'newest',
};

/** Everything except the status, which the view counts separately. */
export function filterCylinderOrders(
  orders: CylinderOrder[],
  f: CylinderFilters,
  now = Date.now(),
  today = todayIso()
): CylinderOrder[] {
  const tokens = removeVietnameseTones(f.query).split(/\s+/).filter(Boolean);
  const since = f.days > 0 ? now - f.days * 86_400_000 : null;
  const found = orders.filter((o) => {
    if (f.senderId && o.created_by !== f.senderId) return false;
    if (since !== null && new Date(o.created_at).getTime() < since) return false;
    if (f.lateOnly && !isLateOrder(o, today)) return false;
    const hay = removeVietnameseTones(
      [
        o.name, formatBagSize(o), o.structure, o.film, o.colors.join(' '), o.invoice_company, o.note,
        o.sender_name, o.sender_department,
      ].join(' ')
    );
    return tokens.every((t) => hay.includes(t));
  });
  return found.sort((a, b) => {
    if (f.sort === 'oldest') return a.order_no - b.order_no;
    if (f.sort === 'needed' && a.needed_by !== b.needed_by) {
      // Orders without a date go last
      return (a.needed_by ?? '9999') < (b.needed_by ?? '9999') ? -1 : 1;
    }
    return b.order_no - a.order_no;
  });
}

/** The same 8-point message Daniel sends on Zalo and by email. */
export function cylinderMessage(o: CylinderOrder): string {
  const lines = [
    `Tên: ${o.name}`,
    `1, Kích thước túi: ${formatBagSize(o)} (cm)`,
    `2, Cấu trúc: ${o.structure || 'không ghi'}`,
    `3, Gấp miệng: ${o.mouth_fold_cm ? `${cm(o.mouth_fold_cm)} cm` : 'không có'}`,
    `4, Khoảng cách 2 quai: ${o.handle_gap_cm ? `${cm(o.handle_gap_cm)} cm` : 'không có'}`,
    `5, ${filmText(o.film)}`,
    `6, Khách ${o.has_sample ? 'có' : 'không có'} túi mẫu`,
    `7, Căn cứ in ấn: ${o.colors.join(', ')}`,
    `8, Hóa đơn xuất cho cty: ${o.invoice_company || 'không ghi'}`,
  ];
  if (o.needed_by) lines.push(`Ngày cần trục: ${formatDateVN(o.needed_by)}`);
  if (o.note) lines.push(`Ghi chú: ${o.note}`);
  return lines.join('\n');
}

/**
 * What to tell this person about since the last check. `prev` is null on the first check
 * after signing in, when only orders still waiting for the buyer are worth a message.
 */
export function cylinderAlerts(
  prev: CylinderOrder[] | null,
  next: CylinderOrder[],
  role: CylinderRole,
  userId: string
): string[] {
  if (role === 'buyer') {
    const waiting = next.filter((o) => o.status === 'new');
    if (!prev) {
      if (waiting.length === 0) return [];
      return [
        waiting.length === 1
          ? `Có đơn đặt trục in chờ nhận: ${waiting[0].name}, ${senderLabel(waiting[0])} gửi`
          : `Có ${waiting.length} đơn đặt trục in chờ nhận`,
      ];
    }
  }
  if (!prev) return [];

  const before = new Map(prev.map((o) => [o.id, o]));
  const alerts: string[] = [];
  for (const o of next) {
    const old = before.get(o.id);
    if (role === 'buyer') {
      if (!old && o.status === 'new') alerts.push(`Đơn đặt trục in mới: ${o.name}, ${senderLabel(o)} gửi`);
      else if (old && o.revision > old.revision) alerts.push(`Đơn trục in ${o.name} vừa được sửa, hãy xem lại`);
      else if (old && old.status !== 'cancelled' && o.status === 'cancelled') alerts.push(`Đơn trục in ${o.name} đã bị hủy`);
      else if (old?.status === 'cancelled' && o.status === 'new') alerts.push(`Đơn trục in ${o.name} được mở lại`);
    } else if (!old) {
      if (role === 'owner' && o.created_by !== userId) {
        alerts.push(`Đơn đặt trục in mới: ${o.name}, ${senderLabel(o)} gửi`);
      }
    } else if (o.revision === old.revision && o.status !== old.status) {
      alerts.push(`Trục in ${o.name}: ${CYLINDER_STATUS[o.status].label}`);
    }
  }
  return alerts;
}

/** Messages raised by our own database rules are already in Vietnamese; the rest are not for users. */
export function cylinderError(err: unknown, fallback: string): string {
  console.error(fallback, err);
  if (err && typeof err === 'object' && 'code' in err && err.code === 'P0001' && 'message' in err) {
    return String(err.message);
  }
  return `${fallback} Kiểm tra mạng rồi thử lại.`;
}
