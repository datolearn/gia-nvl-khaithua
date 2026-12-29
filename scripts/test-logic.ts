import assert from 'node:assert/strict';
import { findOppNotes, groupOppRows, oppColumnDelta, oppFilm18Delta, surchargeAmounts } from '../src/lib/bopp';
import { computePriceDiff, countZeroPriceItems, sortByChange } from '../src/lib/diffEngine';
import { parseExcelBuffer } from '../src/lib/excelParsers';
import { buildStandardExcelWorkbook } from '../src/lib/excelTemplates';
import { formatCopyText, formatWorkerCopyText, secondaryHeader } from '../src/lib/priceText';
import { calculateCartonCost, findLaborTier, laborCost, laborFormula, type LaborTier } from '../src/lib/cartonRates';
import { getVersionSignature, isSnapshotValid, MAX_OFFLINE_DAYS } from '../src/lib/offlineCache';
import { addRecentItem, clearRecentCategory } from '../src/lib/viewPrefs';
import { buildFeesFromItems, calculateShipment, docsFeeFromItems } from '../src/lib/shipmentCalc';
import { purgeSavedPassword } from '../src/lib/savedLogin';
import { canUsePrices, defaultTab, visibleTabs } from '../src/lib/roles';
import {
  DEFAULT_WAREHOUSE_FILTERS,
  buildPurchaseExportRows,
  canDeleteReceipt,
  canRecordReceiptForOrder,
  computeItemProgress,
  computeLineTotal,
  computeOrderCostTotals,
  computeOrderProgress,
  displayOrderTitle,
  filterPurchaseBundles,
  formatPurchaseNo,
  isLatePurchaseOrder,
} from '../src/lib/purchase';
import { amountToInput, parseAmount } from '../src/lib/numberInput';
import * as XLSX from 'xlsx';
import {
  buildPaymentPrefillFromOrders,
  buildShipmentPrefillFromOrders,
  compareOrdersByUrgency,
  computeOrderSchedule,
  computePaymentSummary,
  computeShipmentCutoffAlerts,
  getCellToneKind,
  parseFlexibleDateToIso,
  parseLooseDateForCutoff,
  parseSaleOrdersWorkbook,
} from '../src/lib/saleOrders';
import { itemToQuickRow, quickRowsToItems } from '../src/lib/quickEdit';
import { commonUnit, groupItems, groupPath } from '../src/lib/priceGroups';
import { searchItems } from '../src/lib/search';
import {
  buildSearchText,
  buildVaultDocTitle,
  categoryGroupToDocGroup,
  extractDateFromText,
  formatPct,
} from '../src/lib/text';
import {
  addDaysIso, buildCylinderExportRows, CYLINDER_EXPORT_HEADERS, cylinderAlerts, cylinderMessage, designFileType,
  filterCylinderOrders, NO_CYLINDER_FILTERS, parseCm, parseColors,
} from '../src/lib/cylinder';
import { buildFallbackInstallerUrl, formatUpdateErrorMessage } from '../src/lib/updater';
import {
  DEFAULT_RELEASE_NOTES,
  extractCargoVersion,
  extractTagVersion,
  replaceCargoVersion,
  resolveReleaseNotes,
  validateVersionSync,
} from './release-utils.mjs';
import type { CylinderOrder, PriceItem, PurchaseOrderBundle, SaleOrder } from '../src/types';

function item(over: Partial<PriceItem>): PriceItem {
  const base: PriceItem = {
    category_code: 'x', item_key: 'k', sub_group: '', section: '', item_code: '', item_name: '', spec: '',
    gsm: null, width_cm: null, unit: 'đ/kg', currency: 'VND', worker_price: null, leader_price: null,
    sell_price: null, secondary_price: null, secondary_label: '', prev_sell_price: null, price_change_pct: null,
    sheet_effective_date: '', note: '', search_text: '', sort_order: 1, ...over,
  };
  return { ...base, search_text: over.search_text ?? buildSearchText(base.sub_group, base.section, base.item_name, base.spec) };
}

function cylinder(over: Partial<CylinderOrder>): CylinderOrder {
  return {
    id: 'a', order_no: 1, name: 'HYPER CACHER', width_cm: 44, height_cm: 39, gusset_cm: 20,
    structure: 'Bọc viền Piping', mouth_fold_cm: 3, handle_gap_cm: 12, film: 'OPP mờ', has_sample: false,
    colors: ['K', 'P534C', 'P2040C'], invoice_company: 'Khải Thừa', needed_by: null, note: '',
    file_path: 'a/1.pdf', file_name: 'a.pdf', file_size: 1, status: 'new', status_at: '', revision: 1,
    revised_at: null, created_by: 'dan', sender_name: 'Dan', sender_department: '', created_at: '', ...over,
  };
}

