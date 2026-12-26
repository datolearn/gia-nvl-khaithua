import type { CylinderOrder, CylinderRole, CylinderStatus } from '@/types';
import { formatDateVN, formatMoney } from './text';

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
  role: CylinderRole
): string[] {
  if (role === 'buyer') {
    const waiting = next.filter((o) => o.status === 'new');
    if (!prev) {
      if (waiting.length === 0) return [];
      return [
        waiting.length === 1
          ? `Có đơn đặt trục in chờ nhận: ${waiting[0].name}`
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
      if (!old && o.status === 'new') alerts.push(`Đơn đặt trục in mới: ${o.name}`);
      else if (old && o.revision > old.revision) alerts.push(`Đơn trục in ${o.name} vừa được sửa, hãy xem lại`);
      else if (old && old.status !== 'cancelled' && o.status === 'cancelled') alerts.push(`Đơn trục in ${o.name} đã bị hủy`);
      else if (old?.status === 'cancelled' && o.status === 'new') alerts.push(`Đơn trục in ${o.name} được mở lại`);
    } else if (old && o.revision === old.revision && o.status !== old.status) {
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
