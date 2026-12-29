import React, { useMemo } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronRight, Copy, LineChart as LineChartIcon } from 'lucide-react';
import type { PriceItem } from '@/types';
import { commonUnit, groupItems, type PriceGroup } from '@/lib/priceGroups';
import { GENERIC_SECONDARY_LABEL, mainPriceLabel, secondaryHeader, secondaryLabel } from '@/lib/priceText';
import { PriceChange } from '@/components/PriceChange';
import { formatMoney } from '@/lib/text';

export type SortField = 'default' | 'gsm' | 'width_cm' | 'worker_price' | 'sell_price' | 'price_change_pct';
export type SortDir = 'asc' | 'desc';

interface PriceListProps {
  /** Every row that passed the filters, already sorted */
  items: PriceItem[];
  /** How many of them to draw */
  limit: number;
  /** Manh rows are told apart by weight and width instead of a name */
  isManh: boolean;
  pathOf: (item: PriceItem) => string[];
  sortField: SortField;
  sortDir: SortDir;
  onSort: (field: SortField) => void;
  compact: boolean;
  /** `category|item_key`, with `|cn` appended for the worker price */
  copiedKey: string | null;
  /** Shown as a badge on each row when searching across all categories */
  categoryLabelOf?: (item: PriceItem) => string;
  onCopy: (item: PriceItem, price: 'sell' | 'worker') => void;
  onOpen: (item: PriceItem) => void;
}

function takeRows(groups: PriceGroup[], limit: number): PriceGroup[] {
  const out: PriceGroup[] = [];
  let left = limit;
  for (const g of groups) {
    if (left <= 0) break;
    out.push({ ...g, items: g.items.slice(0, left) });
    left -= g.items.length;
  }
  return out;
}

