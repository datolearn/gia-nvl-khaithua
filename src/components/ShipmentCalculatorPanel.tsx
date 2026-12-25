import React, { useMemo, useState } from 'react';
import {
  Ship,
  Plane,
  Copy,
  Check,
  RotateCcw,
  Calculator,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { PriceItem } from '@/types';
import { formatMoney } from '@/lib/text';
import { stampCopy, type CopyContext } from '@/lib/priceText';
import { parseAmount } from '@/lib/numberInput';

interface ShipmentCalculatorPanelProps {
  items: PriceItem[];
  copyContext: CopyContext;
}

interface FeeDef {
  id: string;
  label: string;
  basis: 'fixed' | 'per_cbm' | 'per_gw' | 'per_ton';
  unitText: string;
  optional?: boolean;
  defaultEnabled: boolean;
}

interface FeeLine extends FeeDef {
  rate: number;
}

const LCL_FEES: FeeDef[] = [
  { id: 'bill', label: 'AWB / Bill fee (phí bill)', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'ams', label: 'AMS / ENS / ACI', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'thc', label: 'THC (Phí dịch vụ hàng hóa cảng)', basis: 'per_cbm', unitText: 'per CBM', defaultEnabled: true },
  { id: 'cfs', label: 'CFS (Phí kho hàng lẻ)', basis: 'per_cbm', unitText: 'per CBM', defaultEnabled: true },
  { id: 'handling', label: 'Handling fee (phí xử lý)', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'data', label: 'Data transmission fee', basis: 'fixed', unitText: 'per shipment', defaultEnabled: true },
  { id: 'vgm', label: 'VGM SOLAS administration fee', basis: 'fixed', unitText: 'per shipment', defaultEnabled: true },
  { id: 'telex', label: 'Telex release (if any)', basis: 'fixed', unitText: 'per Hawb', optional: true, defaultEnabled: true },
];

const AIR_FEES: FeeDef[] = [
  { id: 'awb', label: 'AWB fee (phí bill)', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'ams', label: 'AMS / ENS / ACI', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'xray', label: 'Terminal X-ray fee (phí soi chiếu)', basis: 'per_gw', unitText: 'per GW (kg)', defaultEnabled: true },
  { id: 'terminal', label: 'Terminal Cargo service fee', basis: 'per_gw', unitText: 'per GW (kg)', defaultEnabled: true },
  { id: 'handling', label: 'Handling fee (phí xử lý)', basis: 'per_gw', unitText: 'per GW (kg)', defaultEnabled: true },
  { id: 'liquidation', label: 'Thanh lý tờ khai (Liquidation)', basis: 'per_ton', unitText: 'per TON', defaultEnabled: true },
  { id: 'customs', label: 'Thủ tục hải quan xuất khẩu (if any)', basis: 'fixed', unitText: 'per shipment', optional: true, defaultEnabled: true },
];

const QUICK_CBM = [1, 2, 3, 5, 7, 10, 15, 20];
const QUICK_GW = [50, 100, 200, 300, 500, 1000, 1500];

function parsePositive(val: string): number {
  const n = Number(val.replace(/,/g, '.').trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Money and kg fields: "1.500.000" and "26.500" use thousand separators. */
function parseMoney(val: string): number {
  return parseAmount(val) ?? 0;
}

/**
 * Rates come only from the synced `chi_phi_xnk` price list. A fee that is not in the list
 * is reported in `missing` instead of being left out of the total unnoticed.
 */
function buildFeesFromItems(items: PriceItem[], group: 'LCL' | 'AIR'): { fees: FeeLine[]; missing: string[] } {
  const matching = items.filter((i) => i.sub_group.toUpperCase().includes(group) && i.currency === 'USD' && i.sell_price !== null);
  const fees: FeeLine[] = [];
  const missing: string[] = [];

  for (const def of group === 'LCL' ? LCL_FEES : AIR_FEES) {
    const found = matching.find((it) => {
      const n = it.item_name.toLowerCase();
      if (def.id === 'bill' || def.id === 'awb') return n.includes('awb') || n.includes('phí bill');
      if (def.id === 'ams') return n.includes('ams');
      if (def.id === 'thc') return n.includes('thc');
      if (def.id === 'cfs') return n.includes('cfs');
      if (def.id === 'xray') return n.includes('x-ray') || n.includes('soi chiếu');
      if (def.id === 'terminal') return n.includes('terminal cargo');
      if (def.id === 'handling') return n.includes('handling');
      if (def.id === 'data') return n.includes('data transmission');
      if (def.id === 'vgm') return n.includes('vgm');
      if (def.id === 'telex') return n.includes('telex');
      if (def.id === 'liquidation') return n.includes('liquidation') || n.includes('thanh lý');
      if (def.id === 'customs') return n.includes('customs clearance') || n.includes('hải quan');
      return false;
    });
    if (found) fees.push({ ...def, rate: Number(found.sell_price) });
    else missing.push(def.label);
  }
  return { fees, missing };
}

/** The document fee is written in the note of its row, e.g. "Tạm tính 500,000 vnd". */
function docsFeeFromItems(items: PriceItem[]): string {
  const row = items.find((i) => i.item_name.toLowerCase().includes('chứng từ'));
  const amount = parseAmount(row?.note.match(/([\d.,]+)\s*vnd/i)?.[1] ?? '');
  return amount ? String(amount) : '';
}

export const ShipmentCalculatorPanel: React.FC<ShipmentCalculatorPanelProps> = ({ items, copyContext }) => {
  const [mode, setMode] = useState<'LCL' | 'AIR'>('LCL');
  const [cbmStr, setCbmStr] = useState('5');
  const [gwStr, setGwStr] = useState('500');
  const [fxRateStr, setFxRateStr] = useState('26500');
  const [includeDocsFee, setIncludeDocsFee] = useState(true);
  const [docsFeeStr, setDocsFeeStr] = useState(() => docsFeeFromItems(items));
  const [truckingVndStr, setTruckingVndStr] = useState('');
  const [extraUsdStr, setExtraUsdStr] = useState('');
  const [disabledIds, setDisabledIds] = useState<Record<string, boolean>>({});
  const [showBreakdown, setShowBreakdown] = useState(true);
  const [copied, setCopied] = useState(false);

  const { fees, missing } = useMemo(() => buildFeesFromItems(items, mode), [items, mode]);

  const toggleFee = (id: string) => {
    setDisabledIds((prev) => ({ ...prev, [`${mode}:${id}`]: !prev[`${mode}:${id}`] }));
  };

  const calc = useMemo(() => {
    const cbm = parsePositive(cbmStr);
    const gw = parseMoney(gwStr);
    const tons = gw / 1000;
    const fxRate = parseMoney(fxRateStr) || 26500;
    const docsVnd = includeDocsFee ? parseMoney(docsFeeStr) : 0;
    const truckingVnd = parseMoney(truckingVndStr);
    const extraUsd = parseMoney(extraUsdStr);

    let fixedUsd = 0;
    let variableUsd = 0;

    const lines = fees.map((f) => {
      const enabled = !disabledIds[`${mode}:${f.id}`];
      let amount = 0;
      let qtyDesc = 'Cố định';
      if (f.basis === 'fixed') {
        amount = f.rate;
      } else if (f.basis === 'per_cbm') {
        amount = f.rate * cbm;
        qtyDesc = `${formatMoney(f.rate, 'USD', 2)} × ${cbm} CBM`;
      } else if (f.basis === 'per_gw') {
        amount = f.rate * gw;
        qtyDesc = `${formatMoney(f.rate, 'USD', 2)} × ${gw} kg`;
      } else if (f.basis === 'per_ton') {
        amount = f.rate * tons;
        qtyDesc = `${formatMoney(f.rate, 'USD', 2)} × ${tons.toFixed(3)} tấn`;
      }

      if (enabled) {
        if (f.basis === 'fixed') fixedUsd += amount;
        else variableUsd += amount;
      }

      return { ...f, enabled, amount, qtyDesc };
    });

    const totalUsd = fixedUsd + variableUsd + extraUsd;
    const usdInVnd = totalUsd * fxRate;
    const localVnd = docsVnd + truckingVnd;
    const grandTotalVnd = usdInVnd + localVnd;

    return {
      cbm,
      gw,
      tons,
      fxRate,
      docsVnd,
      truckingVnd,
      extraUsd,
      fixedUsd,
      variableUsd,
      totalUsd,
      usdInVnd,
      localVnd,
      grandTotalVnd,
      lines,
    };
  }, [mode, fees, cbmStr, gwStr, fxRateStr, includeDocsFee, docsFeeStr, truckingVndStr, extraUsdStr, disabledIds]);

  const handleReset = () => {
    setCbmStr('5');
    setGwStr('500');
    setFxRateStr('26500');
    setIncludeDocsFee(true);
    setDocsFeeStr(docsFeeFromItems(items));
    setTruckingVndStr('');
    setExtraUsdStr('');
    setDisabledIds({});
  };

  const handleCopy = async () => {
    const qtyLabel = mode === 'LCL' ? `${calc.cbm} CBM` : `GW ${calc.gw} kg (${calc.tons.toFixed(3)} tấn)`;
    const summary = [
      `Chi phí xuất hàng ${mode} (${qtyLabel})`,
      `Cố định: $${calc.fixedUsd.toFixed(2)}`,
      `Biến đổi (${mode === 'LCL' ? 'THC+CFS' : 'Soi chiếu+Cảng+XL+TLTK'}): $${calc.variableUsd.toFixed(2)}`,
      calc.extraUsd > 0 ? `Phát sinh khác: $${calc.extraUsd.toFixed(2)}` : null,
      `Tổng USD: $${calc.totalUsd.toFixed(2)} (~${formatMoney(Math.round(calc.usdInVnd))} đ @ ${formatMoney(calc.fxRate)})`,
      calc.localVnd > 0 ? `Nội địa VND (chứng từ/xe): ${formatMoney(Math.round(calc.localVnd))} đ` : null,
      `TỔNG TẠM TÍNH: ${formatMoney(Math.round(calc.grandTotalVnd))} VND`,
    ]
      .filter(Boolean)
      .join(' | ');
    const text = stampCopy(summary, copyContext);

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
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="mx-4 mt-3 bg-white rounded-2xl border border-indigo-200 shadow-xs overflow-hidden shrink-0">
      {/* Header */}
      <div className="px-4 py-2.5 bg-gradient-to-r from-indigo-800 to-blue-700 text-white flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center">
            <Calculator className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-[15px] font-bold leading-tight">
              Công cụ Tính chi phí LCL & Air Shipment
            </h3>
            <p className="text-xs text-blue-100/95">
              Đơn giá cố định tự lấy từ bảng giá — chỉ cần nhập {mode === 'LCL' ? 'số khối (CBM)' : 'trọng lượng (GW kg)'} để ra tổng chi phí ngay
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex bg-white/15 rounded-lg p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setMode('LCL')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md transition cursor-pointer ${
                mode === 'LCL' ? 'bg-white text-indigo-800 shadow-2xs' : 'text-blue-100 hover:text-white'
              }`}
            >
              <Ship className="w-3.5 h-3.5" /> LCL (Biển)
            </button>
            <button
              type="button"
              onClick={() => setMode('AIR')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md transition cursor-pointer ${
                mode === 'AIR' ? 'bg-white text-indigo-800 shadow-2xs' : 'text-blue-100 hover:text-white'
              }`}
            >
              <Plane className="w-3.5 h-3.5" /> AIR (Hàng không)
            </button>
          </div>
          <button
            type="button"
            onClick={handleReset}
            title="Đặt lại mặc định"
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-4 space-y-3">
        {missing.length > 0 && (
          <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900">
            <strong>Tổng chưa gồm các phí không có trong bảng giá:</strong> {missing.join(', ')}
          </div>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left Inputs */}
          <div className="lg:col-span-7 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {mode === 'LCL' ? (
                <div>
                  <label className="block text-[11px] font-bold text-indigo-800 mb-1">
                    Số khối (CBM)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={cbmStr}
                    onChange={(e) => setCbmStr(e.target.value)}
                    placeholder="5"
                    className="w-full px-3 py-2 text-sm font-mono font-bold bg-indigo-50 border border-indigo-300 text-indigo-950 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-bold text-indigo-800 mb-1">
                    Trọng lượng GW (kg)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={gwStr}
                    onChange={(e) => setGwStr(e.target.value)}
                    placeholder="500"
                    className="w-full px-3 py-2 text-sm font-mono font-bold bg-indigo-50 border border-indigo-300 text-indigo-950 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Tỷ giá (đ/USD)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={fxRateStr}
                  onChange={(e) => setFxRateStr(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Phí xe {mode === 'LCL' ? 'Hải Phòng' : 'Nội Bài'} (VND)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={truckingVndStr}
                  onChange={(e) => setTruckingVndStr(e.target.value)}
                  placeholder="Theo Thu Mua"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Phát sinh khác (USD)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={extraUsdStr}
                  onChange={(e) => setExtraUsdStr(e.target.value)}
                  placeholder="VD: kiểm hóa"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-indigo-600"
                />
              </div>
            </div>

            {/* Quick preset buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400 mr-0.5">
                {mode === 'LCL' ? 'Chọn nhanh CBM:' : 'Chọn nhanh GW (kg):'}
              </span>
              {(mode === 'LCL' ? QUICK_CBM : QUICK_GW).map((val) => {
                const isActive = mode === 'LCL' ? Number(cbmStr) === val : Number(gwStr) === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => (mode === 'LCL' ? setCbmStr(String(val)) : setGwStr(String(val)))}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                      isActive
                        ? 'bg-indigo-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                    }`}
                  >
                    {val} {mode === 'LCL' ? 'm³' : 'kg'}
                  </button>
                );
              })}
            </div>

            {/* Local VND Docs Fee toggle */}
            <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-slate-100 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={includeDocsFee}
                  onChange={(e) => setIncludeDocsFee(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>Gồm phí làm chứng từ:</span>
              </label>
              <input
                type="number"
                disabled={!includeDocsFee}
                value={docsFeeStr}
                onChange={(e) => setDocsFeeStr(e.target.value)}
                className="w-28 px-2 py-1 text-xs font-mono font-semibold bg-slate-50 border border-slate-300 rounded-lg disabled:opacity-50"
              />
              <span className="text-slate-400">VND</span>
              {mode === 'AIR' && (
                <span className="ml-auto text-[11px] text-slate-500">
                  Quy đổi tấn: <strong>{calc.tons.toFixed(3)} TON</strong>
                </span>
              )}
            </div>
          </div>

          {/* Right Total Card */}
          <div className="lg:col-span-5 bg-slate-50 rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between gap-2.5">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                <div className="text-[10.5px] text-slate-500">Phí cố định (USD)</div>
                <div className="font-mono font-bold text-slate-900 text-sm">
                  ${calc.fixedUsd.toFixed(2)}
                </div>
              </div>
              <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                <div className="text-[10.5px] text-slate-500">
                  Biến đổi ({mode === 'LCL' ? `${calc.cbm} CBM` : `${calc.gw} kg`})
                </div>
                <div className="font-mono font-bold text-indigo-700 text-sm">
                  ${calc.variableUsd.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div>
                <div className="text-[10.5px] font-semibold text-indigo-900 uppercase tracking-wide">
                  Tổng tạm tính ({mode})
                </div>
                <div className="text-[11px] text-indigo-800/80">
                  USD: <strong>${calc.totalUsd.toFixed(2)}</strong>
                  {calc.localVnd > 0 ? ` + ${formatMoney(calc.localVnd)}đ nội địa` : ''}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xl font-extrabold font-mono text-indigo-950 leading-none">
                  {formatMoney(Math.round(calc.grandTotalVnd))}
                  <span className="text-xs font-semibold ml-1">đ</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold transition cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                  Đã copy chi phí {mode}!
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy bảng tổng hợp {mode} (Zalo / Email)
                </>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Line-by-line Fee Breakdown (check/uncheck optional fees) */}
        <div className="border-t border-slate-100 pt-2">
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-indigo-700 cursor-pointer"
          >
            Chi tiết từng khoản phí cố định & biến đổi ({calc.lines.length} mục USD — bấm tích chọn/bỏ chọn)
            {showBreakdown ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showBreakdown && (
            <div className="mt-2 border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-[13.5px]">
                <thead className="bg-slate-100 text-slate-700 border-b border-slate-200 text-xs">
                  <tr>
                    <th className="px-3 py-1.5 w-8 text-center">Áp</th>
                    <th className="px-3 py-1.5 text-left">Hạng mục chi phí</th>
                    <th className="px-3 py-1.5 text-right">Đơn giá</th>
                    <th className="px-3 py-1.5 text-left">Cách tính</th>
                    <th className="px-3 py-1.5 text-right">Thành tiền (USD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calc.lines.map((line) => (
                    <tr
                      key={line.id}
                      className={line.enabled ? 'hover:bg-slate-50' : 'opacity-45 bg-slate-50/50 line-through'}
                    >
                      <td className="px-3 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={line.enabled}
                          onChange={() => toggleFee(line.id)}
                          className="rounded border-slate-300 text-indigo-600 cursor-pointer"
                        />
                      </td>
                      <td className="px-3 py-1.5 font-medium text-slate-800">{line.label}</td>
                      <td className="px-3 py-1.5 text-right font-mono text-slate-600">
                        ${formatMoney(line.rate, 'USD', line.rate < 1 ? 2 : 0)}
                      </td>
                      <td className="px-3 py-1.5 text-slate-500">{line.qtyDesc}</td>
                      <td className="px-3 py-1.5 text-right font-mono font-bold text-indigo-800">
                        ${line.amount.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
