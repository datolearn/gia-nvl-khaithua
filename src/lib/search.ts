import type { PriceItem } from '@/types';
import { removeVietnameseTones } from './text';

export interface SearchResult {
  items: PriceItem[];
  /** The only row matching "định lượng × khổ" in the order typed, if there is exactly one. */
  exact: PriceItem | null;
}

type MatchLevel = 'word' | 'prefix' | 'loose';

const NUMBER = /^\d+(?:[.,]\d+)?$/;
const CJK = /[\u3400-\u9fff]/;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function haystack(item: PriceItem): string {
  return (
    item.search_text ||
    removeVietnameseTones(`${item.sub_group} ${item.section} ${item.item_name} ${item.spec}`)
  );
}

function textMatcher(token: string, level: MatchLevel): (hay: string) => boolean {
  if (level === 'loose' || CJK.test(token)) return (hay) => hay.includes(token);
  const body = escapeRegExp(token);
  if (NUMBER.test(token)) {
    // "70" must not match 170, 700 or 70.5
    const re = new RegExp(`(?<![\\d.,])${body}(?![\\d]|[.,]\\d)`);
    return (hay) => re.test(hay);
  }
  const end = level === 'word' ? '(?![\\p{L}\\p{N}\\p{M}])' : '';
  const re = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${body}${end}`, 'u');
  return (hay) => re.test(hay);
}

interface ManhQuery {
  words: string[];
  numbers: number[];
  gsm: number | null;
  width: number | null;
}

/** Split "xxa 70x50", "xxa 70g 50cm" into type words and structured measurements. */
function parseManhQuery(tokens: string[]): ManhQuery {
  const q: ManhQuery = { words: [], numbers: [], gsm: null, width: null };
  const num = (s: string) => Number(s.replace(',', '.'));
  for (const token of tokens) {
    const pair = token.match(/^(\d+(?:[.,]\d+)?)g?[x*×](\d+(?:[.,]\d+)?)(?:cm)?$/);
    const gsm = token.match(/^(\d+(?:[.,]\d+)?)(?:g|gm2|g\/m2|g\/m²)$/);
    const width = token.match(/^(\d+(?:[.,]\d+)?)cm$/);
    if (pair) q.numbers.push(num(pair[1]), num(pair[2]));
    else if (gsm) q.gsm = num(gsm[1]);
    else if (width) q.width = num(width[1]);
    else if (NUMBER.test(token)) q.numbers.push(num(token));
    else q.words.push(token);
  }
  return q;
}

/** 0 = no match, 1 = match with the numbers swapped, 2 = match in the order typed. */
function matchMeasurements(item: PriceItem, q: ManhQuery): 0 | 1 | 2 {
  const { gsm, width_cm: width } = item;
  if (q.gsm !== null && gsm !== q.gsm) return 0;
  if (q.width !== null && width !== q.width) return 0;
  const n = q.numbers;
  if (n.length === 0) return 2;
  if (n.length === 1) {
    if (q.gsm !== null) return width === n[0] ? 2 : 0;
    if (q.width !== null) return gsm === n[0] ? 2 : 0;
    return gsm === n[0] || width === n[0] ? 2 : 0;
  }
  if (n.length > 2) return 0;
  if (gsm === n[0] && width === n[1]) return 2;
  return gsm === n[1] && width === n[0] ? 1 : 0;
}

/**
 * Search from strict to loose: whole words first, then word prefixes, then any
 * substring. The first level with results wins, so "xa" does not return XXA while
 * half-typed words still work.
 */
export function searchItems(items: PriceItem[], query: string): SearchResult {
  const tokens = removeVietnameseTones(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { items, exact: null };

  const manh = parseManhQuery(tokens);
  const isFullSpec =
    manh.numbers.length + (manh.gsm !== null ? 1 : 0) + (manh.width !== null ? 1 : 0) === 2;

  for (const level of ['word', 'prefix', 'loose'] as const) {
    const all = tokens.map((t) => textMatcher(t, level));
    const words = manh.words.map((t) => textMatcher(t, level));
    const ordered: PriceItem[] = [];
    const swapped: PriceItem[] = [];

    for (const item of items) {
      const hay = haystack(item);
      if (level !== 'loose' && item.gsm !== null && item.width_cm !== null) {
        const rank = matchMeasurements(item, manh);
        if (rank === 0 || !words.every((m) => m(hay))) continue;
        (rank === 2 ? ordered : swapped).push(item);
      } else if (all.every((m) => m(hay))) {
        ordered.push(item);
      }
    }

    if (ordered.length + swapped.length > 0) {
      const only = ordered.length === 1 ? ordered[0] : null;
      const exact = level !== 'loose' && isFullSpec && only?.gsm != null ? only : null;
      return { items: swapped.length ? [...ordered, ...swapped] : ordered, exact };
    }
  }
  return { items: [], exact: null };
}
