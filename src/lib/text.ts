import type { CategoryGroupType, DocGroup } from '@/types';

export const INTERNAL_LOGIN_DOMAIN = 'khaithua.vn';

/**
 * Allow users to log in with a simple company ID (e.g. "DAN_XNK") or a full email.
 */
export function loginIdToEmail(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (trimmed.includes('@')) return trimmed.toLowerCase();
  return `${trimmed.replace(/\s+/g, '_').toLowerCase()}@${INTERNAL_LOGIN_DOMAIN}`;
}

export function displayLoginId(email: string, username?: string | null): string {
  if (username && username.trim()) return username.trim();
  if (email.endsWith(`@${INTERNAL_LOGIN_DOMAIN}`)) {
    return email.slice(0, -(`@${INTERNAL_LOGIN_DOMAIN}`).length).toUpperCase();
  }
  return email;
}

/**
 * Strip Vietnamese diacritics & normalize text for instant search across
 * Vietnamese (with/without tones) and Chinese characters.
 */
export function removeVietnameseTones(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSearchText(...parts: Array<string | number | null | undefined>): string {
  const raw = parts
    .filter((p) => p !== null && p !== undefined && String(p).trim() !== '')
    .map((p) => String(p).trim())
    .join(' ');
  const normalized = removeVietnameseTones(raw);
  return `${raw.toLowerCase()} | ${normalized}`;
}

export function normalizeKeySegment(str: string): string {
  return removeVietnameseTones(str)
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
    .slice(0, 64);
}

export function formatMoney(
  val: number | null | undefined,
  currency: string = 'VND',
  decimals?: number
): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const hasFraction = !Number.isInteger(val);
  const maxFrac = decimals !== undefined ? decimals : currency === 'USD' ? 2 : hasFraction ? 2 : 0;
  const minFrac = decimals !== undefined ? decimals : currency === 'USD' && hasFraction ? 2 : 0;
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: minFrac,
    maximumFractionDigits: maxFrac,
  }).format(val);
}

/** Signed, with a decimal comma: "2.5%" beside "20.500" would read as thousands. */
export function formatPct(pct: number): string {
  return `${pct > 0 ? '+' : ''}${formatMoney(pct)}%`;
}

export function formatDateVN(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return isoDate;
}

/** Today as YYYY-MM-DD in local time (toISOString is UTC, i.e. yesterday before 7 AM in Vietnam). */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (year < 2020 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

/**
 * Parse ISO or Vietnamese/Chinese date strings found in filenames or sheet headers:
 * e.g., "2026-12-28", "15.12.26", "13.10.26", "8/9/26", "01.04.2026", "16/11/2026", "180324"
 */
export function extractDateFromText(text: string): string | null {
  // Match ISO yyyy-mm-dd / yyyy.mm.dd / yyyy/mm/dd first so "2026-12-28" isn't misread as "26-12-28"
  const mIso = text.match(/(?:^|[^\d])(20\d{2})[-./](\d{1,2})[-./](\d{1,2})(?:[^\d]|$)/);
  if (mIso) {
    const year = parseInt(mIso[1], 10);
    const month = parseInt(mIso[2], 10);
    const day = parseInt(mIso[3], 10);
    if (isValidYmd(year, month, day)) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  // Match dd.mm.yyyy or dd/mm/yyyy or dd,mm,yyyy or dd.mm.yy
  const m = text.match(/(?:^|[^\d])(\d{1,2})[./,-](\d{1,2})[./,-](\d{2,4})(?:[^\d]|$)/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    let year = parseInt(m[3], 10);
    if (year < 100) year += 2000;
    if (isValidYmd(year, month, day)) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  // Match 6-digit ddmmyy like "180324" or "BangGia_180324.xlsx"
  const m6 = text.match(/(?:^|[^\d])(\d{2})(\d{2})(\d{2})(?:[^\d]|$)/);
  if (m6) {
    const day = parseInt(m6[1], 10);
    const month = parseInt(m6[2], 10);
    const year = 2000 + parseInt(m6[3], 10);
    if (isValidYmd(year, month, day)) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return null;
}

export function categoryGroupToDocGroup(groupType?: CategoryGroupType | null): DocGroup {
  if (groupType === 'gia_cong') return 'gia_cong';
  if (groupType === 'tham_khao') return 'tham_khao';
  return 'manh_nvl';
}

export function buildVaultDocTitle(categoryName: string, versionLabel: string): string {
  const c = categoryName.trim();
  const v = versionLabel.trim();
  if (c && v) return `${c} — ${v}`;
  return c || v;
}
