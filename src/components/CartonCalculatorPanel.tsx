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
} from 'lucide-react';
import { formatMoney } from '@/lib/text';

export interface CartonPresetInput {
  widthM: number;
  lengthM: number;
  heightM: number;
  pcs: number;
  pricePerM2?: number;
}

interface CartonCalculatorPanelProps {
  defaultPricePerM2?: number;
  externalPreset?: CartonPresetInput | null;
}

interface LaborTier {
  label: string;
  maxPcs: number;
  formulaDesc: string;
  cost: number; // already includes ×2×1.1
}

// Exact tiers derived from Bảng tính thùng carton 2.12.26.xlsx (sheet "5 lớp ", column K)
const LABOR_TIERS: LaborTier[] = [
  { label: '≤ 25 pc/thùng', maxPcs: 25, formulaDesc: '695 × 2 × 1.1', cost: 695 * 2 * 1.1 },
  { label: '26 – 50 pc/thùng', maxPcs: 50, formulaDesc: '843 × 2 × 1.1', cost: 843 * 2 * 1.1 },
  { label: '51 – 80 pc/thùng', maxPcs: 80, formulaDesc: '1.400 × 2 × 1.1', cost: 1400 * 2 * 1.1 },
  { label: '81 – 150 pc/thùng', maxPcs: 150, formulaDesc: '1.477 × 2 × 1.1', cost: 1477 * 2 * 1.1 },
  { label: '151 – 200 pc/thùng', maxPcs: 200, formulaDesc: '1.643 × 2 × 1.1', cost: 1643 * 2 * 1.1 },
  { label: '201 – 240 pc/thùng', maxPcs: 240, formulaDesc: '1.643 × 1.5 × 2 × 1.1', cost: 1643 * 1.5 * 2 * 1.1 },
  { label: '241 – 360 pc/thùng', maxPcs: 360, formulaDesc: '1.643 × 2 × 2 × 1.1', cost: 1643 * 2 * 2 * 1.1 },
  { label: '> 360 pc/thùng', maxPcs: Infinity, formulaDesc: '1.643 × 3 × 2 × 1.1', cost: 1643 * 3 * 2 * 1.1 },
];

const QUICK_PCS = [12, 25, 50, 80, 100, 150, 200, 240, 360, 500];

function getLaborTier(pcs: number): LaborTier {
  for (const tier of LABOR_TIERS) {
    if (pcs <= tier.maxPcs) return tier;
  }
  return LABOR_TIERS[LABOR_TIERS.length - 1];
}