const tests: Record<string, () => void | Promise<void>> = {
  'price lists group rows under headings without losing or reordering any'() {
    const rows = [
      item({ item_key: '1', sub_group: 'Túi viền', section: 'May quai' }),
      item({ item_key: '2', sub_group: 'Túi ống', section: 'Túi ống' }),
      item({ item_key: '3', sub_group: 'Túi viền', section: 'May quai' }),
      item({ item_key: '4', sub_group: 'Túi viền', section: 'May quai', unit: 'đ/túi' }),
    ];
    const pathOf = (i: PriceItem) => groupPath(i, null, true);
    assert.deepEqual(
      groupItems(rows, pathOf)?.map((g) => [g.path, g.items.map((i) => i.item_key)]),
      [[['Túi viền', 'May quai'], ['1', '3', '4']], [['Túi ống'], ['2']]]
    );
    assert.equal(groupItems(rows, (i) => [i.item_key]), null);
    assert.equal(groupItems(rows, () => []), null);
    assert.equal(commonUnit(rows), null);
    assert.equal(commonUnit(rows.slice(0, 3)), 'đ/kg');
  },

  'percentages use a decimal comma'() {
    assert.deepEqual([2.51, -3, 0].map(formatPct), ['+2,51%', '-3%', '0%']);
  },

  'parseAmount reads Vietnamese and English separators'() {
    const cases: Array<[string, number | null]> = [
      ['28700', 28700], ['28.700', 28700], ['28,700', 28700], ['1.500.000', 1500000], ['1,500,000', 1500000],
      ['1.234,5', 1234.5], ['1,234.5', 1234.5], ['169,5', 169.5], ['1650.5', 1650.5], ['0.125', 0.125],
      ['28.700 đ', 28700], ['0', 0], ['', null], ['abc', null], ['-5', null], ['1.2.3', null],
    ];
    for (const [raw, want] of cases) assert.equal(parseAmount(raw), want, raw);
    for (const n of [28700, 169.5, 1.234, 0.03, 52100]) assert.equal(parseAmount(amountToInput(n)), n);
  },

  'search finds the exact manh spec, in the order typed first'() {
    const list = ['Trắng XXA (白 XXA)', 'Trắng XA (白 XA)', 'Trắng NB (50<60g)', 'Trắng NDA', 'Trắng DA'].flatMap((g) =>
      [50, 70].flatMap((gsm) =>
        [50, 70, 150, 170].map((w) =>
          item({ sub_group: g, gsm, width_cm: w, item_key: `${g}|${gsm}|${w}`,
            search_text: buildSearchText(g, gsm, `${gsm}g`, w, `${w}cm`, `${gsm}x${w}`) })
        )
      )
    );
    const keys = (q: string) => searchItems(list, q).items.map((i) => i.item_key);
    assert.deepEqual(keys('xa 70 50'), ['Trắng XA (白 XA)|70|50', 'Trắng XA (白 XA)|50|70']);
    assert.equal(searchItems(list, 'xa 70 50').exact?.item_key, 'Trắng XA (白 XA)|70|50');
    assert.equal(searchItems(list, 'xa 70x50').exact?.item_key, 'Trắng XA (白 XA)|70|50');
    assert.deepEqual(keys('xa 50cm 70g'), ['Trắng XA (白 XA)|70|50']);
    assert.ok(keys('da').every((k) => k.startsWith('Trắng DA')));
    assert.ok(keys('nb 70 50').every((k) => k.startsWith('Trắng NB') && !k.includes('150')));
    assert.equal(keys('xx').length, 8);
    assert.equal(searchItems(list, '白').items.length, 16);
  },

  'search on text rows ignores tones and matches whole numbers'() {
    const list = [item({ item_name: 'Dập quai khổ 50' }), item({ item_name: 'Dập quai khổ 150' }), item({ item_name: 'May miệng 折边' })];
    assert.equal(searchItems(list, 'dap quai 50').items.length, 1);
    assert.equal(searchItems(list, 'mieng').items.length, 1);
    assert.equal(searchItems(list, '折').items.length, 1);
    assert.equal(searchItems(list, 'uai').items.length, 2);
    assert.equal(searchItems(list, 'khong co').items.length, 0);
  },

  'diff reports worker and secondary price changes'() {
    const old = [item({ item_key: 'a', sell_price: 100, worker_price: 50 }), item({ item_key: 'b', sell_price: 100 }), item({ item_key: 'c', sell_price: 100 })];
    const next = [item({ item_key: 'a', sell_price: 100, worker_price: 60 }), item({ item_key: 'b', sell_price: 110 }), item({ item_key: 'c', sell_price: 100 })];
    const { summary, diffRows } = computePriceDiff(next, old);
    assert.deepEqual(summary, { added: 0, updated: 2, increased: 1, decreased: 0, removed: 0, unchanged: 1 });
    assert.equal(diffRows[0].status, 'other');
    assert.match(diffRows[0].detail ?? '', /50 → 60/);
  },

  'diff puts the biggest move first, whichever price moved'() {
    const old = ['a', 'b', 'c'].map((k) => item({ item_key: k, sell_price: 100, worker_price: 50, secondary_price: 100, secondary_label: 'Màu trắng' }));
    const next = [{ ...old[0], sell_price: 105 }, { ...old[1], secondary_price: 200 }, { ...old[2], sell_price: 60 }, item({ item_key: 'd', sell_price: 1 })];
    const rows = sortByChange(computePriceDiff(next, old).diffRows);
    assert.deepEqual(rows.map((r) => [r.item_key, r.max_change_pct]), [['b', 100], ['c', -40], ['a', 5], ['d', null]]);
    assert.match(rows[0].detail ?? '', /^Màu trắng: 100 → 200 \(\+100%\)$/);
  },

  'copied text names the price, its date, and never leaks the worker price'() {
    const now = { effectiveDate: '2026-12-15' };
    const cut = item({ category_code: 'cat_manh', sub_group: 'Cắt thân túi', section: 'Thân túi', item_name: 'Kiểu 1', spec: 'Khổ 20 cm', unit: 'đ/cái', worker_price: 7, sell_price: 9, secondary_price: 5 });
    assert.equal(formatCopyText(cut, now), '[Cắt thân túi] (Thân túi) Kiểu 1 — Khổ 20 cm | Bán: 9 đ/cái | Hiệu lực từ 15/12/2026');
    assert.equal(formatWorkerCopyText(cut, now), 'NỘI BỘ | [Cắt thân túi] (Thân túi) Kiểu 1 — Khổ 20 cm | Giá CN: 7 đ/cái | Hiệu lực từ 15/12/2026');
    assert.match(formatCopyText({ ...cut, sell_price: 7 }, now), /Đơn giá \(chưa có giá bán riêng\): 7/);
    assert.match(formatCopyText({ ...cut, category_code: 'bao_tan_may', sell_price: 7 }, now), /\| Bán: 7 đ/);
    assert.match(formatCopyText({ ...cut, sell_price: null }, now), /Chưa có giá/);

    const manh = item({ category_code: 'manh_xk', sub_group: 'Trắng XA (白 XA)', gsm: 70, width_cm: 50, section: '70 g/m²', item_name: 'Trắng XA (白 XA) — 70g × 50cm', spec: '70 g/m² × Khổ 50 cm', sell_price: 100 });
    assert.equal(formatCopyText(manh, { effectiveDate: '2026-11-02', isOld: true }), 'GIÁ CŨ, không dùng để báo giá | Trắng XA (白 XA) — 70g × 50cm | Bán: 100 đ/kg | Hiệu lực từ 02/11/2026');

    const quai = item({ category_code: 'nvl_quai', sub_group: 'Quai màu', section: 'Quai màu', item_name: 'ĐỎ 1C', spec: 'Cột Giá bán = Loại A', sell_price: 20, secondary_price: 10, secondary_label: 'Loại AB' });
    assert.equal(formatCopyText(quai, {}), '[Quai màu] ĐỎ 1C | Loại A: 20 · Loại AB: 10 đ/kg');
    assert.match(formatCopyText(item({ category_code: 'nvl_quai', item_name: '黑色 / Đen AB', spec: 'Loại AB', sell_price: 20 }), {}), /Đen AB \| Loại AB: 20/);
    const vkd = item({ category_code: 'nvl_vkd_pe', sub_group: 'VKD Loại BA', item_name: 'BA1', sell_price: 20, secondary_price: 30, secondary_label: 'Màu trắng' });
    assert.match(formatCopyText(vkd, {}), /Màu đen: 20 · Màu trắng: 30/);
    assert.match(formatCopyText(item({ category_code: 'nvl_vkd_pe', sub_group: 'Bóng PE (LDPE)', section: 'Không VAT — Miền Bắc', item_name: 'LDPE', sell_price: 20 }), {}), /Bán: 20/);

    assert.equal(secondaryHeader([cut, { ...cut, secondary_label: 'ĐG cơ bản' }]), 'ĐG cơ bản');
    assert.equal(secondaryHeader([item({ secondary_price: 1, secondary_label: 'ĐƠN GIÁ LỤC NAM 单价' }), item({})]), 'ĐƠN GIÁ LỤC NAM');
    assert.equal(secondaryHeader([quai, vkd]), 'Giá khác');
  },

  'BOPP surcharges come from the price list'() {
    const row = (group: string, base: number, black90: number) =>
      ([['Tiêu chuẩn (ko nền trắng)', '标准价', 0], ['Phủ mực ≤ 20% (-50 đ/m²)', '≤20%', -50], ['Phủ mực 20% – 50% (-20 đ/m²)', '20–50%', -20],
        ['Mực đen 50% – 90%', '黑50–90%', -10], ['Mực đen > 90% (-50 đ/m²)', '黑>90%', black90], ['Mực hồng/tím ≤ 50%', '红/紫≤50%', 10], ['Mực hồng/tím > 50%', '红/紫>50%', 0]] as const
      ).map(([name, spec, d]) => item({ category_code: 'nvl_opp', sub_group: group, item_name: `${group} — ${name}`, spec, sell_price: base + d, secondary_price: base + d + 5 }));
    const rows = groupOppRows([...row('1 đến 2 màu', 1000, -30), ...row('3 đến 4 màu', 1100, -50)]);
    assert.deepEqual(rows.map((r) => Object.keys(r.cells).length), [7, 7]);
    assert.deepEqual((['cov20', 'cov50', 'blk50', 'blk90', 'pinkLe50', 'pinkGt50'] as const).map((c) => oppColumnDelta(rows, c)),
      ['(-50 đ)', '(-20 đ)', '(-10 đ)', '(-50 đến -30 đ)', '(+10 đ)', '(bằng giá chuẩn)']);
    assert.equal(oppFilm18Delta(rows), '(+5 đ)');

    const note = (note_text: string) => ({ sub_group: '', note_text, sort_order: 1 });
    const found = findOppNotes([note('Màng mờ 15µm = Giá màng bóng + 7 đ/m² (bản tiếng Trung ghi +8 đ/m²).'), note('Mực ánh Kim / ánh Bạc: mỗi 10% thì +20 đ/m² (tối đa +1.200 đ/m²).')]);
    assert.deepEqual(surchargeAmounts(found.metallic, /ánh kim/i), ['20', '1.200']);
    assert.equal(surchargeAmounts(found.matte, /màng mờ/i)[0], '7');
    assert.deepEqual(surchargeAmounts(found.whiteBase, /x/), []);
  },

  'packing labor picks the right tier'() {
    const base = { label: '', samplePcs: 1, factor: 1 };
    const tiers: LaborTier[] = [
      { ...base, id: 'a', maxPcs: 49, workerBase: 100 },
      { ...base, id: 'b', maxPcs: 200, workerBase: 1000, factor: 1.5 },
      { ...base, id: 'c', maxPcs: null, workerBase: 300 },
    ];
    assert.deepEqual([1, 49, 50, 200, 201, 9999].map((n) => findLaborTier(tiers, n)?.id), ['a', 'a', 'b', 'b', 'c', 'c']);
    assert.equal(findLaborTier([], 50), null);
    assert.equal(Math.round(laborCost(tiers[1])), 3300);
    assert.equal(laborFormula(tiers[1]), '1.000 × 1.5 × 2 × 1.1');

    // Carton cost calculation: m/cm conversion, manualLabor = 0 allowed, negative VAT clamped to 0
    const resM = calculateCartonCost({
      rawW: 0.4, rawL: 0.46, rawH: 0.18, unitMode: 'm', pcs: 50,
      pricePerM2: 10000, vatPct: 10, tapeFee: 10, laborTiers: tiers, manualLabor: null,
    });
    const resCm = calculateCartonCost({
      rawW: 40, rawL: 46, rawH: 18, unitMode: 'cm', pcs: 50,
      pricePerM2: 10000, vatPct: 10, tapeFee: 10, laborTiers: tiers, manualLabor: null,
    });
    assert.ok(resM && resCm);
    assert.equal(Number(resM.m2.toFixed(6)), Number(resCm.m2.toFixed(6)));
    assert.equal(Math.round(resM.laborFee), 3300);

    const zeroLabor = calculateCartonCost({
      rawW: 0.4, rawL: 0.46, rawH: 0.18, unitMode: 'm', pcs: 50,
      pricePerM2: 10000, vatPct: -15, tapeFee: 0, laborTiers: tiers, manualLabor: 0,
    });
    assert.ok(zeroLabor);
    assert.equal(zeroLabor.vatPct, 0);
    assert.equal(zeroLabor.laborFee, 0);
    assert.equal(zeroLabor.isManualLabor, true);
    assert.equal(zeroLabor.boxWithVat, zeroLabor.boxNoVat);
  },

  'shipment calculator extracts fees, docs fee, and computes LCL/AIR totals'() {
    const xnkItems = [
      item({ sub_group: 'LCL', item_name: 'AWB / Bill fee', currency: 'USD', sell_price: 40 }),
      item({ sub_group: 'LCL', item_name: 'THC fee', currency: 'USD', sell_price: 20 }),
      item({ sub_group: 'LCL', item_name: 'CFS fee', currency: 'USD', sell_price: 15 }),
      item({ sub_group: 'AIR', item_name: 'AWB fee', currency: 'USD', sell_price: 35 }),
      item({ sub_group: 'AIR', item_name: 'Terminal X-ray fee', currency: 'USD', sell_price: 0.1 }),
      item({ sub_group: 'AIR', item_name: 'Thanh lý tờ khai', currency: 'USD', sell_price: 10 }),
      item({ sub_group: 'LCL', item_name: 'Phí làm chứng từ', currency: 'VND', sell_price: null, note: 'Tạm tính 500,000 vnd/lô' }),
    ];
    assert.equal(docsFeeFromItems(xnkItems), '500000');

    const lcl = buildFeesFromItems(xnkItems, 'LCL');
    assert.equal(lcl.fees.length, 3);
    assert.equal(lcl.missing.length, 5);
    const lclRes = calculateShipment({
      mode: 'LCL', fees: lcl.fees, cbmStr: '2,5', gwStr: '500', fxRateStr: '25.000',
      includeDocsFee: true, docsFeeStr: '500.000', truckingVndStr: '1.000.000', extraUsdStr: '10',
      disabledIds: { 'LCL:cfs': true },
    });
    // fixed=40, variable=20*2.5=50 (cfs disabled), extra=10 => 100 USD * 25,000 + 1,500,000 = 4,000,000
    assert.equal(lclRes.fixedUsd, 40);
    assert.equal(lclRes.variableUsd, 50);
    assert.equal(lclRes.totalUsd, 100);
    assert.equal(lclRes.grandTotalVnd, 4000000);

    const air = buildFeesFromItems(xnkItems, 'AIR');
    const airRes = calculateShipment({
      mode: 'AIR', fees: air.fees, cbmStr: '1', gwStr: '1.000', fxRateStr: '25000',
      includeDocsFee: false, docsFeeStr: '500000', truckingVndStr: '', extraUsdStr: '',
      disabledIds: {},
    });
    // fixed=35, variable=0.1*1000 + 10*1 = 110 => 145 USD
    assert.equal(airRes.tons, 1);
    assert.equal(airRes.totalUsd, 145);
    assert.equal(airRes.docsVnd, 0);
  },

  'offline cache checks 30-day expiry, user match, and version signature'() {
    const now = Date.parse('2026-12-28T00:00:00Z');
    const fresh = { userId: 'u1', lastSyncedAt: '2026-12-20T00:00:00Z' };
    const expired = {
      userId: 'u1',
      lastSyncedAt: new Date(now - (MAX_OFFLINE_DAYS + 1) * 86_400_000).toISOString(),
    };
    assert.equal(isSnapshotValid(fresh, 'u1', now), true);
    assert.equal(isSnapshotValid(fresh, 'u2', now), false);
    assert.equal(isSnapshotValid(expired, 'u1', now), false);
    assert.equal(isSnapshotValid({ userId: 'u1', lastSyncedAt: 'not-a-date' }, 'u1', now), false);

    const sig1 = getVersionSignature([
      { code: 'b', active_version_id: 'v2' },
      { code: 'a', active_version_id: 'v1' },
    ] as never);
    const sig2 = getVersionSignature([
      { code: 'a', active_version_id: 'v1' },
      { code: 'b', active_version_id: 'v2' },
    ] as never);
    const sig3 = getVersionSignature([
      { code: 'a', active_version_id: 'v9' },
      { code: 'b', active_version_id: 'v2' },
    ] as never);
    assert.equal(sig1, sig2);
    assert.notEqual(sig1, sig3);
  },

  'startup deletes the password saved by older builds, keeps the ID'() {
    const run = (init: Record<string, string>) => {
      const m = new Map(Object.entries(init));
      purgeSavedPassword({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as unknown as Storage);
      return Object.fromEntries(m);
    };
    const old = Buffer.from(JSON.stringify({ id: 'ĐAN_XNK', pw: 'bí mật' })).toString('base64');
    assert.deepEqual(run({ gia_nvl_saved_creds_v1: old }), { gia_nvl_saved_login_id_v1: 'ĐAN_XNK' });
    assert.deepEqual(run({ gia_nvl_saved_creds_v1: '%%%' }), {});
    assert.deepEqual(run({ other: '1' }), { other: '1' });
  },

  'cylinder message matches the 8-point Zalo template'() {
    assert.equal(
      cylinderMessage(cylinder({})),
      [
        'Tên: HYPER CACHER', '1, Kích thước túi: W44xH39xG20 (cm)', '2, Cấu trúc: Bọc viền Piping',
        '3, Gấp miệng: 3 cm', '4, Khoảng cách 2 quai: 12 cm', '5, In màng OPP mờ', '6, Khách không có túi mẫu',
        '7, Căn cứ in ấn: K, P534C, P2040C', '8, Hóa đơn xuất cho cty: Khải Thừa',
      ].join('\n')
    );
    const other = cylinderMessage(cylinder({ gusset_cm: null, width_cm: 44.5, needed_by: '2027-01-05', note: 'Gấp' }));
    assert.match(other, /W44,5xH39 \(cm\)/);
    assert.match(other, /Ngày cần trục: 05\/01\/2027\nGhi chú: Gấp$/);
  },

  'cylinder form reads sizes and colours as typed'() {
    assert.deepEqual(['44', '44,5', '44.5 cm', '', '0', '-3', '4x', '1.234,5'].map(parseCm), [
      44, 44.5, 44.5, undefined, undefined, undefined, undefined, undefined,
    ]);
    assert.deepEqual(parseColors(' K, P534C;P2040C,, k '), ['K', 'P534C', 'P2040C']);
    assert.deepEqual(parseColors(' , '), []);
  },

  async 'cylinder design files are recognised by content, not by name'() {
    const ext = async (...bytes: number[]) => (await designFileType(new Blob([new Uint8Array(bytes)])))?.ext;
    assert.equal(await ext(0xff, 0xd8, 0xff, 0xe0), 'jpg');
    assert.equal(await ext(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), 'png');
    assert.equal((await designFileType(new Blob(['\n%PDF-1.7'])))?.mime, 'application/pdf');
    assert.equal(await designFileType(new Blob(['GIF89a'])), null);
    assert.equal(await designFileType(new Blob([])), null);
  },

  'cylinder alerts reach the right person once'() {
    const o = cylinder({});
    assert.equal(cylinderAlerts(null, [o], 'buyer', 'dan').length, 1);
    assert.deepEqual(cylinderAlerts(null, [cylinder({ status: 'received' })], 'buyer', 'dan'), []);
    assert.deepEqual(cylinderAlerts(null, [o], 'owner', 'dan'), []);
    assert.deepEqual(cylinderAlerts([o], [o], 'buyer', 'dan'), []);
    assert.equal(cylinderAlerts([], [o], 'buyer', 'dan').length, 1);
    assert.deepEqual(cylinderAlerts([], [o], 'owner', 'dan'), []);
    const revised = cylinder({ revision: 2 });
    assert.match(cylinderAlerts([o], [revised], 'buyer', 'dan')[0], /vừa được sửa/);
    assert.deepEqual(cylinderAlerts([cylinder({ status: 'received' })], [revised], 'owner', 'dan'), []);
    assert.match(cylinderAlerts([o], [cylinder({ status: 'cancelled' })], 'buyer', 'dan')[0], /đã bị hủy/);
    assert.match(cylinderAlerts([o], [cylinder({ status: 'ordered' })], 'owner', 'dan')[0], /Đã đặt trục/);
    const lan = cylinder({ id: 'b', created_by: 'lan', sender_name: 'Lan', sender_department: 'KD' });
    assert.match(cylinderAlerts([], [lan], 'owner', 'dan')[0], /Lan \(KD\) gửi/);
    assert.match(cylinderAlerts([], [lan], 'buyer', 'mua')[0], /Lan \(KD\) gửi/);
    assert.match(cylinderAlerts([lan], [{ ...lan, revision: 2 }], 'owner', 'dan')[0], /Lan \(KD\).*vừa được sửa/);
    assert.match(cylinderAlerts([lan], [{ ...lan, status: 'cancelled' }], 'owner', 'dan')[0], /Lan \(KD\).*đã bị hủy/);
    assert.match(cylinderAlerts([{ ...lan, status: 'cancelled' }], [{ ...lan, status: 'new' }], 'owner', 'dan')[0], /Lan \(KD\).*được mở lại/);
    assert.deepEqual(cylinderAlerts([], [lan], 'sender', 'lan'), []);
    assert.match(cylinderAlerts([lan], [{ ...lan, status: 'arrived' }], 'sender', 'lan')[0], /Trục đã về/);
  },

  'cylinder export rows match headers and Vietnamese formatting'() {
    const o = cylinder({
      order_no: 7,
      sender_name: 'Lan',
      sender_department: 'KD',
      has_sample: true,
      status: 'ordered',
      created_at: '2026-12-26T04:00:00Z',
      needed_by: '2027-01-05',
      note: 'Giao gấp',
    });
    const rows = buildCylinderExportRows([o]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].length, CYLINDER_EXPORT_HEADERS.length);
    assert.deepEqual(rows[0], [
      7, 'HYPER CACHER', 'Lan (KD)', 'W44xH39xG20', 'Bọc viền Piping', 3, 12, 'OPP mờ', 'Có', 3,
      'K, P534C, P2040C', 'Khải Thừa', 'Đã đặt trục', '26/12/2026', '05/01/2027', 'Giao gấp',
    ]);
  },

  'cylinder filters combine sender, time, late orders and sorting'() {
    const now = Date.parse('2026-12-26T03:00:00Z');
    const list = [
      cylinder({ id: '3', order_no: 3, created_by: 'lan', sender_name: 'Lan', created_at: '2026-12-25T00:00:00Z', needed_by: '2027-01-05' }),
      cylinder({ id: '2', order_no: 2, created_by: 'lan', sender_name: 'Lan', created_at: '2026-12-01T00:00:00Z', needed_by: '2026-12-20' }),
      cylinder({ id: '1', order_no: 1, created_at: '2026-11-01T00:00:00Z', needed_by: '2026-12-10', status: 'arrived' }),
      cylinder({ id: '0', order_no: 0, created_at: '2026-12-24T00:00:00Z' }),
    ];
    const ids = (f: Partial<typeof NO_CYLINDER_FILTERS>) =>
      filterCylinderOrders(list, { ...NO_CYLINDER_FILTERS, ...f }, now, '2026-12-26').map((o) => o.id).join('');
    assert.equal(ids({}), '3210');
    assert.equal(ids({ senderId: 'lan' }), '32');
    assert.equal(ids({ days: 7 }), '30');
    assert.equal(ids({ lateOnly: true }), '2');
    assert.equal(ids({ query: 'lan p534c' }), '32');
    assert.equal(ids({ query: '#3' }), '3');
    assert.equal(ids({ sort: 'needed' }), '1230');
    assert.equal(ids({ sort: 'oldest' }), '0123');
    assert.equal(addDaysIso(5, '2026-12-29'), '2027-01-03');
    assert.equal(addDaysIso(10, '2026-12-20'), '2026-12-30');
  },

  'quick edit keeps keys, sections and worker prices'() {
    const src = item({ item_key: 'NVL|A|B|C|STD', sub_group: 'A', section: 'B', item_name: 'C', worker_price: 10, sell_price: 50000 });
    const opts = { categoryCode: 'nvl', defaultGroup: 'A', effectiveDate: '2026-12-24' };
    const same = quickRowsToItems([itemToQuickRow(src)], opts);
    assert.deepEqual(same.errors, []);
    assert.equal(computePriceDiff(same.items, [src]).summary.unchanged, 1);
    assert.equal(same.items[0].section, 'B');

    const edited = quickRowsToItems([{ ...itemToQuickRow(src), sell_price: '51.000' }], opts);
    assert.equal(computePriceDiff(edited.items, [src]).summary.increased, 1);
    assert.equal(edited.items[0].sell_price, 51000);

    assert.equal(quickRowsToItems([{ ...itemToQuickRow(src), sell_price: '58x' }], opts).errors.length, 1);
  },

  'sale order schedule, payment balance, and multi-sheet Excel import'() {
    // Shipped orders are never falsely marked DELAY even when past Factory ETD
    assert.equal(
      computeOrderSchedule({ production_status: 'Shipped', factory_etd: '2026-03-27', crd_date: '2026-03-23' }, '2026-12-28').state,
      'shipped'
    );
    assert.equal(
      computeOrderSchedule({ production_status: 'Printing', factory_etd: '2026-12-20', crd_date: null }, '2026-12-28').state,
      'delay'
    );
    assert.equal(
      computeOrderSchedule({ production_status: 'Packing', factory_etd: '2026-12-31', crd_date: null }, '2026-12-28').state,
      'due_soon'
    );
    assert.equal(
      computeOrderSchedule({ production_status: 'Weaving', factory_etd: '2027-01-20', crd_date: null }, '2026-12-28').state,
      'on_time'
    );

    // Date parser handles D/M/YY, DD/MM/YYYY, US M/D/YYYY, and ignores "-" / "N/A"
    assert.equal(parseFlexibleDateToIso('24/3/26'), '2026-03-24');
    assert.equal(parseFlexibleDateToIso('27/03/2026'), '2026-03-27');
    assert.equal(parseFlexibleDateToIso('3/26/2026'), '2026-03-26');
    assert.equal(parseFlexibleDateToIso('N/A'), null);
    assert.equal(parseFlexibleDateToIso('-'), null);

    // Payment balance + overdue calculation
    const pay = computePaymentSummary(
      { total_amount: 10000, deposit_amount: 3000, status: 'deposit_paid', due_date: '2026-12-20' },
      '2026-12-28'
    );
    assert.equal(pay.balance, 7000);
    assert.equal(pay.isOverdue, true);
    assert.equal(pay.daysOverdue, 8);

    // Multi-sheet Excel workbook import with merged cells & blank PO continuation
    const wb = XLSX.utils.book_new();
    const wsCust = XLSX.utils.aoa_to_sheet([
      ['PO / Order No', 'Product', 'Qty', 'Label Order Date', 'Carton Order', 'CRD', 'Factory ETD', 'Production Status', 'Delay Check'],
      ['VPO 1003148-1', 'Xoáy trắng', 345000, '20/4 về', '20/4 về', '27/4/26', '10/5/26', 'Printing', 'DELAY'],
      ['VPO 1003148-2', 'Xoáy trắng', 345000, '', '', '4/5/26', '22/5/26', '', 'DELAY'],
      ['', 'Xoáy phụ', 12500, '', '', '', '', '', 'ON TIME'],
      ['', '', '', '', '', '', '', '', 'ON TIME'],
    ]);
    wsCust['!merges'] = [{ s: { r: 1, c: 3 }, e: { r: 2, c: 3 } }];
    XLSX.utils.book_append_sheet(wb, wsCust, 'TRANSCO');

    const wsShip = XLSX.utils.aoa_to_sheet([
      ['No', 'Customer', 'PO / SO', 'Booking No', 'Forwarder', 'POD', 'Ctn Type', 'ETD', 'CY Cutoff', 'Status'],
      [1, 'TRANSCO', '1003121-1', 'YMJAE491313681', 'T.H.I', 'N.Y', 'FCL', '28/03/26', '24/03/26', 'Đã xuất'],
    ]);
    XLSX.utils.book_append_sheet(wb, wsShip, 'Shipping Status');

    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsed = parseSaleOrdersWorkbook(buf);
    assert.equal(parsed.orders.length, 3);
    assert.equal(parsed.orders[0].customer_name, 'TRANSCO');
    assert.equal(parsed.orders[1].label_order, '20/4 về'); // inherited from merged range!
    assert.equal(parsed.orders[2].po_number, 'VPO 1003148-2'); // inherited from previous row!
    assert.equal(parsed.shipments.length, 1);
    assert.equal(parsed.shipments[0].booking_no, 'YMJAE491313681');
    assert.equal(parsed.shipments[0].etd, '2026-03-28');
  },

  'sale order smart cell tones, urgency sorting, cutoff alerts, and multi-PO prefill'() {
    // Conditional formatting tones (alert takes precedence over ok!)
    assert.equal(getCellToneKind('OK'), 'ok');
    assert.equal(getCellToneKind('Đã về đủ'), 'ok');
    assert.equal(getCellToneKind('100%'), 'ok');
    assert.equal(getCellToneKind('Chưa OK'), 'alert');
    assert.equal(getCellToneKind('Đợi trục'), 'alert');
    assert.equal(getCellToneKind('Thiếu thùng'), 'alert');
    assert.equal(getCellToneKind('20/4 về'), 'progress');
    assert.equal(getCellToneKind('65%'), 'progress');
    assert.equal(getCellToneKind('-'), 'none');

    // Urgency sorting: delay (most overdue first) -> due_soon -> on_time -> shipped
    const makeOrder = (over: Partial<SaleOrder>): SaleOrder => ({
      id: 'o',
      owner_id: 'u',
      customer_name: 'TRANSCO',
      po_number: 'PO-1',
      product: 'Túi PP',
      qty: 10000,
      artwork_cylinder: '',
      weaving_start: '',
      printing_start: '',
      heat_seal_start: '',
      sewing_start: '',
      subcontract_return: '',
      label_order: '',
      other_item_order: '',
      carton_order: '',
      packing_status: '',
      ship_booking: '',
      crd_date: null,
      request_fty_etd: null,
      inspection_date: '',
      factory_etd: null,
      production_status: '',
      note: '',
      sort_order: 1,
      created_at: '',
      updated_at: '',
      ...over,
    });

    const list = [
      makeOrder({ id: 'shipped', po_number: 'PO-SHIP', production_status: 'Shipped', factory_etd: '2026-12-10' }),
      makeOrder({ id: 'ontime', po_number: 'PO-OK', production_status: 'Weaving', factory_etd: '2027-01-20' }),
      makeOrder({ id: 'soon', po_number: 'PO-SOON', production_status: 'Packing', factory_etd: '2026-12-30' }),
      makeOrder({ id: 'delay2', po_number: 'PO-D2', production_status: 'Printing', factory_etd: '2026-12-25' }),
      makeOrder({ id: 'delay10', po_number: 'PO-D10', production_status: 'Sewing', factory_etd: '2026-12-18' }),
    ];
    list.sort((a, b) => compareOrdersByUrgency(a, b, '2026-12-28'));
    assert.deepEqual(
      list.map((x) => x.id),
      ['delay10', 'delay2', 'soon', 'ontime', 'shipped']
    );

    // Loose cutoff date parsing (with times and Dec->Jan rollover) & urgent alerts
    assert.equal(parseLooseDateForCutoff('12:00 30/12', '2026-12-28'), '2026-12-30');
    assert.equal(parseLooseDateForCutoff('17h 02/01', '2026-12-28'), '2027-01-02');
    const alerts = computeShipmentCutoffAlerts(
      { cy_cutoff: '12:00 28/12', si_cutoff: '10:00 30/12', vgm_cutoff: '10:00 10/01', status: 'Đang đóng' },
      '2026-12-28'
    );
    assert.equal(alerts.length, 2);
    assert.equal(alerts[0].kind, 'CY');
    assert.equal(alerts[0].level, 'today');
    assert.equal(alerts[1].kind, 'SI');
    assert.equal(alerts[1].level, 'soon');
    // Shipped containers never trigger cutoff alerts
    assert.equal(
      computeShipmentCutoffAlerts(
        { cy_cutoff: '12:00 28/12', si_cutoff: '', vgm_cutoff: '', status: 'Đã xuất' },
        '2026-12-28'
      ).length,
      0
    );

    // Multi-PO grouping into Shipment & Payment prefill
    const shipPrefill = buildShipmentPrefillFromOrders([
      makeOrder({ customer_name: 'KODIAK', po_number: 'PO-A', product: 'Bag A', qty: 20000, factory_etd: '2027-01-15', crd_date: '2027-01-10' }),
      makeOrder({ customer_name: 'KODIAK', po_number: 'PO-B', product: 'Bag B', qty: 30000, factory_etd: '2027-01-12', crd_date: '2027-01-08' }),
    ]);
    assert.equal(shipPrefill.customer_name, 'KODIAK');
    assert.equal(shipPrefill.po_so, 'PO-A, PO-B');
    assert.equal(shipPrefill.etd, '2027-01-12');
    assert.equal(shipPrefill.crd_date, '08/01/27');

    const payPrefill = buildPaymentPrefillFromOrders([
      makeOrder({ customer_name: 'KODIAK', po_number: 'PO-A', qty: 20000 }),
    ]);
    assert.equal(payPrefill.customer_name, 'KODIAK');
    assert.equal(payPrefill.po_invoice, 'PO-A');
  },

  'release version sync reads/updates [package] only and validates git tags'() {
    const sampleCargo = [
      '[package]',
      'name = "gia-nvl-khaithua"',
      'version = "1.0.30"',
      '',
      '[dependencies]',
      'tauri = { version = "2", features = [] }',
    ].join('\r\n');

    assert.equal(extractCargoVersion(sampleCargo), '1.0.30');
    const bumped = replaceCargoVersion(sampleCargo, '1.0.31');
    assert.equal(extractCargoVersion(bumped), '1.0.31');
    assert.ok(bumped.includes('\r\n'), 'preserves CRLF endings');
    assert.ok(bumped.includes('tauri = { version = "2", features = [] }'), 'leaves dependencies untouched');

    assert.equal(extractTagVersion('refs/tags/v1.0.30'), '1.0.30');
    assert.equal(extractTagVersion('v1.0.31'), '1.0.31');
    assert.equal(extractTagVersion('refs/heads/main'), null);

    assert.equal(
      validateVersionSync({ pkgVersion: '1.0.30', tauriVersion: '1.0.30', cargoVersion: '1.0.30', gitRef: 'refs/tags/v1.0.30' }).ok,
      true
    );
    assert.equal(
      validateVersionSync({ pkgVersion: '1.0.30', tauriVersion: '1.0.31', cargoVersion: '1.0.30' }).ok,
      false
    );
    assert.equal(
      validateVersionSync({ pkgVersion: '1.0.30', tauriVersion: '1.0.30', cargoVersion: '1.0.30', gitRef: 'refs/tags/v1.0.31' }).ok,
      false
    );
  },

  'release notes and updater fallback helpers handle edge cases'() {
    assert.equal(resolveReleaseNotes(''), DEFAULT_RELEASE_NOTES);
    assert.equal(resolveReleaseNotes('  \n\r\n  '), DEFAULT_RELEASE_NOTES);
    assert.equal(
      resolveReleaseNotes('  Sửa lỗi tra giá  \r\n\r\n  Thêm nút kiểm tra cập nhật  '),
      'Sửa lỗi tra giá · Thêm nút kiểm tra cập nhật'
    );
    const longNotes = resolveReleaseNotes('A'.repeat(600));
    assert.ok(longNotes.length <= 500 && longNotes.endsWith('…'));

    assert.equal(
      buildFallbackInstallerUrl('https://demo.supabase.co///'),
      'https://demo.supabase.co/storage/v1/object/public/app-releases/KHO-GIA-NGUYEN-LIEU-setup.exe'
    );
    assert.equal(buildFallbackInstallerUrl(''), null);
    assert.equal(buildFallbackInstallerUrl('not-a-url'), null);

    assert.match(formatUpdateErrorMessage(new Error('Network request failed')), /mạng|máy chủ/i);
    assert.match(formatUpdateErrorMessage(new Error('Invalid signature')), /xác thực/i);
    assert.match(formatUpdateErrorMessage(new Error('Unknown error')), /thử lại|tải bộ cài/i);
  },

  'extractDateFromText reads ISO template filenames and Vietnamese dates accurately'() {
    assert.equal(extractDateFromText('Mau_Chuan_nvl_quai_2026-12-28.xlsx'), '2026-12-28');
    assert.equal(extractDateFromText('GIÁ MANH XK  BAO+TÚI ST  15.12.26.xlsx'), '2026-12-15');
    assert.equal(extractDateFromText('ĐƠN GIÁ MAY TÚI NM 8.9.2026.xlsx'), '2026-09-08');
    assert.equal(extractDateFromText('viền 01,04,2026'), '2026-04-01');
    assert.equal(extractDateFromText('BangGia_180324.xlsx'), '2024-03-18');
    assert.equal(extractDateFromText('invalid_2026-02-31.xlsx'), null);
  },

  'diff catches unit/currency changes and zero prices'() {
    const old = [
      item({ item_key: 'a', sell_price: 20000, unit: 'đ/kg', currency: 'VND' }),
      item({ item_key: 'b', sell_price: 15, unit: 'USD / shipment', currency: 'USD' }),
    ];
    const next = [
      item({ item_key: 'a', sell_price: 20000, unit: 'đ/túi', currency: 'VND' }),
      item({ item_key: 'b', sell_price: 0, unit: 'USD / shipment', currency: 'USD' }),
    ];
    const { summary, diffRows } = computePriceDiff(next, old);
    assert.equal(summary.updated, 2);
    assert.equal(summary.unchanged, 0);
    const unitRow = diffRows.find((r) => r.item_key === 'a')!;
    assert.equal(unitRow.status, 'other');
    assert.equal(unitRow.unit_changed, true);
    assert.match(unitRow.detail ?? '', /ĐVT: đ\/kg → đ\/túi/);
    assert.equal(diffRows.find((r) => r.item_key === 'b')?.currency, 'USD');
    assert.equal(countZeroPriceItems(next), 1);
  },

  'roles decide the tabs: Thu mua & Kho never reach price tabs, Sale keeps them'() {
    assert.equal(canUsePrices('admin'), true);
    assert.equal(canUsePrices('staff'), true);
    assert.equal(canUsePrices('procurement'), false);
    assert.equal(canUsePrices('warehouse'), false);

    for (const role of ['procurement', 'warehouse'] as const) {
      assert.deepEqual(visibleTabs(role, false), ['purchase']);
      assert.equal(defaultTab(role, false), 'purchase');
      for (const tab of ['lookup', 'documents', 'orders', 'apal', 'admin'] as const) {
        assert.equal(visibleTabs(role, true).includes(tab), false);
      }
    }
    // A Thu mua who also buys print cylinders keeps that tab, after their own work
    assert.deepEqual(visibleTabs('procurement', true), ['purchase', 'cylinder']);

    assert.deepEqual(visibleTabs('staff', false), ['lookup', 'documents', 'orders', 'apal', 'purchase']);
    assert.deepEqual(visibleTabs('staff', true), ['lookup', 'documents', 'orders', 'apal', 'cylinder', 'purchase']);
    assert.equal(visibleTabs('staff', true).includes('admin'), false);
    assert.equal(defaultTab('staff', false), 'lookup');
    assert.deepEqual(visibleTabs('admin', true), [
      'lookup', 'documents', 'orders', 'apal', 'cylinder', 'purchase', 'admin',
    ]);
    // An unknown role gets nothing
    assert.deepEqual(visibleTabs('hacker', true), []);
  },

  'purchase helpers compute multi-batch progress, totals by currency, late alerts, filters, and safe exports'() {
    const baseBundle: PurchaseOrderBundle = {
      order: {
        id: 'po-1',
        order_no: 7,
        title: '',
        sale_user_id: 'sale-1',
        sale_name: 'Lan',
        sale_department: 'KD',
        customer_name: 'Công ty ABC',
        po_number: 'PO1, PO2',
        needed_by: '2026-12-20',
        expected_delivery_date: '2026-12-25',
        status: 'partial',
        status_at: '2026-12-22T00:00:00Z',
        note: 'Giao cổng sau',
        created_by: 'proc-1',
        created_at: '2026-12-18T00:00:00Z',
        updated_at: '2026-12-22T00:00:00Z',
      },
      items: [
        {
          id: 'it-1',
          order_id: 'po-1',
          sort_order: 0,
          item_name: 'Pallet gỗ',
          spec: '100x120',
          unit: 'cái',
          qty_ordered: 100,
          note: '',
          created_at: '2026-12-18T00:00:00Z',
          updated_at: '2026-12-18T00:00:00Z',
        },
        {
          id: 'it-2',
          order_id: 'po-1',
          sort_order: 1,
          item_name: 'Ván gỗ',
          spec: '18mm',
          unit: 'tấm',
          qty_ordered: 50,
          note: '',
          created_at: '2026-12-18T00:00:00Z',
          updated_at: '2026-12-18T00:00:00Z',
        },
      ],
      attachments: [],
      receipts: [
        {
          id: 'r-1',
          order_id: 'po-1',
          item_id: 'it-1',
          received_date: '2026-12-22',
          qty_good: 40,
          qty_defect: 5,
          note: 'Đợt 1',
          photo_path: null,
          photo_name: '',
          received_by: 'wh-1',
          received_by_name: 'Kho A',
          created_at: '2026-12-22T00:00:00Z',
        },
        {
          id: 'r-2',
          order_id: 'po-1',
          item_id: 'it-2',
          received_date: '2026-12-23',
          qty_good: 50,
          qty_defect: 0,
          note: 'Đủ ván',
          photo_path: null,
          photo_name: '',
          received_by: 'wh-1',
          received_by_name: 'Kho A',
          created_at: '2026-12-23T00:00:00Z',
        },
      ],
      orderCost: {
        order_id: 'po-1',
        supplier_name: 'NCC Gỗ Miền Nam',
        supplier_po: 'MH-009',
        currency: 'VND',
        internal_note: 'Công nợ 30 ngày',
        quote_file_path: null,
        quote_file_name: '',
        updated_by: 'proc-1',
        updated_at: '2026-12-18T00:00:00Z',
      },
      itemCostsByItemId: {
        'it-1': {
          item_id: 'it-1',
          order_id: 'po-1',
          unit_price: 150000,
          currency: 'VND',
          supplier_name: '',
          price_note: '',
          updated_at: '2026-12-18T00:00:00Z',
        },
        'it-2': {
          item_id: 'it-2',
          order_id: 'po-1',
          unit_price: 10,
          currency: 'USD',
          supplier_name: 'NCC Ván NK',
          price_note: '',
          updated_at: '2026-12-18T00:00:00Z',
        },
      },
    };

    assert.equal(formatPurchaseNo(7), 'TM-007');
    assert.equal(displayOrderTitle(baseBundle.order, baseBundle.items), 'Pallet gỗ (+1 món)');

    const p1 = computeItemProgress(baseBundle.items[0], baseBundle.receipts);
    assert.equal(p1.qtyGood, 40);
    assert.equal(p1.qtyDefect, 5);
    assert.equal(p1.qtyRemaining, 60);
    assert.equal(p1.isComplete, false);

    const op = computeOrderProgress(baseBundle.items, baseBundle.receipts);
    assert.equal(op.totalItems, 2);
    assert.equal(op.completedItems, 1);
    assert.equal(op.totalDefect, 5);
    assert.equal(op.totalRemaining, 60);
    assert.equal(op.allComplete, false);

    assert.equal(computeLineTotal(100, 150000), 15000000);
    assert.deepEqual(computeOrderCostTotals(baseBundle), [
      { currency: 'VND', amount: 15000000 },
      { currency: 'USD', amount: 500 },
    ]);

    assert.equal(isLatePurchaseOrder(baseBundle.order, '2026-12-26'), true);
    assert.equal(isLatePurchaseOrder(baseBundle.order, '2026-12-24'), false);
    assert.equal(isLatePurchaseOrder({ ...baseBundle.order, status: 'completed' }, '2026-12-30'), false);

    const byCode = filterPurchaseBundles(
      [baseBundle],
      { query: '#tm-007', status: 'open', saleUserId: 'sale-1', lateOnly: true, sort: 'newest' },
      '2026-12-26'
    );
    assert.equal(byCode.length, 1);

    const bySupplier = filterPurchaseBundles(
      [baseBundle],
      { query: 'mien nam', status: 'all', saleUserId: '', lateOnly: false, sort: 'newest' },
      '2026-12-26'
    );
    assert.equal(bySupplier.length, 1);

    // Export without costs must never leak supplier or pricing columns
    const publicRows = buildPurchaseExportRows([baseBundle], false);
    assert.equal(publicRows.length, 2);
    assert.equal('NCC' in publicRows[0], false);
    assert.equal('Đơn giá mua' in publicRows[0], false);
    assert.equal('Thành tiền' in publicRows[0], false);

    const privateRows = buildPurchaseExportRows([baseBundle], true);
    assert.equal(privateRows[0]['NCC'], 'NCC Gỗ Miền Nam');
    assert.equal(privateRows[1]['NCC'], 'NCC Ván NK');
    assert.equal(privateRows[0]['Thành tiền'], 15000000);

    // Warehouse receiving & 24h deletion rules + waiting filter
    assert.equal(canRecordReceiptForOrder({ status: 'processing' }), false);
    assert.equal(canRecordReceiptForOrder({ status: 'ordered' }), true);
    assert.equal(canRecordReceiptForOrder({ status: 'partial' }), true);
    assert.equal(canRecordReceiptForOrder({ status: 'completed' }), true);
    assert.equal(canRecordReceiptForOrder({ status: 'closed_short' }), false);
    assert.equal(canRecordReceiptForOrder({ status: 'cancelled' }), false);

    const nowMs = Date.parse('2026-12-23T12:00:00Z');
    const recentReceipt = { received_by: 'wh-1', created_at: '2026-12-23T06:00:00Z' };
    const oldReceipt = { received_by: 'wh-1', created_at: '2026-12-22T10:00:00Z' };
    assert.equal(canDeleteReceipt(recentReceipt, 'wh-1', 'warehouse', nowMs), true);
    assert.equal(canDeleteReceipt(oldReceipt, 'wh-1', 'warehouse', nowMs), false);
    assert.equal(canDeleteReceipt(recentReceipt, 'wh-2', 'warehouse', nowMs), false);
    assert.equal(canDeleteReceipt(recentReceipt, 'proc-1', 'procurement', nowMs), false);
    assert.equal(canDeleteReceipt(oldReceipt, 'admin-1', 'admin', nowMs), true);

    const orderedLater: PurchaseOrderBundle = {
      ...baseBundle,
      order: {
        ...baseBundle.order,
        id: 'po-2',
        order_no: 8,
        status: 'ordered',
        expected_delivery_date: '2026-12-21',
      },
    };
    const draftOrder: PurchaseOrderBundle = {
      ...baseBundle,
      order: { ...baseBundle.order, id: 'po-3', order_no: 9, status: 'processing' },
    };
    const waiting = filterPurchaseBundles([baseBundle, orderedLater, draftOrder], DEFAULT_WAREHOUSE_FILTERS);
    assert.deepEqual(
      waiting.map((b) => b.order.id),
      ['po-2', 'po-1']
    );
  },

  'excel parsers filter hidden sheets, catch formula errors, warn on duplicates, and round-trip standard template'() {
    const toAb = (wb: XLSX.WorkBook) => XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    // 1. Manh workbook with hidden sheet & formula error
    const wbManh = XLSX.utils.book_new();
    const wsVisible = XLSX.utils.aoa_to_sheet([
      ['BẢNG GIÁ MANH'],
      ['克/m2', '宽度 (cm)', '卖价 15/12/2026'],
      [70, 50, 28500],
      [70, 60, '#VALUE!'],
    ]);
    const wsHidden = XLSX.utils.aoa_to_sheet([
      ['克/m2', '宽度 (cm)', '卖价'],
      [70, 50, 99999],
    ]);
    XLSX.utils.book_append_sheet(wbManh, wsVisible, '白 XA');
    XLSX.utils.book_append_sheet(wbManh, wsHidden, 'NoiBo');
    wbManh.Workbook = { Sheets: [{ name: '白 XA', Hidden: 0 }, { name: 'NoiBo', Hidden: 1 }] };

    const resManh = parseExcelBuffer(toAb(wbManh), 'manh_xk', 'GIÁ MANH 15.12.26.xlsx');
    assert.equal(resManh.detectedEffectiveDate, '2026-12-15');
    assert.deepEqual(resManh.skippedHiddenSheets, ['NoiBo']);
    assert.equal(resManh.items.length, 1);
    assert.equal(resManh.items[0].sell_price, 28500);
    assert.equal(resManh.warnings.filter((w) => w.level === 'error').length, 1);

    // 2. May túi NM catches #REF! even when both price cells fail & warns on duplicate key
    const wbMay = XLSX.utils.book_new();
    const wsMay = XLSX.utils.aoa_to_sheet([
      ['STT', 'Tên công đoạn', 'Đơn giá CN', 'Giá bán', 'ĐVT'],
      ['I', 'May miệng', null, null, null],
      ['1', 'May miệng thường', 100, 130, 'đ/túi'],
      ['2', 'May miệng thường', 110, 140, 'đ/túi'],
      ['3', 'May lỗi công thức', '#REF!', null, 'đ/túi'],
    ]);
    XLSX.utils.book_append_sheet(wbMay, wsMay, 'giá ống');
    const resMay = parseExcelBuffer(toAb(wbMay), 'may_tui_nm', 'MayNM 8.9.2026.xlsx');
    assert.equal(resMay.items.length, 2);
    assert.equal(resMay.warnings.filter((w) => w.level === 'error').length, 1);
    assert.equal(resMay.warnings.filter((w) => w.level === 'warning').length, 1);

    // 3. Chi phí XNK catches formula error in fee column
    const wbXnk = XLSX.utils.book_new();
    const wsXnk = XLSX.utils.aoa_to_sheet([
      ['No', 'AIR SHIPMENT', 'Currency', 'Fee', 'Unit', 'Note'],
      ['1', 'THC', 'USD', 45.5, 'shipment', ''],
      ['2', 'Broken Fee', 'USD', '#DIV/0!', 'shipment', ''],
    ]);
    XLSX.utils.book_append_sheet(wbXnk, wsXnk, 'Sheet1');
    const resXnk = parseExcelBuffer(toAb(wbXnk), 'chi_phi_xnk', 'XNK 30.7.2025.xlsx');
    assert.equal(resXnk.items.length, 1);
    assert.equal(resXnk.items[0].currency, 'USD');
    assert.equal(resXnk.warnings.filter((w) => w.level === 'error').length, 1);

    // 4. Standard 11-column template round-trip + invalid price text / formula error detection
    const baseItems = [
      item({
        category_code: 'nvl_quai',
        item_key: 'NVL_QUAI|QUAI_MAU|BANG_GIA_QUAI|DO_485C|QUAI_TUI_MAU',
        sub_group: 'Quai màu',
        section: 'Bảng giá quai',
        item_code: '1',
        item_name: 'ĐỎ 485C',
        spec: 'Quai túi màu',
        unit: 'đ/kg',
        sell_price: 20000,
        secondary_price: 19000,
        secondary_label: 'Loại AB',
      }),
    ];
    const baseNotes = [{ sub_group: 'Chung', note_text: 'MOQ 100kg', sort_order: 1 }];
    const wbTpl = buildStandardExcelWorkbook('nvl_quai', 'Quai túi', baseItems, baseNotes);
    const resRoundTrip = parseExcelBuffer(toAb(wbTpl), 'nvl_quai', 'Mau_Chuan_nvl_quai_2026-12-28.xlsx');
    assert.equal(resRoundTrip.detectedEffectiveDate, '2026-12-28');
    assert.equal(resRoundTrip.items.length, 1);
    assert.equal(resRoundTrip.notes.length, 1);
    assert.equal(computePriceDiff(resRoundTrip.items, baseItems).summary.unchanged, 1);

    const wsBad = XLSX.utils.aoa_to_sheet([
      ['Nhóm', 'Mục / Loại', 'Mã / STT', 'Tên mặt hàng', 'Quy cách', 'Đơn vị', 'Giá CN', 'Giá bán', 'Giá phụ', 'Nhãn', 'Ghi chú'],
      ['Quai màu', 'Bảng giá quai', '1', 'ĐỎ OK', '', 'đ/kg', null, '28.700', null, '', ''],
      ['Quai màu', 'Bảng giá quai', '2', 'ĐỎ LỖI CHỮ', '', 'đ/kg', null, '28x', null, '', ''],
      ['Quai màu', 'Bảng giá quai', '3', 'ĐỎ LỖI CÔNG THỨC', '', 'đ/kg', null, '#VALUE!', null, '', ''],
    ]);
    const wbBad = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wbBad, wsBad, 'BangGia');
    const resBad = parseExcelBuffer(toAb(wbBad), 'nvl_quai', 'Mau_Chuan_nvl_quai_2026-12-28.xlsx');
    assert.equal(resBad.items.length, 1);
    assert.equal(resBad.items[0].sell_price, 28700);
    assert.equal(resBad.warnings.filter((w) => w.level === 'error').length, 2);

    // 5. bao_th category uses standard 11-column template cleanly
    const wbBaoTh = buildStandardExcelWorkbook('bao_th', 'Đơn giá Gia công Bao Tổng Hợp');
    const resBaoTh = parseExcelBuffer(toAb(wbBaoTh), 'bao_th', 'Mau_Chuan_bao_th_2026-12-29.xlsx');
    assert.equal(resBaoTh.detectedEffectiveDate, '2026-12-29');
    assert.ok(resBaoTh.items.length >= 2);
    assert.equal(resBaoTh.warnings.filter((w) => w.level === 'error').length, 0);
  },

  'categoryGroupToDocGroup and buildVaultDocTitle map price releases to vault documents cleanly'() {
    assert.equal(categoryGroupToDocGroup('manh'), 'manh_nvl');
    assert.equal(categoryGroupToDocGroup('nvl_phu'), 'manh_nvl');
    assert.equal(categoryGroupToDocGroup('gia_cong'), 'gia_cong');
    assert.equal(categoryGroupToDocGroup('tham_khao'), 'tham_khao');
    assert.equal(categoryGroupToDocGroup(undefined), 'manh_nvl');
    assert.equal(categoryGroupToDocGroup(null), 'manh_nvl');

    assert.equal(
      buildVaultDocTitle('  Bảng giá Quai túi  ', ' Bảng giá 29/12/2026 '),
      'Bảng giá Quai túi — Bảng giá 29/12/2026'
    );
    assert.equal(buildVaultDocTitle('Bảng giá Quai túi', '  '), 'Bảng giá Quai túi');
    assert.equal(buildVaultDocTitle('', 'Bảng giá 29/12/2026'), 'Bảng giá 29/12/2026');
  },

  'recent items deduplicate, cap at 6, and clear per category'() {
    let state = addRecentItem({}, 'manh_xk', 'k1');
    state = addRecentItem(state, 'manh_xk', 'k2');
    state = addRecentItem(state, 'manh_xk', 'k3');
    state = addRecentItem(state, 'manh_xk', 'k4');
    state = addRecentItem(state, 'manh_xk', 'k5');
    state = addRecentItem(state, 'manh_xk', 'k6');
    state = addRecentItem(state, 'manh_xk', 'k7');
    assert.deepEqual(state.manh_xk, ['k7', 'k6', 'k5', 'k4', 'k3', 'k2']);

    state = addRecentItem(state, 'manh_xk', 'k4');
    assert.deepEqual(state.manh_xk, ['k4', 'k7', 'k6', 'k5', 'k3', 'k2']);

    state = addRecentItem(state, 'bao_th', 'b1');
    const cleared = clearRecentCategory(state, 'manh_xk');
    assert.equal('manh_xk' in cleared, false);
    assert.deepEqual(cleared.bao_th, ['b1']);
  },
};

for (const [name, run] of Object.entries(tests)) {
  await run();
  console.log(`✓ ${name}`);
}
