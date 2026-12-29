import type { PriceItem } from '@/types';
import { formatMoney } from './text';
import { parseAmount } from './numberInput';

export type ShipmentMode = 'LCL' | 'AIR';

export interface FeeDef {
  id: string;
  label: string;
  basis: 'fixed' | 'per_cbm' | 'per_gw' | 'per_ton';
  unitText: string;
  optional?: boolean;
  defaultEnabled: boolean;
}

export interface FeeLine extends FeeDef {
  rate: number;
}

export interface CalculatedFeeLine extends FeeLine {
  enabled: boolean;
  amount: number;
  qtyDesc: string;
}

export interface ShipmentCalcInput {
  mode: ShipmentMode;
  fees: FeeLine[];
  cbmStr: string;
  gwStr: string;
  fxRateStr: string;
  includeDocsFee: boolean;
  docsFeeStr: string;
  truckingVndStr: string;
  extraUsdStr: string;
  disabledIds: Record<string, boolean>;
}

export interface ShipmentCalcResult {
  cbm: number;
  gw: number;
  tons: number;
  fxRate: number;
  docsVnd: number;
  truckingVnd: number;
  extraUsd: number;
  fixedUsd: number;
  variableUsd: number;
  totalUsd: number;
  usdInVnd: number;
  localVnd: number;
  grandTotalVnd: number;
  lines: CalculatedFeeLine[];
}

export const LCL_FEES: FeeDef[] = [
  { id: 'bill', label: 'AWB / Bill fee (phí bill)', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'ams', label: 'AMS / ENS / ACI', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'thc', label: 'THC (Phí dịch vụ hàng hóa cảng)', basis: 'per_cbm', unitText: 'per CBM', defaultEnabled: true },
  { id: 'cfs', label: 'CFS (Phí kho hàng lẻ)', basis: 'per_cbm', unitText: 'per CBM', defaultEnabled: true },
  { id: 'handling', label: 'Handling fee (phí xử lý)', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'data', label: 'Data transmission fee', basis: 'fixed', unitText: 'per shipment', defaultEnabled: true },
  { id: 'vgm', label: 'VGM SOLAS administration fee', basis: 'fixed', unitText: 'per shipment', defaultEnabled: true },
  { id: 'telex', label: 'Telex release (if any)', basis: 'fixed', unitText: 'per Hawb', optional: true, defaultEnabled: true },
];

export const AIR_FEES: FeeDef[] = [
  { id: 'awb', label: 'AWB fee (phí bill)', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'ams', label: 'AMS / ENS / ACI', basis: 'fixed', unitText: 'per Hawb', defaultEnabled: true },
  { id: 'xray', label: 'Terminal X-ray fee (phí soi chiếu)', basis: 'per_gw', unitText: 'per GW (kg)', defaultEnabled: true },
  { id: 'terminal', label: 'Terminal Cargo service fee', basis: 'per_gw', unitText: 'per GW (kg)', defaultEnabled: true },
  { id: 'handling', label: 'Handling fee (phí xử lý)', basis: 'per_gw', unitText: 'per GW (kg)', defaultEnabled: true },
  { id: 'liquidation', label: 'Thanh lý tờ khai (Liquidation)', basis: 'per_ton', unitText: 'per TON', defaultEnabled: true },
  { id: 'customs', label: 'Thủ tục hải quan xuất khẩu (if any)', basis: 'fixed', unitText: 'per shipment', optional: true, defaultEnabled: true },
];

/**
 * Rates come only from the synced `chi_phi_xnk` price list. A fee that is not in the list
 * is reported in `missing` instead of being left out of the total unnoticed.
 */
export function buildFeesFromItems(
  items: PriceItem[],
  group: ShipmentMode
): { fees: FeeLine[]; missing: string[] } {
  const matching = items.filter(
    (i) => i.sub_group.toUpperCase().includes(group) && i.currency === 'USD' && i.sell_price !== null
  );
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
export function docsFeeFromItems(items: PriceItem[]): string {
  const row = items.find((i) => i.item_name.toLowerCase().includes('chứng từ'));
  const amount = parseAmount(row?.note.match(/([\d.,]+)\s*vnd/i)?.[1] ?? '');
  return amount ? String(amount) : '';
}

export function calculateShipment(input: ShipmentCalcInput): ShipmentCalcResult {
  const {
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
  } = input;

  const cbm = parseAmount(cbmStr) ?? 0;
  const gw = parseAmount(gwStr) ?? 0;
  const tons = gw / 1000;
  const parsedFx = parseAmount(fxRateStr);
  const fxRate = parsedFx && parsedFx > 0 ? parsedFx : 26500;
  const docsVnd = includeDocsFee ? (parseAmount(docsFeeStr) ?? 0) : 0;
  const truckingVnd = parseAmount(truckingVndStr) ?? 0;
  const extraUsd = parseAmount(extraUsdStr) ?? 0;

  let fixedUsd = 0;
  let variableUsd = 0;

  const lines: CalculatedFeeLine[] = fees.map((f) => {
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
}
