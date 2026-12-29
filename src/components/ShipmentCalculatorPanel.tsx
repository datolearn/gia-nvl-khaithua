import React, { useEffect, useMemo, useState } from 'react';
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
import {
  buildFeesFromItems,
  calculateShipment,
  docsFeeFromItems,
  type ShipmentMode,
} from '@/lib/shipmentCalc';

interface ShipmentCalculatorPanelProps {
  items: PriceItem[];
  copyContext: CopyContext;
}

const QUICK_CBM = [1, 2, 3, 5, 7, 10, 15, 20];
const QUICK_GW = [50, 100, 200, 300, 500, 1000, 1500];

const selectAllOnFocus = (e: React.FocusEvent<HTMLInputElement>) => {
  e.currentTarget.select();
};

export const ShipmentCalculatorPanel: React.FC<ShipmentCalculatorPanelProps> = ({ items, copyContext }) => {
  const [mode, setMode] = useState<ShipmentMode>('LCL');
  const [cbmStr, setCbmStr] = useState('5');
  const [gwStr, setGwStr] = useState('500');
  const [fxRateStr, setFxRateStr] = useState('26500');
  const [includeDocsFee, setIncludeDocsFee] = useState(true);
  const defaultDocsFee = useMemo(() => docsFeeFromItems(items), [items]);
  const [docsFeeStr, setDocsFeeStr] = useState(() => docsFeeFromItems(items));
  const [docsFeeEdited, setDocsFeeEdited] = useState(false);
  const [truckingVndStr, setTruckingVndStr] = useState('');
  const [extraUsdStr, setExtraUsdStr] = useState('');
  const [disabledIds, setDisabledIds] = useState<Record<string, boolean>>({});
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [copied, setCopied] = useState(false);

  // Keep docs fee synced when items finish loading or when switching price versions,
  // unless the user manually typed a custom amount.
  useEffect(() => {
    if (!docsFeeEdited) {
      setDocsFeeStr(defaultDocsFee);
    }
  }, [defaultDocsFee, docsFeeEdited]);

  const { fees, missing } = useMemo(() => buildFeesFromItems(items, mode), [items, mode]);

  const toggleFee = (id: string) => {
    setDisabledIds((prev) => ({ ...prev, [`${mode}:${id}`]: !prev[`${mode}:${id}`] }));
  };

  const calc = useMemo(
    () =>
      calculateShipment({
        mode,
        fees,
        cbmStr,
        gwStr,
        fxRateStr,
        includeDocsFee,
        docsFeeStr,
        truckingVndStr,
        extraUsdStr,
        disabledIds,
      }),
    [mode, fees, cbmStr, gwStr, fxRateStr, includeDocsFee, docsFeeStr, truckingVndStr, extraUsdStr, disabledIds]
  );

  const handleReset = () => {
    setCbmStr('5');
    setGwStr('500');
    setFxRateStr('26500');
    setIncludeDocsFee(true);
    setDocsFeeEdited(false);
    setDocsFeeStr(defaultDocsFee);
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
                  <label className="block text-[12px] font-bold text-indigo-800 mb-1">
                    Số khối (CBM)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={cbmStr}
                    onFocus={selectAllOnFocus}
                    onChange={(e) => setCbmStr(e.target.value)}
                    placeholder="5"
                    className="w-full px-3 py-2 text-sm font-mono font-bold bg-indigo-50 border border-indigo-300 text-indigo-950 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[12px] font-bold text-indigo-800 mb-1">
                    Trọng lượng GW (kg)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={gwStr}
                    onFocus={selectAllOnFocus}
                    onChange={(e) => setGwStr(e.target.value)}
                    placeholder="500"
                    className="w-full px-3 py-2 text-sm font-mono font-bold bg-indigo-50 border border-indigo-300 text-indigo-950 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
              )}

              <div>
                <label className="block text-[12px] font-bold text-slate-600 mb-1">
                  Tỷ giá (đ/USD)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={fxRateStr}
                  onFocus={selectAllOnFocus}
                  onChange={(e) => setFxRateStr(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label className="block text-[12px] font-bold text-slate-600 mb-1">
                  Phí xe {mode === 'LCL' ? 'Hải Phòng' : 'Nội Bài'} (VND)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={truckingVndStr}
                  onFocus={selectAllOnFocus}
                  onChange={(e) => setTruckingVndStr(e.target.value)}
                  placeholder="Theo Thu Mua"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label className="block text-[12px] font-bold text-slate-600 mb-1">
                  Phát sinh khác (USD)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={extraUsdStr}
                  onFocus={selectAllOnFocus}
                  onChange={(e) => setExtraUsdStr(e.target.value)}
                  placeholder="VD: kiểm hóa"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-indigo-600"
                />
              </div>
            </div>

            {/* Quick preset buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-semibold text-slate-400 mr-0.5">
                {mode === 'LCL' ? 'Chọn nhanh CBM:' : 'Chọn nhanh GW (kg):'}
              </span>
              {(mode === 'LCL' ? QUICK_CBM : QUICK_GW).map((val) => {
                const isActive = mode === 'LCL' ? Number(cbmStr) === val : Number(gwStr) === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => (mode === 'LCL' ? setCbmStr(String(val)) : setGwStr(String(val)))}
                    className={`px-2 py-0.5 rounded-md text-[12px] font-semibold transition cursor-pointer ${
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
                type="text"
                inputMode="numeric"
                disabled={!includeDocsFee}
                value={docsFeeStr}
                onFocus={selectAllOnFocus}
                onChange={(e) => {
                  setDocsFeeEdited(true);
                  setDocsFeeStr(e.target.value);
                }}
                placeholder="500000"
                className="w-28 px-2 py-1 text-xs font-mono font-semibold bg-slate-50 border border-slate-300 rounded-lg disabled:opacity-50"
              />
              <span className="text-slate-400">VND</span>
              {mode === 'AIR' && (
                <span className="ml-auto text-[12px] text-slate-500">
                  Quy đổi tấn: <strong>{calc.tons.toFixed(3)} TON</strong>
                </span>
              )}
            </div>
          </div>

          {/* Right Total Card */}
          <div className="lg:col-span-5 bg-slate-50 rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between gap-2.5">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                <div className="text-[12px] text-slate-500">Phí cố định (USD)</div>
                <div className="font-mono font-bold text-slate-900 text-sm">
                  ${calc.fixedUsd.toFixed(2)}
                </div>
              </div>
              <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                <div className="text-[12px] text-slate-500">
                  Biến đổi ({mode === 'LCL' ? `${calc.cbm} CBM` : `${calc.gw} kg`})
                </div>
                <div className="font-mono font-bold text-indigo-700 text-sm">
                  ${calc.variableUsd.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="bg-indigo-100/90 border-2 border-indigo-400 rounded-xl px-3.5 py-3 flex items-center justify-between gap-2 shadow-2xs">
              <div>
                <div className="text-[12px] font-bold text-indigo-950 uppercase tracking-wide">
                  Tổng tạm tính ({mode})
                </div>
                <div className="text-[12px] text-indigo-900 mt-0.5">
                  USD: <strong>${calc.totalUsd.toFixed(2)}</strong>
                  {calc.localVnd > 0 ? ` + ${formatMoney(calc.localVnd)}đ nội địa` : ''}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-2xl font-extrabold font-mono text-indigo-950 leading-none tabular-nums">
                  {formatMoney(Math.round(calc.grandTotalVnd))}
                  <span className="text-xs font-bold ml-1">đ</span>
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

        {/* Collapsible Line-by-line Fee Breakdown (collapsed by default so reference price list stays visible) */}
        <div className="border-t border-slate-100 pt-2">
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer"
          >
            <span>
              Đang áp {calc.lines.filter((l) => l.enabled).length}/{calc.lines.length} khoản phí USD —{' '}
              {showBreakdown ? 'thu gọn bảng chi tiết' : 'bấm để xem & tích chọn từng khoản'}
            </span>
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
