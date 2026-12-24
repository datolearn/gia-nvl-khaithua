/**
 * Parse a money / quantity value typed by hand, accepting both Vietnamese and
 * English separators: "28.700", "28,700", "1.500.000", "1.234,5", "1650.5".
 * Groups of exactly 3 digits are read as thousands. Returns null when invalid.
 */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/[\s\u00a0]/g, '').replace(/(đ|vnd|vnđ|usd|\$)$/i, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;

  let normalized: string;
  if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s) || /^[1-9]\d{0,2}(,\d{3})+$/.test(s)) {
    normalized = s.replace(/[.,]/g, '');
  } else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) {
    normalized = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) {
    normalized = s.replace(/,/g, '');
  } else if (/^\d+([.,]\d*)?$/.test(s)) {
    normalized = s.replace(',', '.');
  } else {
    return null;
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** Text for an editable field that is guaranteed to survive `parseAmount`. */
export function amountToInput(value: number | null): string {
  if (value === null) return '';
  const s = String(value);
  return parseAmount(s) === value ? s : value.toFixed(4);
}
