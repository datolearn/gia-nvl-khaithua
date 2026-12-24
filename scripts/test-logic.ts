import assert from 'node:assert/strict';
import { computePriceDiff } from '../src/lib/diffEngine';
import { findLaborTier, laborCost, laborFormula, type LaborTier } from '../src/lib/cartonRates';
import { purgeSavedPassword } from '../src/lib/savedLogin';
import { amountToInput, parseAmount } from '../src/lib/numberInput';
import { itemToQuickRow, quickRowsToItems } from '../src/lib/quickEdit';
import { searchItems } from '../src/lib/search';
import { buildSearchText } from '../src/lib/text';
import type { PriceItem } from '../src/types';

function item(over: Partial<PriceItem>): PriceItem {
  const base: PriceItem = {
    category_code: 'x', item_key: 'k', sub_group: '', section: '', item_code: '', item_name: '', spec: '',
    gsm: null, width_cm: null, unit: 'đ/kg', currency: 'VND', worker_price: null, leader_price: null,
    sell_price: null, secondary_price: null, secondary_label: '', prev_sell_price: null, price_change_pct: null,
    sheet_effective_date: '', note: '', search_text: '', sort_order: 1, ...over,
  };
  return { ...base, search_text: over.search_text ?? buildSearchText(base.sub_group, base.section, base.item_name, base.spec) };
}

const tests: Record<string, () => void> = {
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
};

for (const [name, run] of Object.entries(tests)) {
  run();
  console.log(`✓ ${name}`);
}
