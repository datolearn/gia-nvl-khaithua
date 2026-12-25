import React, { useMemo, useState } from 'react';
import {
  Box,
  Copy,
  Check,
  RotateCcw,
  Sliders,
  ChevronDown,
  ChevronUp,
  Calculator,
  AlertCircle,
  Layers,
  Users,
} from 'lucide-react';
import { formatMoney } from '@/lib/text';
import { stampCopy, type CopyContext } from '@/lib/priceText';
import { parseAmount } from '@/lib/numberInput';
import { findLaborTier, laborCost, laborFormula, type CartonRates } from '@/lib/cartonRates';

export interface CartonPresetInput {
  widthM: number;
  lengthM: number;
  heightM: number;
  pcs: number;
  pricePerM2?: number;
}

interface CartonCalculatorPanelProps {
  /** null until the rates have been synced once */
  rates: CartonRates | null;
  /** 5-layer price, 0 when unknown */
  defaultPricePerM2: number;
  externalPreset?: CartonPresetInput | null;
  copyContext: CopyContext;
}

const QUICK_PCS = [12, 25, 50, 80, 100, 150, 200, 240, 360, 500];

function parseInputNum(val: string): number | null {
  const cleaned = val.replace(',', '.').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export const CartonCalculatorPanel: React.FC<CartonCalculatorPanelProps> = ({
  rates,
  defaultPricePerM2,
  externalPreset,
  copyContext,
}) => {
  const [layerType, setLayerType] = useState<'3' | '5'>('5');
  const [unitMode, setUnitMode] = useState<'m' | 'cm'>('m');
  const [widthStr, setWidthStr] = useState('0.40');
  const [lengthStr, setLengthStr] = useState('0.46');
  const [heightStr, setHeightStr] = useState('0.18');
  const [pcsStr, setPcsStr] = useState('50');

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [pricePerM2Str, setPricePerM2Str] = useState(defaultPricePerM2 > 0 ? String(defaultPricePerM2) : '');
  const [vatPctStr, setVatPctStr] = useState('10');
  const [tapeFeeStr, setTapeFeeStr] = useState('10');
  const [manualLaborStr, setManualLaborStr] = useState('');
  const [copied, setCopied] = useState(false);

  const layer3Price = rates?.layer3 ?? 0;
  const laborTiers = useMemo(() => rates?.laborTiers ?? [], [rates]);

  const unitModeRef = React.useRef(unitMode);
  unitModeRef.current = unitMode;

  // Keep 5-layer rate synced if Admin updates the Excel sheet later
  React.useEffect(() => {
    const price = layerType === '3' ? layer3Price : defaultPricePerM2;
    if (price > 0) setPricePerM2Str(String(price));
  }, [defaultPricePerM2, layer3Price, layerType]);

  React.useEffect(() => {
    if (!externalPreset) return;
    const mode = unitModeRef.current;
    const factor = mode === 'cm' ? 100 : 1;
    const fmt = (n: number) =>
      mode === 'cm' ? String(Number((n * factor).toFixed(2))) : String(Number(n.toFixed(4)));
    setWidthStr(fmt(externalPreset.widthM));
    setLengthStr(fmt(externalPreset.lengthM));
    setHeightStr(fmt(externalPreset.heightM));
    setPcsStr(String(externalPreset.pcs));
    if (externalPreset.pricePerM2 && externalPreset.pricePerM2 > 0) {
      setPricePerM2Str(String(externalPreset.pricePerM2));
    }
    setManualLaborStr('');
  }, [externalPreset]);

  const selectLayer = (layer: '3' | '5', customPrice?: number) => {
    setLayerType(layer);
    setPricePerM2Str(String(customPrice ?? (layer === '3' ? layer3Price : defaultPricePerM2)));
  };

  const handleUnitToggle = (nextUnit: 'm' | 'cm') => {
    if (nextUnit === unitMode) return;
    const convert = (s: string) => {
      const n = parseInputNum(s);
      if (n === null) return s;
      const converted = nextUnit === 'cm' ? n * 100 : n / 100;
      return String(Number(converted.toFixed(4)));
    };
    setWidthStr(convert(widthStr));
    setLengthStr(convert(lengthStr));
    setHeightStr(convert(heightStr));
    setUnitMode(nextUnit);
  };

  const result = useMemo(() => {
    const rawW = parseInputNum(widthStr);
    const rawL = parseInputNum(lengthStr);
    const rawH = parseInputNum(heightStr);
    const pcs = parseInputNum(pcsStr);
    const pricePerM2 = (parseAmount(pricePerM2Str) || null) ?? (layerType === '3' ? layer3Price : defaultPricePerM2);
    const vatPct = Number(vatPctStr.replace(',', '.')) || 0;
    const tapeFee = parseAmount(tapeFeeStr) ?? 0;
    const manualLabor = parseAmount(manualLaborStr) || null;

    if (rawW === null || rawL === null || rawH === null || pcs === null) {
      return null;
    }

    const div = unitMode === 'cm' ? 100 : 1;
    const wM = rawW / div;
    const lM = rawL / div;
    const hM = rawH / div;

    // Exact Khải Thừa formula: ((R + D) * 2 + 0.05) * (R + C)
    const m2 = ((wM + lM) * 2 + 0.05) * (wM + hM);
    const boxNoVat = m2 * pricePerM2;
    const boxWithVat = boxNoVat * (1 + vatPct / 100);
    const tier = findLaborTier(laborTiers, pcs);
    const laborFee = manualLabor ?? (tier ? laborCost(tier) : null);
    // Never show a total that silently leaves out the paper or labor price
    if (laborFee === null || pricePerM2 <= 0) return null;
    const totalBox = boxWithVat + laborFee;
    const packPerBag = totalBox / pcs;
    const totalPerBag = packPerBag + tapeFee;

    return {
      wM,
      lM,
      hM,
      pcs,
      m2,
      pricePerM2,
      vatPct,
      tapeFee,
      boxNoVat,
      boxWithVat,
      tier,
      isManualLabor: manualLabor !== null,
      laborFee,
      totalBox,
      packPerBag,
      totalPerBag,
      looksLikeCmInMeters: unitMode === 'm' && (rawW > 3 || rawL > 3 || rawH > 3),
    };
  }, [widthStr, lengthStr, heightStr, pcsStr, unitMode, pricePerM2Str, vatPctStr, tapeFeeStr, manualLaborStr, defaultPricePerM2, layer3Price, laborTiers, layerType]);

  const handleReset = () => {
    setLayerType('5');
    setUnitMode('m');
    setWidthStr('0.40');
    setLengthStr('0.46');
    setHeightStr('0.18');
    setPcsStr('50');
    setPricePerM2Str(defaultPricePerM2 > 0 ? String(defaultPricePerM2) : '');
    setVatPctStr('10');
    setTapeFeeStr('10');
    setManualLaborStr('');
  };

  const handleCopy = async () => {
    if (!result) return;
    const summary = [
      `Thùng carton ${layerType} lớp (${result.wM}×${result.lM}×${result.hM} m | ${result.m2.toFixed(3)} m² | ${formatMoney(result.pricePerM2)} đ/m²)`,
      `${result.pcs} pc/thùng`,
      `Vỏ VAT: ${formatMoney(Math.round(result.boxWithVat))}đ`,
      `Công ĐG: ${formatMoney(Math.round(result.laborFee))}đ`,
      `Tổng/thùng: ${formatMoney(Math.round(result.totalBox))}đ`,
      `Tổng/túi (gồm băng dính ${formatMoney(result.tapeFee)}đ): ${formatMoney(Math.round(result.totalPerBag))} đ/túi`,
    ].join(' | ');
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
    <div className="p-4 space-y-4">
      {/* Main Interactive Calculator Card */}
      <div className="bg-white rounded-2xl border border-blue-200 shadow-xs overflow-hidden">
        {/* Header */}
        <div className="px-4 py-2.5 bg-gradient-to-r from-blue-800 to-indigo-700 text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center">
              <Calculator className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-[15px] font-bold leading-tight">
                Tính giá Thùng Carton ({layerType} lớp)
              </h3>
              <p className="text-xs text-blue-100/95">
                m² = ((R + D) × 2 + 0.05) × (R + C) · Đơn giá cố định, chỉ cần nhập size & số pc
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Layer Switcher 3 lớp / 5 lớp */}
            <div className="inline-flex bg-white/15 rounded-lg p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => selectLayer('3')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  layerType === '3' ? 'bg-white text-blue-800 shadow-2xs' : 'text-blue-100 hover:text-white'
                }`}
              >
                3 lớp
              </button>
              <button
                type="button"
                onClick={() => selectLayer('5')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  layerType === '5' ? 'bg-white text-blue-800 shadow-2xs' : 'text-blue-100 hover:text-white'
                }`}
              >
                5 lớp
              </button>
            </div>

            {/* Unit Switcher m / cm */}
            <div className="inline-flex bg-white/15 rounded-lg p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => handleUnitToggle('m')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  unitMode === 'm' ? 'bg-white text-blue-800 shadow-2xs' : 'text-blue-100 hover:text-white'
                }`}
              >
                Mét (m)
              </button>
              <button
                type="button"
                onClick={() => handleUnitToggle('cm')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  unitMode === 'cm' ? 'bg-white text-blue-800 shadow-2xs' : 'text-blue-100 hover:text-white'
                }`}
              >
                cm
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
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Inputs */}
          <div className="lg:col-span-7 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Rộng / 宽 ({unitMode})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={widthStr}
                  onChange={(e) => setWidthStr(e.target.value)}
                  placeholder={unitMode === 'm' ? '0.40' : '40'}
                  className="w-full px-3 py-2.5 text-[15px] font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Dài / 长 ({unitMode})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={lengthStr}
                  onChange={(e) => setLengthStr(e.target.value)}
                  placeholder={unitMode === 'm' ? '0.46' : '46'}
                  className="w-full px-3 py-2.5 text-[15px] font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Cao / 高 ({unitMode})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={heightStr}
                  onChange={(e) => setHeightStr(e.target.value)}
                  placeholder={unitMode === 'm' ? '0.18' : '18'}
                  className="w-full px-3 py-2.5 text-[15px] font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-blue-800 mb-1.5">
                  Số pc / thùng
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={pcsStr}
                  onChange={(e) => {
                    setPcsStr(e.target.value);
                    setManualLaborStr('');
                  }}
                  placeholder="50"
                  className="w-full px-3 py-2.5 text-[15px] font-mono font-bold bg-blue-50 border border-blue-400 text-blue-950 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                />
              </div>
            </div>

            {result?.looksLikeCmInMeters && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11.5px] text-amber-900">
                <span className="inline-flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  Bạn đang chọn đơn vị <strong>Mét (m)</strong> nhưng số lớn hơn 3. Chuyển sang cm nếu nhập theo cm!
                </span>
                <button
                  type="button"
                  onClick={() => handleUnitToggle('cm')}
                  className="px-2 py-0.5 rounded bg-amber-200 hover:bg-amber-300 font-bold text-amber-950 shrink-0 cursor-pointer"
                >
                  Đổi sang cm
                </button>
              </div>
            )}

            {/* Quick pcs selector pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400 mr-0.5">Chọn nhanh pc:</span>
              {QUICK_PCS.map((pc) => (
                <button
                  key={pc}
                  type="button"
                  onClick={() => {
                    setPcsStr(String(pc));
                    setManualLaborStr('');
                  }}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                    Number(pcsStr) === pc
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {pc}
                </button>
              ))}
            </div>

            {/* Collapsible Advanced Parameters */}
            <div className="border-t border-slate-100 pt-2">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-500 hover:text-blue-700 cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5" />
                Tùy chỉnh đơn giá ({formatMoney(Number(pricePerM2Str) || defaultPricePerM2)} đ/m²), VAT ({vatPctStr}%), băng dính ({tapeFeeStr}đ)
                {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showAdvanced && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      Đơn giá giấy (đ/m²)
                    </label>
                    <input
                      type="number"
                      value={pricePerM2Str}
                      onChange={(e) => setPricePerM2Str(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      VAT thùng (%)
                    </label>
                    <input
                      type="number"
                      value={vatPctStr}
                      onChange={(e) => setVatPctStr(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      Băng dính (đ/túi)
                    </label>
                    <input
                      type="number"
                      value={tapeFeeStr}
                      onChange={(e) => setTapeFeeStr(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      Ghi đè phí CN (đ/thùng)
                    </label>
                    <input
                      type="number"
                      value={manualLaborStr}
                      onChange={(e) => setManualLaborStr(e.target.value)}
                      placeholder={result?.tier ? String(Math.round(laborCost(result.tier))) : 'Tự động'}
                      className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Live Result Panel */}
          <div className="lg:col-span-5 bg-slate-50 rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between gap-2.5">
            {!result ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs py-6">
                <Box className="w-7 h-7 mb-1.5 opacity-50" />
                <span className="text-center">
                  {rates
                    ? 'Nhập đủ Rộng, Dài, Cao và Số pc/thùng để xem kết quả'
                    : 'Chưa tải được đơn giá công đóng thùng. Hãy kết nối mạng rồi bấm đồng bộ.'}
                </span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                    <div className="text-[10.5px] text-slate-500">Diện tích carton</div>
                    <div className="font-mono font-bold text-slate-900 text-sm">
                      {result.m2.toFixed(3)} m²
                    </div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                    <div className="text-[10.5px] text-slate-500">Vỏ thùng (chưa VAT)</div>
                    <div className="font-mono font-bold text-slate-800 text-sm">
                      {formatMoney(Math.round(result.boxNoVat))} đ
                    </div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                    <div className="text-[10.5px] text-slate-500">
                      Vỏ thùng (có VAT {result.vatPct}%)
                    </div>
                    <div className="font-mono font-bold text-blue-800 text-sm">
                      {formatMoney(Math.round(result.boxWithVat))} đ
                    </div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                    <div className="text-[10.5px] text-slate-500" title={result.tier ? laborFormula(result.tier) : undefined}>
                      Phí CN ({result.isManualLabor ? 'tùy chỉnh' : result.tier?.label})
                    </div>
                    <div className="font-mono font-bold text-emerald-700 text-sm">
                      {formatMoney(Math.round(result.laborFee))} đ
                    </div>
                  </div>
                </div>

                <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10.5px] font-semibold text-amber-900 uppercase tracking-wide">
                      Tổng chi phí / 1 túi
                    </div>
                    <div className="text-[11px] text-amber-800/80">
                      Tổng/thùng: <strong>{formatMoney(Math.round(result.totalBox))}đ</strong> · Đóng gói:{' '}
                      <strong>{formatMoney(Math.round(result.packPerBag))}đ</strong> + {formatMoney(result.tapeFee)}đ
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-2xl font-extrabold font-mono text-amber-950 leading-none">
                      {formatMoney(Math.round(result.totalPerBag))}
                      <span className="text-xs font-semibold ml-1">đ/túi</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCopy}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold transition cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                      Đã copy kết quả tính giá thùng carton!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy kết quả báo giá (Zalo / Email / Excel)
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Clean 2-Card Reference Section (replaces the old redundant 10-row table!) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Card 1: Giá thùng 3 lớp & 5 lớp */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-700" />
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              1. Giá tham khảo thùng carton (chưa VAT)
            </h4>
          </div>
          <div className="p-3.5 space-y-2.5">
            <button
              type="button"
              onClick={() => selectLayer('3')}
              className={`w-full text-left p-3 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                layerType === '3'
                  ? 'bg-blue-50 border-blue-400 ring-1 ring-blue-200'
                  : 'bg-slate-50/70 border-slate-200 hover:border-blue-300'
              }`}
            >
              <div>
                <div className="text-sm font-bold text-slate-900">Thùng carton 3 lớp</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {rates?.layer3Note}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-extrabold font-mono text-blue-800">
                  {formatMoney(layer3Price || null)}
                </div>
                <div className="text-[10.5px] text-slate-500">đ/m²</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectLayer('5')}
              className={`w-full text-left p-3 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                layerType === '5'
                  ? 'bg-blue-50 border-blue-400 ring-1 ring-blue-200'
                  : 'bg-slate-50/70 border-slate-200 hover:border-blue-300'
              }`}
            >
              <div>
                <div className="text-sm font-bold text-slate-900">Thùng carton 5 lớp</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {rates?.layer5Note}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-extrabold font-mono text-blue-800">
                  {formatMoney(defaultPricePerM2)}
                </div>
                <div className="text-[10.5px] text-slate-500">đ/m²</div>
              </div>
            </button>

            {rates?.supplierNote && (
              <div className="px-3 py-2 rounded-lg bg-amber-50/80 border border-amber-200/80 text-[11px] text-amber-900 leading-relaxed">
                <strong>Mức giá NCC tham khảo thêm:</strong> {rates.supplierNote}
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Phí công nhân đóng gói theo số PC */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-700" />
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                2. Phí công nhân đóng gói theo số PC (áp dụng tăng 5%)
              </h4>
            </div>
            <span className="text-[10.5px] text-slate-500">Tự động tô sáng bậc đang tính</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead className="bg-slate-100 text-slate-700 border-b border-slate-200 text-xs">
                <tr>
                  <th className="px-3.5 py-2 text-left font-semibold">Số PC / hộp</th>
                  <th className="px-3.5 py-2 text-right font-semibold">ĐG CN (+5%)</th>
                  <th className="px-3.5 py-2 text-left font-semibold">Công thức báo giá</th>
                  <th className="px-3.5 py-2 text-right font-semibold">Phí tính vào giá</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {laborTiers.map((tier) => {
                  const isActive = result && !result.isManualLabor && result.tier?.id === tier.id;
                  return (
                    <tr
                      key={tier.id}
                      onClick={() => {
                        setPcsStr(String(tier.samplePcs));
                        setManualLaborStr('');
                      }}
                      title="Bấm để chọn nhanh bậc PC này"
                      className={`transition cursor-pointer ${
                        isActive ? 'bg-emerald-50 font-semibold' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-3.5 py-2 text-slate-900">
                        {isActive && <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-600 mr-1.5" />}
                        {tier.label}
                      </td>
                      <td className="px-3.5 py-2 text-right font-mono text-emerald-700">
                        {formatMoney(tier.workerBase)} đ
                      </td>
                      <td className="px-3.5 py-2 font-mono text-[11px] text-slate-500">
                        {laborFormula(tier)}
                      </td>
                      <td className="px-3.5 py-2 text-right font-mono font-bold text-blue-800">
                        {formatMoney(Math.round(laborCost(tier)))} đ
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Special packing rates from signed sheet */}
          <div className="px-4 py-2.5 bg-slate-50/80 border-t border-slate-200">
            <div className="text-[10.5px] font-bold text-slate-500 uppercase mb-1.5">
              Đơn giá đóng hộp đặc biệt (theo bảng ký duyệt)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11.5px]">
              {(rates?.specialPacking ?? []).map((sp) => (
                <div key={sp.name} className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/80">
                  <span className="text-slate-700 truncate pr-2">
                    {sp.name} <span className="text-slate-400">({sp.qty})</span>
                  </span>
                  <span className="font-mono font-bold text-emerald-700 shrink-0">
                    {formatMoney(sp.worker)} {sp.unit}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