function parseInputNum(val: string): number | null {
  const cleaned = val.replace(',', '.').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export const CartonCalculatorPanel: React.FC<CartonCalculatorPanelProps> = ({
  defaultPricePerM2 = 12000,
  externalPreset,
}) => {
  const [unitMode, setUnitMode] = useState<'m' | 'cm'>('m');
  const [widthStr, setWidthStr] = useState('0.40');
  const [lengthStr, setLengthStr] = useState('0.46');
  const [heightStr, setHeightStr] = useState('0.18');
  const [pcsStr, setPcsStr] = useState('50');

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [pricePerM2Str, setPricePerM2Str] = useState(String(defaultPricePerM2));
  const [vatPctStr, setVatPctStr] = useState('10');
  const [tapeFeeStr, setTapeFeeStr] = useState('10');
  const [manualLaborStr, setManualLaborStr] = useState('');
  const [copied, setCopied] = useState(false);

  // Sync when defaultPricePerM2 updates from loaded Supabase data
  React.useEffect(() => {
    if (defaultPricePerM2 > 0) {
      setPricePerM2Str(String(defaultPricePerM2));
    }
  }, [defaultPricePerM2]);

  const unitModeRef = React.useRef(unitMode);
  unitModeRef.current = unitMode;

  // Sync only when user clicks a preset row in the reference table below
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
    const pricePerM2 = parseInputNum(pricePerM2Str) ?? defaultPricePerM2;
    const vatPct = Number(vatPctStr.replace(',', '.')) || 0;
    const tapeFee = Number(tapeFeeStr.replace(',', '.')) || 0;
    const manualLabor = parseInputNum(manualLaborStr);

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
    const tier = getLaborTier(pcs);
    const laborFee = manualLabor !== null ? manualLabor : tier.cost;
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
  }, [widthStr, lengthStr, heightStr, pcsStr, unitMode, pricePerM2Str, vatPctStr, tapeFeeStr, manualLaborStr, defaultPricePerM2]);

  const handleReset = () => {
    setUnitMode('m');
    setWidthStr('0.40');
    setLengthStr('0.46');
    setHeightStr('0.18');
    setPcsStr('50');
    setPricePerM2Str(String(defaultPricePerM2));
    setVatPctStr('10');
    setTapeFeeStr('10');
    setManualLaborStr('');
  };

  const handleCopy = async () => {
    if (!result) return;
    const text = [
      `Thùng carton 5 lớp (${result.wM}×${result.lM}×${result.hM} m | ${result.m2.toFixed(3)} m²)`,
      `${result.pcs} pc/thùng`,
      `Vỏ VAT: ${formatMoney(Math.round(result.boxWithVat))}đ`,
      `Công ĐG: ${formatMoney(Math.round(result.laborFee))}đ`,
      `Tổng/thùng: ${formatMoney(Math.round(result.totalBox))}đ`,
      `Tổng/túi (gồm băng dính ${formatMoney(result.tapeFee)}đ): ${formatMoney(Math.round(result.totalPerBag))} đ/túi`,
    ].join(' | ');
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
    <div className="mx-4 mt-3 bg-white rounded-2xl border border-blue-200 shadow-xs overflow-hidden shrink-0">
      {/* Header */}
      <div className="px-4 py-2.5 bg-gradient-to-r from-blue-800 to-indigo-700 text-white flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center">
            <Calculator className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold leading-tight">
              Công cụ Tính giá Thùng Carton 5 lớp
            </h3>
            <p className="text-[10.5px] text-blue-100/90 font-mono">
              m² = ((R + D) × 2 + 0.05) × (R + C) · Tự động tính vỏ VAT, công đóng gói & giá/túi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
              Centimét (cm)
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

      {/* Body: Left Inputs + Right Live Result */}
      <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Inputs */}
        <div className="lg:col-span-7 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Rộng / 宽 ({unitMode})
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={widthStr}
                onChange={(e) => setWidthStr(e.target.value)}
                placeholder={unitMode === 'm' ? '0.40' : '40'}
                className="w-full px-3 py-2 text-sm font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Dài / 长 ({unitMode})
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={lengthStr}
                onChange={(e) => setLengthStr(e.target.value)}
                placeholder={unitMode === 'm' ? '0.46' : '46'}
                className="w-full px-3 py-2 text-sm font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Cao / 高 ({unitMode})
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={heightStr}
                onChange={(e) => setHeightStr(e.target.value)}
                placeholder={unitMode === 'm' ? '0.18' : '18'}
                className="w-full px-3 py-2 text-sm font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-blue-800 mb-1">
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
                className="w-full px-3 py-2 text-sm font-mono font-bold bg-blue-50 border border-blue-300 text-blue-900 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
          </div>

          {result?.looksLikeCmInMeters && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11.5px] text-amber-900">
              <span className="inline-flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                Bạn đang chọn đơn vị <strong>Mét (m)</strong> nhưng số lớn hơn 3. Nếu đang nhập cm, hãy chuyển đơn vị!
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
              Tùy chỉnh đơn giá giấy ({formatMoney(Number(pricePerM2Str) || defaultPricePerM2)} đ/m²), VAT ({vatPctStr}%), băng dính ({tapeFeeStr}đ)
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
                    placeholder={result ? String(Math.round(result.tier.cost)) : 'Tự động'}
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
              <span>Nhập đủ Rộng, Dài, Cao và Số pc/thùng để xem kết quả</span>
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
                  <div className="text-[10.5px] text-slate-500" title={result.tier.formulaDesc}>
                    Phí CN ({result.isManualLabor ? 'tùy chỉnh' : result.tier.label})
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
  );
};
