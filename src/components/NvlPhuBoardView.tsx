import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Info,
  LineChart as LineChartIcon,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Ruler,
  Layers,
  Sparkles,
} from 'lucide-react';
import type { PriceItem, PriceNote, PriceVersion } from '@/types';
import { formatDateVN, formatMoney } from '@/lib/text';

interface NvlPhuBoardViewProps {
  categoryCode: 'nvl_quai' | 'nvl_vkd_pe' | 'nvl_opp';
  items: PriceItem[];
  totalCount: number;
  notes: PriceNote[];
  version: PriceVersion | null;
  compact?: boolean;
  onOpenHistory: (item: PriceItem) => void;
}

const QUAI_WIDTH_RULES = [
  { stt: 1, width: '2', weave11: 5, weave13: 7 },
  { stt: 2, width: '2.5', weave11: 6, weave13: 8 },
  { stt: 3, width: '3', weave11: 7, weave13: 10 },
  { stt: 4, width: '3.5', weave11: 8, weave13: 12 },
  { stt: 5, width: '4', weave11: 9, weave13: 14 },
];

function getQuaiSwatch(name: string): { bg: string; border: string } {
  const n = name.toUpperCase();
  if (n.includes('485C')) return { bg: '#DA291C', border: '#B91C1C' };
  if (n.includes('193C')) return { bg: '#BF0D3E', border: '#9F1239' };
  if (n.includes('348C')) return { bg: '#00843D', border: '#065F46' };
  if (n.includes('293C')) return { bg: '#003DA5', border: '#1E3A8A' };
  if (n.includes('371C')) return { bg: '#4E6830', border: '#365314' };
  if (n.includes('7771C')) return { bg: '#556B2F', border: '#3F4F21' };
  if (n.includes('655C')) return { bg: '#1D4D4F', border: '#134E4A' };
  if (n.includes('2975C')) return { bg: '#8CC5EB', border: '#38BDF8' };
  if (n.includes('558C')) return { bg: '#6FA3C7', border: '#0284C7' };
  if (n.includes('1585C')) return { bg: '#FF671F', border: '#EA580C' };
  if (n.includes('159C')) return { bg: '#CB6015', border: '#9A3412' };
  if (n.includes('021C')) return { bg: '#FE5000', border: '#C2410C' };
  if (n.includes('TRẮNG') || n.includes('白色')) return { bg: '#FFFFFF', border: '#94A3B8' };
  if (n.includes('ĐEN') || n.includes('黑色')) return { bg: '#111827', border: '#0F172A' };
  return { bg: '#CBD5E1', border: '#94A3B8' };
}

function shortVkdCode(item: PriceItem): string {
  const cleaned = item.item_name
    .replace(/^Vải không dệt\s*/i, '')
    .replace(/^VKD\s*/i, '')
    .trim();
  return cleaned || item.item_name;
}