/** One price list: headings instead of repeated labels, and the selling price right after the name. */
export const PriceList: React.FC<PriceListProps> = ({
  items,
  limit,
  isManh,
  pathOf,
  sortField,
  sortDir,
  onSort,
  compact,
  copiedKey,
  categoryLabelOf,
  onCopy,
  onOpen,
}) => {
  const groups = useMemo(
    () => (sortField === 'default' ? groupItems(items, pathOf) : null),
    [items, pathOf, sortField]
  );
  const totals = useMemo(() => new Map(groups?.map((g) => [g.key, g.items.length])), [groups]);
  const unit = useMemo(() => commonUnit(items), [items]);
  const secondaryTitle = useMemo(() => secondaryHeader(items), [items]);
  const has = useMemo(
    () => ({
      worker: items.some((i) => i.worker_price !== null),
      leader: items.some((i) => i.leader_price !== null),
      secondary: items.some((i) => i.secondary_price !== null),
      change: items.some((i) => i.price_change_pct),
    }),
    [items]
  );

  const sections: PriceGroup[] = groups ? takeRows(groups, limit) : [{ key: '', path: [], items: items.slice(0, limit) }];
  const columnCount =
    (isManh ? (groups ? 2 : 3) : 1) + 1 + (unit ? 0 : 1) + Number(has.worker) + Number(has.leader) + Number(has.secondary) + Number(has.change) + 1;
  const pad = compact ? 'py-1.5 px-2.5' : 'py-2 px-3';

  const sortableHeader = (field: SortField, label: React.ReactNode, cls = '') => (
    <th
      aria-sort={sortField !== field ? 'none' : sortDir === 'asc' ? 'ascending' : 'descending'}
      className={`p-0 whitespace-nowrap ${cls}`}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className="w-full px-2.5 py-2 font-bold text-[13px] text-inherit [text-align:inherit] cursor-pointer hover:underline"
      >
        {label}
        {sortField !== field ? (
          <ArrowUpDown className="w-3 h-3 opacity-50 inline ml-1" />
        ) : sortDir === 'asc' ? (
          <ArrowUp className="w-3.5 h-3.5 inline ml-1" />
        ) : (
          <ArrowDown className="w-3.5 h-3.5 inline ml-1" />
        )}
      </button>
    </th>
  );

  const renderRow = (item: PriceItem, idx: number) => {
    const rowKey = `${item.category_code}|${item.item_key}`;
    const copied = copiedKey === rowKey;
    const workerCopied = copiedKey === `${rowKey}|cn`;
    const variant = mainPriceLabel(item);
    const subPath = !groups ? (categoryLabelOf ? pathOf(item).slice(1) : pathOf(item)) : [];
    return (
      <tr
        key={item.id ?? `${rowKey}_${idx}`}
        onClick={() => onOpen(item)}
        className="group cursor-pointer even:bg-slate-50 hover:bg-blue-50 [&>td]:border-b [&>td]:border-slate-200"
      >
        {isManh ? (
          <>
            {!groups && <td className={`${pad} font-semibold text-slate-900 whitespace-nowrap`}>{item.sub_group}</td>}
            <td className={`${pad} text-right text-[15px] font-semibold tabular-nums text-slate-900`}>{item.gsm}</td>
            <td className={`${pad} text-right text-[15px] font-semibold tabular-nums text-slate-900`}>{item.width_cm}</td>
          </>
        ) : (
          <td className={`${pad} min-w-[260px]`}>
            <div className="text-[14.5px] font-semibold text-slate-900 leading-snug break-words">
              {categoryLabelOf && (
                <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[11px] font-bold align-middle">
                  {categoryLabelOf(item)}
                </span>
              )}
              <span className="align-middle">{item.item_name}</span>
            </div>
            {(subPath.length > 0 || (item.spec && !item.item_name.includes(item.spec)) || item.note) && (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] leading-snug">
                {subPath.length > 0 && <span className="text-slate-500 font-medium">{subPath.join(' › ')}</span>}
                {item.spec && !item.item_name.includes(item.spec) && (
                  <span className="text-slate-600">{item.spec}</span>
                )}
                {item.note && <span className="text-amber-800/90 italic">{item.note}</span>}
              </div>
            )}
          </td>
        )}
        <td className="p-0 bg-blue-50 group-hover:bg-blue-100">
          {item.sell_price === null ? (
            <div className={`${pad} text-right text-[13px] text-slate-600`}>Chưa có giá</div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCopy(item, 'sell');
              }}
              title="Bấm để copy giá bán"
              className={`w-full ${pad} text-right whitespace-nowrap cursor-pointer hover:bg-blue-200/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600`}
            >
              <span className="flex items-center justify-end gap-2">
                {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-3.5 h-3.5 text-blue-500" />}
                <span className="text-[17px] leading-tight font-bold tabular-nums text-blue-800">
                  {formatMoney(item.sell_price, item.currency)}
                </span>
              </span>
              {variant && <span className="block text-[12.5px] text-slate-700">{variant}</span>}
            </button>
          )}
        </td>
        {!unit && (
          <td className={`${pad} text-[13px] leading-snug text-slate-700 whitespace-nowrap`}>
            {/* "đ/quai 盾/个": the Chinese half goes on its own line to keep the column narrow */}
            {item.unit.split(/\s*(?=盾)/).map((part) => (
              <div key={part}>{part}</div>
            ))}
          </td>
        )}
        {has.secondary && (
          <td className={`${pad} text-right whitespace-nowrap`}>
            {item.secondary_price !== null && (
              <>
                {secondaryTitle === GENERIC_SECONDARY_LABEL && (
                  <span className="mr-1.5 text-[12.5px] text-slate-600">{secondaryLabel(item)}</span>
                )}
                <span className="text-[14.5px] font-semibold tabular-nums text-slate-800">
                  {formatMoney(item.secondary_price, item.currency)}
                </span>
              </>
            )}
          </td>
        )}
        {has.worker && (
          <td className={`${pad} text-right whitespace-nowrap`}>
            {item.worker_price !== null && (
              <span className="inline-flex items-center gap-1 align-middle">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopy(item, 'worker');
                  }}
                  title="Copy giá công nhân (nội bộ, không gửi khách)"
                  className={`p-1 rounded-md cursor-pointer hover:bg-emerald-100 focus-visible:opacity-100 transition ${
                    workerCopied
                      ? 'text-emerald-700 bg-emerald-100 opacity-100'
                      : 'text-slate-500 opacity-45 group-hover:opacity-100'
                  }`}
                >
                  {workerCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
                <span className="text-[14.5px] font-semibold tabular-nums text-emerald-800">
                  {formatMoney(item.worker_price, item.currency)}
                </span>
              </span>
            )}
          </td>
        )}
        {has.leader && (
          <td className={`${pad} text-right text-[14.5px] tabular-nums text-slate-700 whitespace-nowrap`}>
            {item.leader_price !== null && formatMoney(item.leader_price, item.currency)}
          </td>
        )}
        {has.change && (
          <td className={`${pad} text-right`}>
            <PriceChange item={item} />
          </td>
        )}
        <td className="px-2 text-center">
          <LineChartIcon className="w-4 h-4 inline text-slate-400 group-hover:text-blue-700" aria-label="Xem lịch sử giá" />
        </td>
      </tr>
    );
  };

  return (
    <table className={`${isManh ? 'w-auto' : 'w-full'} border-separate border-spacing-0`}>
      <thead className="sticky top-0 z-20 bg-slate-200 text-slate-800 text-[13px]">
        <tr className="[&>th]:border-b [&>th]:border-slate-300 [&>th:first-child]:rounded-tl-xl [&>th:last-child]:rounded-tr-xl">
          {isManh ? (
            <>
              {!groups && <th className="px-2.5 py-2 text-left font-bold whitespace-nowrap">Loại manh</th>}
              {sortableHeader('gsm', 'Định lượng (g/m²)', 'text-right')}
              {sortableHeader('width_cm', 'Khổ rộng (cm)', 'text-right')}
            </>
          ) : (
            <th className="px-3 py-2 text-left font-bold min-w-[260px]">Tên hạng mục / Công đoạn</th>
          )}
          {sortableHeader('sell_price', <>Giá bán{unit && ` (${unit})`}</>, 'text-right bg-blue-700 text-white min-w-[116px]')}
          {!unit && <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Đơn vị</th>}
          {has.secondary && <th className="px-3 py-2 text-right font-bold whitespace-nowrap">{secondaryTitle}</th>}
          {has.worker && sortableHeader('worker_price', 'Giá CN', 'text-right')}
          {has.leader && <th className="px-3 py-2 text-right font-bold whitespace-nowrap">Tổ trưởng</th>}
          {has.change && sortableHeader('price_change_pct', 'Thay đổi', 'text-right')}
          <th className="px-2 py-2 font-bold">
            <span className="sr-only">Lịch sử giá</span>
          </th>
        </tr>
      </thead>
      {sections.map((g) => (
        <tbody key={g.key}>
          {groups && (
            <tr>
              {/* Stays under the header, so a price in the middle of a long list still says what it belongs to */}
              <th
                colSpan={columnCount}
                scope="colgroup"
                className="sticky top-[34px] z-10 bg-slate-100 border-b border-slate-300 px-3 py-1.5 text-left"
              >
                <span className="flex flex-wrap items-center gap-1 text-[14px]">
                  {g.path.map((level, i) => (
                    <React.Fragment key={level}>
                      {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-500" />}
                      <span className={i === g.path.length - 1 ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}>
                        {level}
                      </span>
                    </React.Fragment>
                  ))}
                  <span className="ml-1 text-[12.5px] font-normal text-slate-600">
                    {(totals.get(g.key) ?? 0).toLocaleString('vi-VN')} giá
                  </span>
                </span>
              </th>
            </tr>
          )}
          {g.items.map(renderRow)}
        </tbody>
      ))}
    </table>
  );
};
