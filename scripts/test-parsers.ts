import fs from 'fs';
import path from 'path';
import { parseExcelBuffer } from '../src/lib/excelParsers';
import { computePriceDiff } from '../src/lib/diffEngine';

const FOLDER = 'c:\\Users\\NXNK\\Desktop\\BẢNG GIÁ';

const FILES_TO_TEST: Array<{ file: string; category: string }> = [
  { file: 'GIÁ MANH XK  BAO+TÚI ST  15.12.26.xlsx', category: 'manh_xk' },
  { file: 'giá manh trắng TB  13.10.26.xlsx', category: 'manh_tb' },
  { file: 'ĐƠN GIÁ MAY TÚI NM 8.9.2026.xlsx', category: 'may_tui_nm' },
  { file: 'Đơn giá gc may túi - may ngoài 8.9.26.xlsx', category: 'may_tui_ngoai' },
  { file: 'Đơn giá cắt manh túi 8.9.26.xlsx', category: 'cat_manh' },
  { file: 'cắt quai 8.9.26.xlsx', category: 'cat_quai' },
  { file: 'Bảng tính thùng carton 2.12.26.xlsx', category: 'thung_carton' },
  { file: 'CHI PHÍ LCL, AIR SHIPMENT_30.7.2025 (REFERENCE).xlsx', category: 'chi_phi_xnk' },
];

let totalItems = 0;

for (const entry of FILES_TO_TEST) {
  const fullPath = path.join(FOLDER, entry.file);
  if (!fs.existsSync(fullPath)) {
    console.error('MISSING:', fullPath);
    continue;
  }
  const buf = fs.readFileSync(fullPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const res = parseExcelBuffer(ab, entry.category, entry.file);
  totalItems += res.items.length;

  console.log(`\n=== [${entry.category}] ${entry.file}`);
  console.log(`  Effective date : ${res.detectedEffectiveDate}`);
  console.log(`  Parsed sheets  : ${res.parsedSheets.length} (${res.parsedSheets.join(', ')})`);
  console.log(`  Skipped hidden : ${res.skippedHiddenSheets.length} (${res.skippedHiddenSheets.join(', ')})`);
  console.log(`  Items parsed   : ${res.items.length}`);
  console.log(`  Notes extracted: ${res.notes.length}`);
  console.log(`  Warnings       : ${res.warnings.length}`);
  for (const w of res.warnings.slice(0, 3)) {
    console.log(`    [${w.level.toUpperCase()}] ${w.sheet}${w.row ? `:R${w.row}` : ''} — ${w.message}`);
  }
  if (res.items.length > 0) {
    const sample = res.items[0];
    console.log(
      `  Sample[0]      : [${sample.sub_group}] ${sample.item_name} | CN=${sample.worker_price} | Bán=${sample.sell_price} ${sample.unit}`
    );
  }
}

// Test cross-version diff between Manh TB 13.10.26 and Manh XK TB sheet 16.11.26!
const tbOldBuf = fs.readFileSync(path.join(FOLDER, 'giá manh trắng TB  13.10.26.xlsx'));
const tbOld = parseExcelBuffer(
  tbOldBuf.buffer.slice(tbOldBuf.byteOffset, tbOldBuf.byteOffset + tbOldBuf.byteLength),
  'manh_tb',
  'giá manh trắng TB  13.10.26.xlsx'
);
const xkBuf = fs.readFileSync(path.join(FOLDER, 'GIÁ MANH XK  BAO+TÚI ST  15.12.26.xlsx'));
const xkNew = parseExcelBuffer(
  xkBuf.buffer.slice(xkBuf.byteOffset, xkBuf.byteOffset + xkBuf.byteLength),
  'manh_xk',
  'GIÁ MANH XK  BAO+TÚI ST  15.12.26.xlsx'
);
const tbNewItems = xkNew.items.filter((i) => i.sub_group === 'Manh Trắng TB');
const diff = computePriceDiff(tbNewItems, tbOld.items);
console.log('\n=== DIFF TEST: Manh Trắng TB (13/10/26 -> 16/11/26) ===');
console.log('  Summary:', diff.summary);
if (diff.diffRows.length > 0) {
  console.log('  Sample diff[0]:', diff.diffRows[0]);
}
console.log(`\nTOTAL ITEMS PARSED ACROSS ALL 8 REAL EXCEL FILES: ${totalItems}`);
