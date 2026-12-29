/** Per-machine display preferences. Storage can be unavailable, so every access is best effort. */
const VIEW_KEY = 'gia_nvl_manh_view_v1';
const RECENT_KEY = 'gia_nvl_recent_items_v1';
const MAX_RECENT = 6;

export type ManhView = 'matrix' | 'list';

export function loadManhView(): ManhView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'matrix';
  } catch {
    return 'matrix';
  }
}

export function saveManhView(view: ManhView): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // ignore
  }
}

/** Category code -> item keys, most recent first. Only keys are stored, never prices. */
export type RecentItems = Record<string, string[]>;

export function loadRecentItems(): RecentItems {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed).map(([code, keys]) => [
        code,
        Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : [],
      ])
    );
  } catch {
    return {};
  }
}

export function addRecentItem(recent: RecentItems, categoryCode: string, itemKey: string): RecentItems {
  const rest = (recent[categoryCode] ?? []).filter((k) => k !== itemKey);
  const next = { ...recent, [categoryCode]: [itemKey, ...rest].slice(0, MAX_RECENT) };
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearRecentCategory(recent: RecentItems, categoryCode: string): RecentItems {
  const next = { ...recent };
  delete next[categoryCode];
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