function getLdpeBadge(name: string): { label: string; cls: string } | null {
  if (/100%/i.test(name)) return { label: '100% Nguyên sinh', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
  if (/90%/i.test(name)) return { label: '90% Nguyên sinh', cls: 'bg-teal-100 text-teal-800 border-teal-200' };
  if (/70%/i.test(name)) return { label: '70% Nguyên sinh', cls: 'bg-sky-100 text-sky-800 border-sky-200' };
  if (/50%/i.test(name)) return { label: '50% Nguyên sinh', cls: 'bg-blue-100 text-blue-800 border-blue-200' };
  if (/PT|普通|再生/i.test(name)) return { label: 'Phổ thông / Tái sinh', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  return null;
}

export const NvlPhuBoardView: React.FC<NvlPhuBoardViewProps> = ({
  categoryCode,
  items,
  totalCount,
  notes,
  version,
  compact = false,
  onOpenHistory,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [vkdTab, setVkdTab] = useState<'all' | 'vkd' | 'pe'>('all');

  // Pre-group BOPP rows unconditionally so React Hook order never changes across categories
  const oppRows = useMemo(() => {
    if (categoryCode !== 'nvl_opp') return [];
    const map = new Map<
      string,
      {
        stt: string;
        label: string;
        unit: string;
        std?: PriceItem;
        cov20?: PriceItem;
        cov50?: PriceItem;
        blk90?: PriceItem;
        blk50?: PriceItem;
        pinkGt50?: PriceItem;
        pinkLe50?: PriceItem;
      }
    >();

    for (const it of items) {
      const key = it.sub_group || it.section || it.item_code;
      if (!map.has(key)) {
        map.set(key, {
          stt: String(map.size + 1),
          label: it.section || it.sub_group || key,
          unit: it.unit || 'đ/m²',
        });
      }
      const row = map.get(key)!;
      const specText = `${it.spec} ${it.item_name}`.toLowerCase();
      if (specText.includes('标准') || specText.includes('tiêu chuẩn')) row.std = it;
      else if (specText.includes('≤20') || specText.includes('<=20') || specText.includes('≤ 20')) row.cov20 = it;
      else if (specText.includes('20–50') || specText.includes('20-50') || specText.includes('20% – 50%')) row.cov50 = it;
      else if ((specText.includes('đen') || specText.includes('黑')) && specText.includes('90') && !specText.includes('50')) row.blk90 = it;
      else if ((specText.includes('đen') || specText.includes('黑')) && specText.includes('50')) row.blk50 = it;
      else if ((specText.includes('hồng') || specText.includes('tím') || specText.includes('红') || specText.includes('紫')) && specText.includes('>')) row.pinkGt50 = it;
      else if ((specText.includes('hồng') || specText.includes('tím') || specText.includes('红') || specText.includes('紫')) && (specText.includes('≤') || specText.includes('<='))) row.pinkLe50 = it;
    }

    return Array.from(map.values());
  }, [categoryCode, items]);

  const copyValue = async (id: string, text: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1400);
  };

  const renderDelta = (item: PriceItem) => {
    if (item.price_change_pct === null || item.price_change_pct === 0) return null;
    const up = item.price_change_pct > 0;
    return (
      <span
        title={`Kỳ trước: ${formatMoney(item.prev_sell_price, item.currency)} đ`}
        className={`inline-flex items-center gap-0.5 text-[10.5px] font-bold px-1.5 py-0.5 rounded-full ml-1.5 ${
          up ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
        }`}
      >
        {up ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
        {up ? '+' : ''}
        {item.price_change_pct}%
      </span>
    );
  };

  const cellPy = compact ? 'py-2' : 'py-2.5';

  if (items.length === 0) {
    return (
      <div className="p-4 pt-3">
        <div className="h-44 flex flex-col items-center justify-center bg-white rounded-2xl border border-slate-200 text-slate-500">
          <Info className="w-7 h-7 text-slate-300 mb-2" />
          <div className="text-sm font-semibold text-slate-700">Không tìm thấy dòng phù hợp với từ khóa</div>
          <div className="text-xs text-slate-400 mt-1">Thử xóa từ khóa hoặc bấm Esc để xem lại toàn bộ bảng giá.</div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 1. BẢNG GIÁ QUAI TÚI (吊带价格表)
  // =========================================================================
  if (categoryCode === 'nvl_quai') {
    const moqNotes = notes.filter(
      (n) => !/Không sản xuất hàng B/i.test(n.note_text) && !/Khổ 2cm:/i.test(n.note_text)
    );
    const warningNote = notes.find((n) => /Không sản xuất hàng B/i.test(n.note_text));

    return (
      <div className="p-4 pt-3 space-y-4">
        {/* Navy Banner Header matching Excel */}
        <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-white">
          <div className="bg-[#1F3864] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base sm:text-lg font-bold tracking-wide uppercase">
                BẢNG GIÁ QUAI TÚI — 吊带价格表
              </h3>
              <p className="text-xs text-blue-100/90 mt-0.5">
                Đơn vị: <strong>VNĐ/kg</strong>
                {version ? ` · Hiệu lực: ${formatDateVN(version.effective_date)} (${version.version_label})` : ''}
                {' · '}Bấm vào ô giá để copy nhanh
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-white/15 border border-white/20 font-semibold">
                {items.length}/{totalCount} màu
              </span>
            </div>
          </div>

          <div className="p-4 grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* Main Color Price Matrix (8 cols) */}
            <div className="xl:col-span-8 space-y-3">
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[14px]">
                    <thead>
                      <tr className="bg-[#2F5597] text-white text-xs uppercase tracking-wide">
                        <th className="px-3 py-2.5 text-center font-bold w-12">STT</th>
                        <th className="px-3.5 py-2.5 text-left font-bold">Màu sắc / 颜色</th>
                        <th className="px-4 py-2.5 text-right font-bold w-40">Loại A (đ/kg)</th>
                        <th className="px-4 py-2.5 text-right font-bold w-40">Loại AB (đ/kg)</th>
                        <th className="px-2.5 py-2.5 text-center font-bold w-20">Chi tiết</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {items.map((item, idx) => {
                        const swatch = getQuaiSwatch(item.item_name);
                        const isOnlyAB =
                          item.secondary_price === null &&
                          (/AB/i.test(item.spec) || /Đen\s*AB/i.test(item.item_name));
                        const priceA = isOnlyAB ? null : item.sell_price;
                        const priceAB = isOnlyAB ? item.sell_price : item.secondary_price;

                        const idA = `qa_${item.item_key}`;
                        const idAB = `qab_${item.item_key}`;

                        return (
                          <tr
                            key={item.id ?? `${item.item_key}_${idx}`}
                            className="even:bg-slate-50/80 hover:bg-blue-50/70 transition group"
                          >
                            <td className={`px-3 ${cellPy} text-center text-xs font-bold text-slate-500`}>
                              {item.item_code || idx + 1}
                            </td>
                            <td className={`px-3.5 ${cellPy}`}>
                              <div className="flex items-center gap-2.5">
                                <span
                                  className="w-4 h-4 rounded-full shrink-0 shadow-2xs"
                                  style={{
                                    backgroundColor: swatch.bg,
                                    border: `1.5px solid ${swatch.border}`,
                                  }}
                                />
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 leading-snug">
                                    {item.item_name}
                                    {renderDelta(item)}
                                  </div>
                                  {item.note && (
                                    <div className="text-[11px] text-slate-500 mt-0.5">{item.note}</div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td
                              onClick={(e) =>
                                priceA !== null &&
                                copyValue(idA, `${item.item_name} — Loại A: ${formatMoney(priceA)} đ/kg`, e)
                              }
                              title={priceA !== null ? 'Bấm để copy giá Loại A' : undefined}
                              className={`px-4 ${cellPy} text-right font-mono text-[15px] font-bold whitespace-nowrap transition ${
                                priceA !== null
                                  ? 'bg-[#FFF9E6] text-slate-900 hover:bg-amber-200/70 cursor-pointer'
                                  : 'bg-slate-50/60 text-slate-300'
                              }`}
                            >
                              {priceA !== null ? (
                                <span className="inline-flex items-center justify-end gap-1.5">
                                  {copiedId === idA && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                                  {formatMoney(priceA)}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td
                              onClick={(e) =>
                                priceAB !== null &&
                                copyValue(idAB, `${item.item_name} — Loại AB: ${formatMoney(priceAB)} đ/kg`, e)
                              }
                              title={priceAB !== null ? 'Bấm để copy giá Loại AB' : undefined}
                              className={`px-4 ${cellPy} text-right font-mono text-[15px] font-bold whitespace-nowrap transition border-l border-amber-200/50 ${
                                priceAB !== null
                                  ? 'bg-[#FFF9E6] text-blue-900 hover:bg-amber-200/70 cursor-pointer'
                                  : 'bg-slate-50/60 text-slate-300'
                              }`}
                            >
                              {priceAB !== null ? (
                                <span className="inline-flex items-center justify-end gap-1.5">
                                  {copiedId === idAB && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                                  {formatMoney(priceAB)}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className={`px-2.5 ${cellPy} text-center whitespace-nowrap`}>
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    const parts: string[] = [];
                                    if (priceA !== null) parts.push(`Loại A: ${formatMoney(priceA)}`);
                                    if (priceAB !== null) parts.push(`Loại AB: ${formatMoney(priceAB)}`);
                                    copyValue(`row_${item.item_key}`, `${item.item_name} | ${parts.join(' · ')} đ/kg`, e);
                                  }}
                                  className={`p-1.5 rounded-lg transition cursor-pointer ${
                                    copiedId === `row_${item.item_key}`
                                      ? 'text-emerald-700 bg-emerald-100'
                                      : 'text-slate-400 hover:text-blue-700 hover:bg-blue-100/70'
                                  }`}
                                  title="Copy cả dòng"
                                >
                                  {copiedId === `row_${item.item_key}` ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenHistory(item)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-blue-100/70 transition cursor-pointer"
                                  title="Biểu đồ lịch sử giá"
                                >
                                  <LineChartIcon className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Red Alert Banner matching Excel row 19 */}
              <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {warningNote?.note_text || 'Lưu ý: Không sản xuất hàng B nữa vì phai màu.'}
                </span>
              </div>
            </div>

            {/* Right Reference Column (4 cols): Khổ rộng + Định mức MOQ */}
            <div className="xl:col-span-4 space-y-4">
              {/* Width / Weave Table */}
              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="bg-[#D9E1F2] text-[#1F3864] px-3.5 py-2 text-xs font-bold uppercase flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5" />
                  Quy ước Khổ rộng & Cách dệt (规定宽度 + 克/米)
                </div>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#2F5597] text-white">
                      <th className="px-2.5 py-2 text-center font-bold">Khổ (cm)</th>
                      <th className="px-2.5 py-2 text-center font-bold">Dệt 1/1 (g/m)</th>
                      <th className="px-2.5 py-2 text-center font-bold">Dệt 1/3 (g/m)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 text-[13px]">
                    {QUAI_WIDTH_RULES.map((r) => (
                      <tr key={r.stt} className="even:bg-slate-50">
                        <td className="px-2.5 py-1.5 text-center font-bold text-slate-800">{r.width} cm</td>
                        <td className="px-2.5 py-1.5 text-center font-mono font-semibold text-blue-800">{r.weave11}</td>
                        <td className="px-2.5 py-1.5 text-center font-mono font-semibold text-indigo-800">{r.weave13}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Production MOQ Rules */}
              {moqNotes.length > 0 && (
                <div className="rounded-xl border border-blue-200 overflow-hidden bg-slate-50/70">
                  <div className="bg-[#D9E1F2] text-[#1F3864] px-3.5 py-2 text-xs font-bold uppercase flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5" />
                    Định mức sản xuất Quai túi (MOQ)
                  </div>
                  <div className="p-3 space-y-2 text-xs text-slate-800 leading-relaxed">
                    {moqNotes.map((n, i) => {
                      const isA = /^Loại A:/i.test(n.note_text);
                      const isAB = /^Loại AB:/i.test(n.note_text);
                      const isB = /^Loại B:/i.test(n.note_text);
                      const badgeCls = isA
                        ? 'border-l-blue-600 bg-white'
                        : isAB
                        ? 'border-l-amber-500 bg-white'
                        : isB
                        ? 'border-l-rose-500 bg-white'
                        : 'border-l-emerald-600 bg-emerald-50/70';
                      return (
                        <div
                          key={n.id ?? i}
                          className={`p-2.5 rounded-lg border border-slate-200/80 border-l-4 ${badgeCls}`}
                        >
                          {n.note_text}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. BẢNG GIÁ VẢI KHÔNG DỆT (VKD) & BÓNG PE (LDPE)
  // =========================================================================
  if (categoryCode === 'nvl_vkd_pe') {
    const vkdA = items.filter((i) => /loại\s*a\b/i.test(i.sub_group) || /loại\s*a\b/i.test(i.section));
    const vkdBA = items.filter((i) => /loại\s*ba\b/i.test(i.sub_group) || /loại\s*ba\b/i.test(i.section));
    const peItems = items.filter(
      (i) => /pe|ldpe/i.test(i.sub_group) || /ldpe/i.test(i.item_name)
    );
    const otherItems = items.filter(
      (i) => !vkdA.includes(i) && !vkdBA.includes(i) && !peItems.includes(i)
    );

    const showVkd = vkdTab === 'all' || vkdTab === 'vkd';
    const showPe = vkdTab === 'all' || vkdTab === 'pe';

    const renderVkdTable = (title: string, subtitle: string, rows: PriceItem[], accentColor: string) => (
      <div className="rounded-xl border border-slate-200 overflow-hidden bg-white shadow-2xs">
        <div className={`px-4 py-2.5 border-b border-slate-200 flex items-center justify-between ${accentColor}`}>
          <div>
            <div className="text-sm font-bold text-[#1F3864]">{title}</div>
            <div className="text-[11px] text-slate-600">{subtitle}</div>
          </div>
          <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-white/80 text-slate-700 border border-slate-200">
            {rows.length} mã
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr className="bg-[#2F5597] text-white text-xs uppercase">
                <th className="px-2.5 py-2.5 text-center font-bold w-11">STT</th>
                <th className="px-3 py-2.5 text-left font-bold">Mã hàng / 编码</th>
                <th className="px-3.5 py-2.5 text-right font-bold">Màu đen (đ/kg)</th>
                <th className="px-3.5 py-2.5 text-right font-bold">Màu trắng (đ/kg)</th>
                <th className="px-2 py-2.5 text-center font-bold w-16">Lịch sử</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {rows.map((item, idx) => {
                const code = shortVkdCode(item);
                const idBlk = `vb_${item.item_key}`;
                const idWht = `vw_${item.item_key}`;
                return (
                  <tr key={item.id ?? `${item.item_key}_${idx}`} className="even:bg-slate-50/80 hover:bg-blue-50/70 transition">
                    <td className={`px-2.5 ${cellPy} text-center text-xs font-bold text-slate-500`}>
                      {item.item_code || idx + 1}
                    </td>
                    <td className={`px-3 ${cellPy} font-bold text-slate-900`}>
                      <span className="inline-flex items-center">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-mono text-[13.5px]">
                          {code}
                        </span>
                        {renderDelta(item)}
                      </span>
                    </td>
                    <td
                      onClick={(e) =>
                        item.sell_price !== null &&
                        copyValue(idBlk, `VKD ${code} — Màu đen: ${formatMoney(item.sell_price)} đ/kg`, e)
                      }
                      title="Bấm để copy giá Màu đen"
                      className={`px-3.5 ${cellPy} text-right font-mono text-[15px] font-bold bg-[#FFF9E6] text-slate-900 hover:bg-amber-200/70 cursor-pointer transition whitespace-nowrap`}
                    >
                      <span className="inline-flex items-center justify-end gap-1">
                        {copiedId === idBlk && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                        {formatMoney(item.sell_price)}
                      </span>
                    </td>
                    <td
                      onClick={(e) =>
                        item.secondary_price !== null &&
                        copyValue(idWht, `VKD ${code} — Màu trắng: ${formatMoney(item.secondary_price)} đ/kg`, e)
                      }
                      title="Bấm để copy giá Màu trắng"
                      className={`px-3.5 ${cellPy} text-right font-mono text-[15px] font-bold bg-[#FFF9E6] text-blue-900 hover:bg-amber-200/70 cursor-pointer transition border-l border-amber-200/50 whitespace-nowrap`}
                    >
                      {item.secondary_price !== null ? (
                        <span className="inline-flex items-center justify-end gap-1">
                          {copiedId === idWht && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                          {formatMoney(item.secondary_price)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={`px-2 ${cellPy} text-center`}>
                      <button
                        type="button"
                        onClick={() => onOpenHistory(item)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-blue-100/70 transition cursor-pointer"
                        title="Xem biểu đồ lịch sử giá"
                      >
                        <LineChartIcon className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );

    return (
      <div className="p-4 pt-3 space-y-4">
        {/* Clean Section Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
            {[
              { key: 'all' as const, label: `Tất cả (${items.length})` },
              { key: 'vkd' as const, label: `Vải Không Dệt (${vkdA.length + vkdBA.length})` },
              { key: 'pe' as const, label: `Bóng PE / LDPE (${peItems.length})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setVkdTab(t.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  vkdTab === t.key
                    ? 'bg-[#1F3864] text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="text-xs text-slate-500">
            Đơn vị: <strong className="text-slate-700">VNĐ/kg</strong>
            {version ? ` · Cập nhật: ${formatDateVN(version.effective_date)}` : ''}
            {' · '}Bấm trực tiếp vào ô giá để copy
          </div>
        </div>

        {/* VKD Section — Side-by-side Loại A & Loại BA */}
        {showVkd && (vkdA.length > 0 || vkdBA.length > 0) && (
          <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-white">
            <div className="bg-[#1F3864] text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold tracking-wide uppercase">
                  BẢNG GIÁ VẢI KHÔNG DỆT — 无纺布价格表
                </h3>
                <p className="text-xs text-blue-100/90 mt-0.5">
                  So sánh nhanh Loại A và Loại BA theo Màu đen / Màu trắng · Đơn vị: VNĐ/kg
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-white/15 border border-white/20 text-xs font-semibold">
                {vkdA.length + vkdBA.length} mã VKD
              </span>
            </div>
            <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {vkdA.length > 0 &&
                renderVkdTable('1. LOẠI A — A类', '无纺布料的成本 · Màu đen & Màu trắng', vkdA, 'bg-[#D9E1F2]')}
              {vkdBA.length > 0 &&
                renderVkdTable('2. LOẠI BA — BA类', '无纺布料的成本 · Màu đen & Màu trắng', vkdBA, 'bg-[#E2EFDA]')}
            </div>
          </div>
        )}

        {/* Bóng PE (LDPE) Section */}
        {showPe && peItems.length > 0 && (
          <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-white">
            <div className="bg-[#164E63] text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold tracking-wide uppercase">
                  BẢNG GIÁ BÓNG PE (LDPE) KHÔNG VAT — 内膜价格表(不含税)
                </h3>
                <p className="text-xs text-cyan-100/90 mt-0.5">
                  Khu vực: <strong>MIỀN BẮC</strong> · Không VAT · Đơn vị: <strong>VNĐ/kg</strong>
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-white/15 border border-white/20 text-xs font-semibold">
                {peItems.length} dòng PE
              </span>
            </div>
            <div className="p-4">
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[14px]">
                    <thead>
                      <tr className="bg-[#2F5597] text-white text-xs uppercase">
                        <th className="px-3 py-2.5 text-center font-bold w-14">STT</th>
                        <th className="px-4 py-2.5 text-left font-bold">Tên hàng / 产品名称</th>
                        <th className="px-4 py-2.5 text-left font-bold w-48">Tỷ lệ hạt nhựa</th>
                        <th className="px-4 py-2.5 text-right font-bold w-44">Giá bán mới (đ/kg)</th>
                        <th className="px-3 py-2.5 text-center font-bold w-24">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {peItems.map((item, idx) => {
                        const badge = getLdpeBadge(item.item_name);
                        const idPe = `pe_${item.item_key}`;
                        return (
                          <tr
                            key={item.id ?? `${item.item_key}_${idx}`}
                            className="even:bg-slate-50/80 hover:bg-cyan-50/60 transition"
                          >
                            <td className={`px-3 ${cellPy} text-center text-xs font-bold text-slate-500`}>
                              {item.item_code || idx + 1}
                            </td>
                            <td className={`px-4 ${cellPy} font-bold text-slate-900`}>
                              {item.item_name}
                              {renderDelta(item)}
                            </td>
                            <td className={`px-4 ${cellPy}`}>
                              {badge ? (
                                <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold border ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </td>
                            <td
                              onClick={(e) =>
                                item.sell_price !== null &&
                                copyValue(idPe, `${item.item_name}: ${formatMoney(item.sell_price)} đ/kg (Không VAT)`, e)
                              }
                              title="Bấm để copy giá Bóng PE"
                              className={`px-4 ${cellPy} text-right font-mono text-[15.5px] font-bold bg-[#FFF9E6] text-slate-900 hover:bg-amber-200/70 cursor-pointer transition whitespace-nowrap`}
                            >
                              <span className="inline-flex items-center justify-end gap-1.5">
                                {copiedId === idPe && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                                {formatMoney(item.sell_price)}
                              </span>
                            </td>
                            <td className={`px-3 ${cellPy} text-center whitespace-nowrap`}>
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={(e) =>
                                    copyValue(
                                      `perow_${item.item_key}`,
                                      `${item.item_name}: ${formatMoney(item.sell_price)} đ/kg (Không VAT)`,
                                      e
                                    )
                                  }
                                  className={`p-1.5 rounded-lg transition cursor-pointer ${
                                    copiedId === `perow_${item.item_key}`
                                      ? 'text-emerald-700 bg-emerald-100'
                                      : 'text-slate-400 hover:text-blue-700 hover:bg-blue-100/70'
                                  }`}
                                  title="Copy dòng"
                                >
                                  {copiedId === `perow_${item.item_key}` ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenHistory(item)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-blue-100/70 transition cursor-pointer"
                                  title="Xem biểu đồ lịch sử giá"
                                >
                                  <LineChartIcon className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Any custom extra items uploaded later */}
        {otherItems.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-bold uppercase text-slate-600 mb-2">Mục bổ sung ({otherItems.length})</div>
            <div className="divide-y divide-slate-100 text-sm">
              {otherItems.map((it, idx) => (
                <div key={it.id ?? idx} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">{it.item_name}</span>
                  <span className="font-mono font-bold text-blue-800">{formatMoney(it.sell_price)} {it.unit}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 3. BẢNG GIÁ GIA CÔNG IN MÀNG BOPP (印OPP膜加工单价表) — 4-ROW MATRIX!
  // =========================================================================
  const oppMetaNote = notes.find((n) => /Giá màng trắng|51\.500|13\.5/i.test(n.note_text));
  const oppRuleNotes = notes.filter((n) => n !== oppMetaNote);

  const renderOppPriceCell = (
    item: PriceItem | undefined,
    colLabel: string,
    bgCls: string,
    textCls: string,
    useSecondary = false
  ) => {
    const val = useSecondary ? item?.secondary_price ?? null : item?.sell_price ?? null;
    const cid = `opp_${item?.item_key ?? colLabel}_${useSecondary ? '18' : '15'}`;
    if (!item || val === null) {
      return <td className={`px-2.5 ${cellPy} text-right font-mono text-slate-300 border-l border-slate-200/70`}>—</td>;
    }
    return (
      <td
        onClick={(e) => copyValue(cid, `In OPP ${item.sub_group} (${colLabel}): ${formatMoney(val)} đ/m²`, e)}
        title={`Bấm để copy: ${item.sub_group} — ${colLabel}`}
        className={`px-2.5 ${cellPy} text-right font-mono text-[14.5px] font-bold border-l border-slate-200/70 cursor-pointer hover:brightness-95 transition whitespace-nowrap ${bgCls} ${textCls}`}
      >
        <span className="inline-flex items-center justify-end gap-1">
          {copiedId === cid && <Check className="w-3 h-3 text-emerald-600" />}
          {formatMoney(val)}
        </span>
      </td>
    );
  };

  return (
    <div className="p-4 pt-3 space-y-4">
      <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-white">
        {/* Navy Banner */}
        <div className="bg-[#1F3864] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-bold tracking-wide uppercase">
              BẢNG GIÁ GIA CÔNG IN MÀNG BOPP — 印OPP膜加工单价表 (MIỀN BẮC)
            </h3>
            <p className="text-xs text-blue-100/90 mt-0.5">
              {oppMetaNote?.note_text || 'Giá màng trắng: 51.500 đ/kg · Màng bóng 15µm = 13.5 g/m² · Đơn vị: VNĐ/m²'}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-white/15 border border-white/20 text-xs font-semibold">
            {oppRows.length} nhóm màu · Bấm ô giá để copy
          </span>
        </div>

        {/* Compact 4-Row Excel Matrix */}
        <div className="p-4 space-y-4">
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13.5px]">
                <thead>
                  <tr className="bg-[#1F3864] text-white text-[11px] uppercase tracking-wide">
                    <th colSpan={2} className="px-3 py-2 text-center font-bold border-r border-white/20 whitespace-nowrap">
                      Thông tin chung
                    </th>
                    <th colSpan={3} className="px-3 py-2 text-center font-bold border-r border-white/20 whitespace-nowrap">
                      Giá màng bóng 15 µm (普通亮膜)
                    </th>
                    <th colSpan={2} className="px-3 py-2 text-center font-bold border-r border-white/20 whitespace-nowrap">
                      Mực màu Đen (黑色油墨)
                    </th>
                    <th colSpan={2} className="px-3 py-2 text-center font-bold border-r border-white/20 whitespace-nowrap">
                      Mực Hồng / Tím (红色或紫色)
                    </th>
                    <th className="px-2.5 py-2 text-center font-bold border-r border-white/20 whitespace-nowrap">
                      Ánh Kim / Bạc
                    </th>
                    <th className="px-2.5 py-2 text-center font-bold border-r border-white/20 whitespace-nowrap">
                      Màng mờ 15µm
                    </th>
                    <th className="px-2.5 py-2 text-center font-bold whitespace-nowrap">
                      Màng OPP 18µm
                    </th>
                  </tr>
                  <tr className="bg-[#2F5597] text-white text-[11px]">
                    <th className="px-2.5 py-2 text-center font-bold w-10 whitespace-nowrap">STT</th>
                    <th className="px-3 py-2 text-left font-bold min-w-[180px] whitespace-nowrap">Số màu / 颜色数量</th>
                    <th className="px-2.5 py-2 text-right font-bold border-l border-white/15 whitespace-nowrap">
                      Tiêu chuẩn
                      <div className="text-[10px] font-normal text-amber-200">(Ko nền trắng)</div>
                    </th>
                    <th className="px-2.5 py-2 text-right font-bold border-l border-white/15 whitespace-nowrap">
                      Phủ ≤20%
                      <div className="text-[10px] font-normal text-emerald-200">(-400 đ)</div>
                    </th>
                    <th className="px-2.5 py-2 text-right font-bold border-l border-white/15 whitespace-nowrap">
                      Phủ 20–50%
                      <div className="text-[10px] font-normal text-emerald-200">(-200 đ)</div>
                    </th>
                    <th className="px-2.5 py-2 text-right font-bold border-l border-white/15 whitespace-nowrap">
                      Đen 50–90%
                      <div className="text-[10px] font-normal text-emerald-200">(-100 đ)</div>
                    </th>
                    <th className="px-2.5 py-2 text-right font-bold border-l border-white/15 whitespace-nowrap">
                      Đen &gt;90%
                      <div className="text-[10px] font-normal text-emerald-200">(-200 đ)</div>
                    </th>
                    <th className="px-2.5 py-2 text-right font-bold border-l border-white/15 whitespace-nowrap">
                      Hồng/Tím ≤50%
                      <div className="text-[10px] font-normal text-rose-200">(+100 đ)</div>
                    </th>
                    <th className="px-2.5 py-2 text-right font-bold border-l border-white/15 whitespace-nowrap">
                      Hồng/Tím &gt;50%
                      <div className="text-[10px] font-normal text-rose-200">(+200 đ)</div>
                    </th>
                    <th className="px-2.5 py-2 text-center font-bold border-l border-white/15 whitespace-nowrap">
                      Mỗi +10% phủ
                      <div className="text-[10px] font-normal text-amber-200">(+100 đ/m²)</div>
                    </th>
                    <th className="px-2.5 py-2 text-center font-bold border-l border-white/15 whitespace-nowrap">
                      Phụ phí
                      <div className="text-[10px] font-normal text-blue-200">(+50 đ/m²)</div>
                    </th>
                    <th className="px-2.5 py-2 text-right font-bold border-l border-white/15 whitespace-nowrap">
                      Tiêu chuẩn 18µm
                      <div className="text-[10px] font-normal text-blue-200">(=15µm +150)</div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {oppRows.map((row) => (
                    <tr key={row.label} className="even:bg-slate-50/70 hover:bg-blue-50/60 transition">
                      <td className={`px-2.5 ${cellPy} text-center text-xs font-bold text-slate-500`}>
                        {row.stt}
                      </td>
                      <td className={`px-3 ${cellPy} font-bold text-slate-900 whitespace-nowrap`}>
                        <div className="flex items-center justify-between gap-2">
                          <span>{row.label}</span>
                          {row.std && (
                            <button
                              type="button"
                              onClick={() => onOpenHistory(row.std!)}
                              className="p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-100/70 transition cursor-pointer shrink-0"
                              title="Biểu đồ lịch sử giá tiêu chuẩn"
                            >
                              <LineChartIcon className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      {renderOppPriceCell(row.std, 'Tiêu chuẩn 15µm', 'bg-[#FFF9E6]', 'text-slate-900')}
                      {renderOppPriceCell(row.cov20, 'Phủ ≤20%', 'bg-emerald-50/50', 'text-emerald-900')}
                      {renderOppPriceCell(row.cov50, 'Phủ 20–50%', 'bg-emerald-50/50', 'text-emerald-900')}
                      {renderOppPriceCell(row.blk50, 'Đen 50–90%', 'bg-slate-50', 'text-slate-800')}
                      {renderOppPriceCell(row.blk90, 'Đen >90%', 'bg-slate-50', 'text-slate-800')}
                      {renderOppPriceCell(row.pinkLe50, 'Hồng/Tím ≤50%', 'bg-rose-50/50', 'text-rose-900')}
                      {renderOppPriceCell(row.pinkGt50, 'Hồng/Tím >50%', 'bg-rose-50/50', 'text-rose-900')}
                      <td className={`px-2.5 ${cellPy} text-center text-xs font-semibold text-amber-900 border-l border-slate-200/70 bg-amber-50/40 whitespace-nowrap`}>
                        +100 – 1.000
                      </td>
                      <td className={`px-2.5 ${cellPy} text-center font-mono text-xs font-bold text-indigo-800 border-l border-slate-200/70 bg-indigo-50/40 whitespace-nowrap`}>
                        +50
                      </td>
                      {renderOppPriceCell(row.std, 'Màng 18µm tiêu chuẩn', 'bg-blue-50/60', 'text-blue-900', true)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Quick Surcharge Summary Chips */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200/90 flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-amber-950">Mực ánh Kim / ánh Bạc (金色/银色)</div>
                <div className="text-amber-900/90 mt-0.5">Mỗi +10% diện tích phủ mực: <strong>+100 đ/m²</strong> (tối đa +1.000 đ/m²)</div>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200/90 flex items-start gap-2">
              <Layers className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-blue-950">In nền trắng nhiều (打白底)</div>
                <div className="text-blue-900/90 mt-0.5">Túi ghép màng VKD / yêu cầu nền trắng: <strong>+180 đ/m²</strong></div>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 flex items-start gap-2">
              <Info className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-slate-900">Màng khách cấp & Màng mờ / 18µm</div>
                <div className="text-slate-700 mt-0.5">Hao tổn màng KH cấp: <strong>1%</strong> · Màng mờ <strong>+50 đ</strong> · Màng 18µm <strong>+150 đ</strong></div>
              </div>
            </div>
          </div>

          {/* Full Notes Card */}
          {oppRuleNotes.length > 0 && (
            <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50/70">
              <div className="bg-[#D9E1F2] text-[#1F3864] px-4 py-2 text-xs font-bold uppercase flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5" />
                Chú ý & Quy định áp dụng chi tiết (注意)
              </div>
              <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-800 leading-relaxed">
                {oppRuleNotes.map((n, i) => (
                  <div key={n.id ?? i} className="p-2.5 rounded-lg bg-white border border-slate-200/80">
                    • {n.note_text}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
