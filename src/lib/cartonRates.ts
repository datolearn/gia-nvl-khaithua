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
