/**
 * Carton prices and packing labor rates. The numbers live in Supabase (`app_settings`,
 * key `carton_rates`), never in this repo.
 */
export interface LaborTier {
  id: string;
  label: string;
  /** null = no upper limit */
  maxPcs: number | null;
  /** Quantity filled in when the tier is clicked */
  samplePcs: number;
  /** Signed worker price */
  workerBase: number;
  factor: number;
}

export interface CartonRates {
  layer3: number;
  layer5: number;
  layer3Note: string;
  layer5Note: string;
  supplierNote: string;
  laborTiers: LaborTier[];
  specialPacking: Array<{ name: string; qty: string; worker: number; unit: string }>;
}

/** Same formula as the Excel sheet: worker price × factor × 2 × 1.1 */
export function laborCost(tier: LaborTier): number {
  return tier.workerBase * tier.factor * 2 * 1.1;
}

export function laborFormula(tier: LaborTier): string {
  const factor = tier.factor === 1 ? '' : ` × ${tier.factor}`;
  return `${tier.workerBase.toLocaleString('vi-VN')}${factor} × 2 × 1.1`;
}

export function findLaborTier(tiers: LaborTier[], pcs: number): LaborTier | null {
  return tiers.find((t) => t.maxPcs === null || pcs <= t.maxPcs) ?? null;
}

export interface CartonCalcInput {
  rawW: number;
  rawL: number;
  rawH: number;
  unitMode: 'm' | 'cm';
  pcs: number;
  pricePerM2: number;
  vatPct: number;
  tapeFee: number;
  laborTiers: LaborTier[];
  /** Explicit override in VND/box (0 is valid). Pass null to use automatic tier. */
  manualLabor: number | null;
}

export interface CartonCalcResult {
  wM: number;
  lM: number;
  hM: number;
  pcs: number;
  m2: number;
  pricePerM2: number;
  vatPct: number;
  tapeFee: number;
  boxNoVat: number;
  boxWithVat: number;
  tier: LaborTier | null;
  isManualLabor: boolean;
  laborFee: number;
  totalBox: number;
  packPerBag: number;
  totalPerBag: number;
  looksLikeCmInMeters: boolean;
}

/** Exact Khải Thừa carton formula: m² = ((R + D) × 2 + 0.05) × (R + C) */
export function calculateCartonCost(input: CartonCalcInput): CartonCalcResult | null {
  const { rawW, rawL, rawH, unitMode, pcs, pricePerM2, laborTiers, manualLabor } = input;
  if (rawW <= 0 || rawL <= 0 || rawH <= 0 || pcs <= 0 || pricePerM2 <= 0) return null;

  const vatPct = Math.max(0, Number.isFinite(input.vatPct) ? input.vatPct : 0);
  const tapeFee = Math.max(0, Number.isFinite(input.tapeFee) ? input.tapeFee : 0);
  const div = unitMode === 'cm' ? 100 : 1;
  const wM = rawW / div;
  const lM = rawL / div;
  const hM = rawH / div;

  const m2 = ((wM + lM) * 2 + 0.05) * (wM + hM);
  const boxNoVat = m2 * pricePerM2;
  const boxWithVat = boxNoVat * (1 + vatPct / 100);
  const tier = findLaborTier(laborTiers, pcs);
  const validManual = manualLabor !== null && Number.isFinite(manualLabor) && manualLabor >= 0 ? manualLabor : null;
  const laborFee = validManual ?? (tier ? laborCost(tier) : null);
  if (laborFee === null) return null;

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
    isManualLabor: validManual !== null,
    laborFee,
    totalBox,
    packPerBag,
    totalPerBag,
    looksLikeCmInMeters: unitMode === 'm' && (rawW > 3 || rawL > 3 || rawH > 3),
  };
}
