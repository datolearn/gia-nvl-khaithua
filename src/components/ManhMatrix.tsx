import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { PriceItem } from '@/types';
import { formatMoney, formatPct } from '@/lib/text';

interface ManhMatrixProps {
  /** Rows of a single manh type */
  items: PriceItem[];
  /** Search matches to highlight; null when there is no search */
  matchedKeys: Set<string> | null;
  selectedKey: string | null;
  /** `category|item_key` of the most recently copied item */
  copiedKey?: string | null;
  compact: boolean;
  onSelect: (item: PriceItem) => void;
  onQuickCopy?: (item: PriceItem) => void;
}

/** Excel-style price grid: khổ rộng down the side, định lượng across the top. */
export const ManhMatrix: React.FC<ManhMatrixProps> = ({
  items,
  matchedKeys,
  selectedKey,
  copiedKey,
  compact,
  onSelect,
  onQuickCopy,
}) => {
  const [hover, setHover] = useState<{ row: number; col: number } | null>(null);
  const gridRef = useRef<HTMLTableElement>(null);

  const { gsms, widths, cells } = useMemo(() => {
    const byCell = new Map<string, PriceItem>();
    const gsmSet = new Set<number>();
    const widthSet = new Set<number>();
    for (const item of items) {
      if (item.gsm === null || item.width_cm === null) continue;
      gsmSet.add(item.gsm);
      widthSet.add(item.width_cm);
      byCell.set(`${item.gsm}|${item.width_cm}`, item);
    }
    const asc = (a: number, b: number) => a - b;
    return { gsms: [...gsmSet].sort(asc), widths: [...widthSet].sort(asc), cells: byCell };
  }, [items]);

  // Bring the picked or first matching price into view
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || (!selectedKey && !matchedKeys)) return;
    const target = grid.querySelector('[data-selected="true"]') ?? grid.querySelector('[data-match="true"]');
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedKey, matchedKeys, items]);

  // Arrow keys move between prices, skipping empty cells; Enter copies the focused price directly
  const handleKeyDown = (e: React.KeyboardEvent, row: number, col: number, item: PriceItem) => {
    if (e.key === 'Enter' && onQuickCopy) {
      e.preventDefault();
      onSelect(item);
      onQuickCopy(item);
      return;
    }
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    let r = row + step[0];
    let c = col + step[1];
    while (r >= 0 && r < widths.length && c >= 0 && c < gsms.length) {
      const next = gridRef.current?.querySelector<HTMLButtonElement>(`button[data-cell="${r}-${c}"]`);
      if (next) {
        next.focus();
        return;
      }
      r += step[0];
      c += step[1];
    }
  };

  const cellPad = compact ? 'py-1' : 'py-1.5';
  const selectedItem = selectedKey ? items.find((i) => i.item_key === selectedKey) : undefined;
  const headTone = (hovered: boolean, picked: boolean, rest: string) =>
    hovered || picked ? 'bg-blue-700 text-white' : rest;

  return (
    <div className="bg-white rounded-xl border border-slate-300 min-w-fit">
      <table
        ref={gridRef}
        className="w-full table-fixed border-separate border-spacing-0"
        style={{ minWidth: 96 + gsms.length * 74 }}
        onMouseLeave={() => setHover(null)}>
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-30 w-24 bg-slate-200 text-slate-800 px-3 py-1.5 border-b border-r border-slate-300 rounded-tl-xl text-[12.5px] leading-tight font-bold">
              <div className="text-right">g/m² →</div>
              <div className="text-left">Khổ cm ↓</div>
            </th>
            {gsms.map((g, c) => (
              <th
                key={g}
                scope="col"
                className={`sticky top-0 z-20 px-2 py-2 text-right text-[16px] font-bold tabular-nums border-b border-slate-300 last:rounded-tr-xl ${headTone(
                  hover?.col === c,
                  selectedItem?.gsm === g,
                  'bg-blue-100 text-blue-950'
                )}`}
              >
                {g}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {widths.map((w, r) => (
            <tr key={w}>
              <th
                scope="row"
                className={`sticky left-0 z-10 px-3 ${cellPad} text-left text-[16px] font-bold tabular-nums border-r border-b border-slate-300 ${headTone(
                  hover?.row === r,
                  selectedItem?.width_cm === w,
                  'bg-slate-100 text-slate-900'
                )}`}
              >
                {w}
              </th>
              {gsms.map((g, c) => {
                const item = cells.get(`${g}|${w}`);
                if (!item) {
                  return (
                    <td key={g} className="border-b border-slate-200 px-2 text-right text-slate-300">
                      —
                    </td>
                  );
                }
                const selected = item.item_key === selectedKey;
                const isCopied = copiedKey === `${item.category_code}|${item.item_key}`;
                const matched = matchedKeys?.has(item.item_key) ?? false;
                const isCrosshairCell = hover !== null && hover.row === r && hover.col === c;
                const pct = item.price_change_pct ?? 0;
                const tone = isCopied
                  ? 'bg-emerald-600 text-white'
                  : selected
                    ? 'bg-blue-700 text-white'
                    : isCrosshairCell
                      ? 'bg-blue-100 text-blue-950 ring-2 ring-inset ring-blue-500 font-bold'
                      : matched
                        ? 'bg-amber-200 text-slate-950'
                        : hover && (hover.row === r || hover.col === c)
                          ? 'bg-blue-50/75 text-slate-900'
                          : r % 2
                            ? 'bg-slate-50 text-slate-900'
                            : 'bg-white text-slate-900';
                return (
                  <td key={g} className="p-0 border-b border-slate-200">
                    <button
                      type="button"
                      data-cell={`${r}-${c}`}
                      data-selected={selected}
                      data-match={matched}
                      onClick={() => onSelect(item)}
                      onDoubleClick={() => {
                        onSelect(item);
                        onQuickCopy?.(item);
                      }}
                      onMouseEnter={() => setHover({ row: r, col: c })}
                      onFocus={() => setHover({ row: r, col: c })}
                      onKeyDown={(e) => handleKeyDown(e, r, c, item)}
                      title={[
                        `${g} g/m² × khổ ${w} cm · Bấm đúp hoặc Enter để copy nhanh`,
                        pct !== 0
                          ? `${pct > 0 ? 'Tăng' : 'Giảm'} ${formatPct(pct)} (kỳ trước ${formatMoney(item.prev_sell_price)})`
                          : null,
                      ]
                        .filter(Boolean)
                        .join('\n')}
                      aria-label={`${g} g/m², khổ ${w} cm: ${formatMoney(item.sell_price)} ${item.unit}`}
                      className={`w-full flex items-baseline justify-end gap-1 px-2 ${cellPad} scroll-mt-14 scroll-ml-28 text-[16px] font-semibold tabular-nums whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 ${tone}`}
                    >
                      {isCopied ? (
                        <Check className="w-3.5 h-3.5 shrink-0 self-center text-white" />
                      ) : (
                        pct !== 0 && (
                          <span
                            className={`text-[10px] ${
                              selected ? 'text-white' : pct > 0 ? 'text-rose-600' : 'text-emerald-700'
                            }`}
                          >
                            {pct > 0 ? '▲' : '▼'}
                          </span>
                        )
                      )}
                      {formatMoney(item.sell_price)}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
