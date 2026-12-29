import * as XLSX from 'xlsx';
import type { ParsedWorkbookResult, ParseWarning, PriceItem, PriceNote } from '@/types';
import { parseAmount } from './numberInput';
import { buildSearchText, extractDateFromText, normalizeKeySegment } from './text';

function cellStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\r\n/g, '\n').trim();
}

function cellSingleLine(val: unknown): string {
  return cellStr(val).replace(/\s+/g, ' ').trim();
}

function cellNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  const s = String(val).trim();
  if (!s || s === '-' || s.startsWith('#')) return null;
  // Remove commas used as thousand separators (e.g. "28,700")
  const cleaned = s.replace(/,/g, '').replace(/\s+/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Price cell in the standard template: text such as "28.700" means 28,700, not 28.7 */
function cellPrice(val: unknown): number | null {
  return typeof val === 'string' ? parseAmount(val) : cellNum(val);
}

function isErrorCell(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  return /^#(VALUE|REF|DIV\/0|NAME|N\/A|NUM|NULL)!?/i.test(val.trim());
}

function hasInvalidPriceText(raw: unknown, parsed: number | null): boolean {
  if (parsed !== null || raw === null || raw === undefined) return false;
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  return s !== '' && s !== '-' && s !== '—';
}

function dedupeItemKey(
  baseKey: string,
  seenKeys: Set<string>,
  warnings: ParseWarning[],
  sheet: string,
  rowNum: number,
  label: string
): string {
  if (!seenKeys.has(baseKey)) {
    seenKeys.add(baseKey);
    return baseKey;
  }
  let dup = 2;
  let itemKey = `${baseKey}_${dup}`;
  while (seenKeys.has(itemKey)) {
    dup += 1;
    itemKey = `${baseKey}_${dup}`;
  }
  seenKeys.add(itemKey);
  warnings.push({
    sheet,
    row: rowNum,
    level: 'warning',
    message: `Dòng ${rowNum} (${label}) trùng mã nhận diện trong cùng file — tự tách thành khóa phụ #${dup}.`,
  });
  return itemKey;
}

function getVisibleSheets(wb: XLSX.WorkBook): {
  visible: string[];
  hidden: string[];
} {
  const meta = wb.Workbook?.Sheets ?? [];
  const visible: string[] = [];
  const hidden: string[] = [];

  wb.SheetNames.forEach((name, idx) => {
    const h = meta[idx]?.Hidden ?? 0;
    if (h === 0) {
      visible.push(name);
    } else {
      hidden.push(name);
    }
  });

  return { visible, hidden };
}

function sheetToMatrix(ws: XLSX.WorkSheet): unknown[][] {
  return XLSX.utils.sheet_to_json(ws, {
    header: 1,
    defval: null,
    raw: true,
  }) as unknown[][];
}

function friendlyManhSheetName(sheetName: string): string {
  const s = sheetName.trim();
  const map: Record<string, string> = {
    '透明袋-trăng trong': 'Trắng trong (透明袋)',
    '白 XXA': 'Trắng XXA (白 XXA)',
    '白 XA': 'Trắng XA (白 XA)',
    '白 NAS': 'Trắng NAS (白 NAS)',
    '白NA': 'Trắng NA (白 NA)',
    '白NDA': 'Trắng NDA (白 NDA)',
    'NB+': 'Trắng NB+',
    NS: 'Trắng NS',
    '白色NB(50<60)g': 'Trắng NB (50<60g)',
    '白色NB(60<70)g': 'Trắng NB (60<70g)',
    '白色NB=,>70g': 'Trắng NB (≥70g)',
    'DA.': 'Trắng DA',
    'NC.': 'Trắng NC',
    TB: 'Manh Trắng TB',
    Sheet1: 'Manh Trắng TB',
  };
  return map[s] ?? s;
}

/**
 * Parser 1: Manh PP Matrix (GIÁ MANH XK BAO+TÚI ST & giá manh trắng TB)
 */
function parseManhWorkbook(
  wb: XLSX.WorkBook,
  categoryCode: string,
  filename: string
): ParsedWorkbookResult {
  const { visible, hidden } = getVisibleSheets(wb);
  const items: PriceItem[] = [];
  const notes: PriceNote[] = [];
  const warnings: ParseWarning[] = [];
  const parsedSheets: string[] = [];
  let detectedDate = extractDateFromText(filename);
  let sortOrder = 0;

  for (const sheetName of visible) {
    const ws = wb.Sheets[sheetName];
    const rows = sheetToMatrix(ws);
    if (!rows.length) continue;

    // Locate header row: gsm column + width column + price column
    let headerRowIdx = -1;
    let gsmCol = -1;
    let widthCol = -1;
    let priceCol = -1;
    let sheetEffectiveDate = '';

    for (let r = 0; r < Math.min(rows.length, 15); r++) {
      const row = rows[r] ?? [];
      for (let c = 0; c < Math.min(row.length, 12); c++) {
        const text = cellSingleLine(row[c]).toLowerCase();
        if (text.includes('克/m2') || text.includes('gm2') || text.includes('g/m2')) {
          const next1 = cellSingleLine(row[c + 1]).toLowerCase();
          const next2 = cellSingleLine(row[c + 2]).toLowerCase();
          if (
            (next1.includes('宽度') || next1.includes('rộng') || next1.includes('rong') || next1.includes('khổ')) &&
            (next2.includes('卖价') || next2.includes('giá') || next2.includes('gia'))
          ) {
            headerRowIdx = r;
            gsmCol = c;
            widthCol = c + 1;
            priceCol = c + 2;
            sheetEffectiveDate = extractDateFromText(cellSingleLine(row[c + 2])) ?? '';
            if (sheetEffectiveDate && (!detectedDate || sheetEffectiveDate > detectedDate)) {
              detectedDate = sheetEffectiveDate;
            }
            break;
          }
        }
      }
      if (headerRowIdx >= 0) break;
    }

    if (headerRowIdx < 0) {
      warnings.push({
        sheet: sheetName,
        level: 'warning',
        message: 'Không tìm thấy dòng tiêu đề (克/m2 / Khổ rộng / Giá bán) — bỏ qua sheet này.',
      });
      continue;
    }

    // Grab title/subtitle notes above header
    const subGroup =
      categoryCode === 'manh_tb' && sheetName === 'Sheet1'
        ? 'Manh Trắng TB'
        : friendlyManhSheetName(sheetName);

    const headerNotes: string[] = [];
    for (let r = 0; r < headerRowIdx; r++) {
      const line = (rows[r] ?? [])
        .map((v) => cellSingleLine(v))
        .filter(Boolean)
        .join(' — ');
      if (line) headerNotes.push(line);
    }
    if (headerNotes.length > 0) {
      notes.push({
        sub_group: subGroup,
        note_text: headerNotes.join(' | '),
        sort_order: notes.length + 1,
      });
    }

    parsedSheets.push(sheetName);
    const seenKeys = new Map<string, number>();

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const rawGsm = row[gsmCol];
      const rawWidth = row[widthCol];
      const rawPrice = row[priceCol];

      if (isErrorCell(rawPrice) || isErrorCell(rawGsm) || isErrorCell(rawWidth)) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'error',
          message: `Lỗi công thức Excel ở dòng ${r + 1} (g/m²=${cellStr(rawGsm)}, rộng=${cellStr(rawWidth)}, giá=${cellStr(rawPrice)})`,
        });
        continue;
      }

      const gsm = cellNum(rawGsm);
      const width = cellNum(rawWidth);
      const price = cellNum(rawPrice);

      if (gsm === null || width === null || price === null) continue;
      if (gsm <= 0 || width <= 0 || price <= 0) continue;

      const itemKey = `${normalizeKeySegment(subGroup)}|${gsm}|${width}`;
      if (seenKeys.has(itemKey)) {
        const prevIdx = seenKeys.get(itemKey)!;
        const prevPrice = items[prevIdx].sell_price;
        if (prevPrice !== price) {
          warnings.push({
            sheet: sheetName,
            row: r + 1,
            level: 'warning',
            message: `Trùng quy cách khác giá ${subGroup} (${gsm} g/m² × ${width} cm): lấy giá ${price.toLocaleString('vi-VN')}đ (trước đó: ${prevPrice?.toLocaleString('vi-VN')}đ).`,
          });
        }
        items[prevIdx].sell_price = price;
        continue;
      }

      sortOrder += 1;
      const spec = `${gsm} g/m² × Khổ ${width} cm`;
      const itemName = `${subGroup} — ${gsm}g × ${width}cm`;
      const item: PriceItem = {
        category_code: categoryCode,
        item_key: itemKey,
        sub_group: subGroup,
        section: `${gsm} g/m²`,
        item_code: `${gsm}x${width}`,
        item_name: itemName,
        spec,
        gsm,
        width_cm: width,
        unit: 'đ/kg',
        currency: 'VND',
        worker_price: null,
        leader_price: null,
        sell_price: price,
        secondary_price: null,
        secondary_label: '',
        prev_sell_price: null,
        price_change_pct: null,
        sheet_effective_date: sheetEffectiveDate || detectedDate || '',
        note: '',
        search_text: buildSearchText(subGroup, sheetName, gsm, `${gsm}g`, `${gsm}gm2`, width, `${width}cm`, `${gsm}x${width}`),
        sort_order: sortOrder,
      };
      seenKeys.set(itemKey, items.length);
      items.push(item);
    }
  }

  return {
    categoryCode,
    items,
    notes,
    warnings,
    skippedHiddenSheets: hidden,
    parsedSheets,
    detectedEffectiveDate: detectedDate,
  };
}

function normalizeMaySection(raw: string): string {
  const cleaned = raw.replace(/^[IVX]+\.\s*/i, '').trim();
  const lower = cleaned.toLowerCase();
  if (!cleaned) return '';
  if (lower.includes('may quai túi hộp')) return 'May quai (Túi hộp / lạnh)';
  if (lower.includes('túi hộp khoá') || lower.includes('túi hộp khóa')) return 'Túi hộp khóa (nắp bổ giữa)';
  if (lower.includes('túi lạnh thường')) return 'Túi lạnh thường';
  if (lower.includes('túi hộp lạnh')) return 'Túi hộp lạnh (khóa bổ giữa)';
  if (lower.includes('túi lạnh hộp nắp vuông')) return 'Túi lạnh hộp nắp vuông';
  if (lower.includes('miệng thân') && lower.includes('hông')) return 'May miệng thân & hông';
  if (lower.includes('miệng thân')) return 'May miệng thân';
  if (lower.includes('miệng hông')) return 'May miệng hông';
  if (lower.includes('miệng') || lower === '口' || lower.startsWith('miệng ')) return 'May miệng';
  if (lower.includes('quai') || lower.startsWith('quai ')) return 'May quai';
  if (lower.includes('đáy') || lower.startsWith('đáy ')) return 'May đáy';
  if (lower.includes('viền') || lower.startsWith('viền ')) return 'Viền';
  if (lower.includes('gấp') || lower.includes('kiểm')) return 'Gấp - Kiểm túi';
  if (lower.includes('chi tiết phụ')) return 'Chi tiết phụ';
  if (lower.includes('kích thước to') || lower.includes('hỗ trợ')) return 'Hỗ trợ kích thước to';
  return cleaned;
}

function classifyPhuTroSection(name: string): string {
  const lower = name.toLowerCase();
  if (/sửa |tháo,|viền lại khóa|viền lại 再|may mẫu|phối mẫu|sửa máy|dạy việc|lau sơn|^lệch|^sườn /.test(lower)) {
    return 'Sửa hàng & Hàng mẫu';
  }
  if (/kiểm|dò kim|kcs|nghiêm thu|nghiệm thu/.test(lower)) {
    return 'Kiểm hàng & Dò kim';
  }
  if (/tem|thẻ bài|cúc|khuy|đục .*lỗ|dập lỗ|đục lỗ/.test(lower)) {
    return 'Tem, Thẻ bài & Cúc';
  }
  if (/khóa|khoá|nhám|viền|quai|đáy|thảm|miếng pp|miếng lót|ống nhựa|cắt manh/.test(lower)) {
    return 'Phụ kiện, Khóa & Viền';
  }
  if (/gấp|lồng |đếm|bó |dán vỏ|hộp trưng bày|hộp dislay|đẩy đáy/.test(lower)) {
    return 'Gấp, Đếm & Đóng gói';
  }
  return 'Công đoạn phụ khác';
}

function classifyCatManhGroup(name: string): { subGroup: string; section: string } {
  const lower = name.toLowerCase();
  if (/may |dập nhiệt|ghim tấm xốp|cắt \+ may|cắt may/.test(lower)) {
    return { subGroup: 'May / Dập nhiệt tự động', section: /miệng/.test(lower) ? 'May miệng + Cắt' : /sườn/.test(lower) ? 'Dập nhiệt sườn' : 'Cắt & May / Dập nhiệt' };
  }
  if (/thân/.test(lower)) {
    return { subGroup: 'Cắt thân túi', section: /sang dấu/.test(lower) ? 'Sang dấu thân' : /cắt, xẻ/.test(lower) ? 'Thân túi (cắt, xẻ)' : 'Thân túi' };
  }
  if (/đáy|sườn|góc/.test(lower)) {
    return { subGroup: 'Cắt đáy & sườn', section: /sang dấu/.test(lower) ? 'Sang dấu đáy' : 'Đáy, sườn' };
  }
  if (/manh khóa|đáp khóa|dây |quai /.test(lower)) {
    return { subGroup: 'Manh khóa & Dây quai', section: /khóa/.test(lower) ? 'Manh khóa / Đáp khóa' : 'Dây / Quai xuất khẩu' };
  }
  return { subGroup: 'Cắt manh khác', section: 'Cắt manh đặc biệt' };
}

function classifyCatQuaiGroup(name: string, rawSection: string): { subGroup: string; section: string } {
  const lower = name.toLowerCase();
  if (/máy tự động/i.test(rawSection) || /dài <=|dài >/.test(lower)) {
    return { subGroup: 'Cắt quai tự động', section: 'Máy tự động cắt quai' };
  }
  if (/lọc |sang dấu/.test(lower)) {
    return { subGroup: 'Lọc manh & Sang dấu', section: /sang dấu/.test(lower) ? 'Sang dấu' : 'Lọc manh' };
  }
  if (/lồng khóa|lồng củ khóa/.test(lower)) {
    return { subGroup: 'Lồng khóa', section: 'Lồng khóa' };
  }
  if (/cắt |tở\+cắt/.test(lower)) {
    return { subGroup: 'Cắt dây, quai & nhám', section: /nhám/.test(lower) ? 'Cắt nhám' : /khóa|khoá/.test(lower) ? 'Cắt dây khóa' : 'Cắt dây quai' };
  }
  return { subGroup: 'Phụ trợ cắt quai', section: 'Đóng bao & Nhập kho' };
}

/**
 * Parser 2: May túi nhà máy (ĐƠN GIÁ MAY TÚI NM)
 */
function parseMayTuiNM(wb: XLSX.WorkBook, filename: string): ParsedWorkbookResult {
  const { visible, hidden } = getVisibleSheets(wb);
  const items: PriceItem[] = [];
  const notes: PriceNote[] = [];
  const warnings: ParseWarning[] = [];
  const parsedSheets: string[] = [];
  const detectedDate = extractDateFromText(filename);
  let sortOrder = 0;

  const sheetLabels: Record<string, string> = {
    'giá ống': 'Túi ống + Chắp sườn',
    'Giá viền OK': 'Túi viền',
    'túi khóa': 'Túi viền khóa',
    'phụ trợ1': 'Công đoạn phụ may túi',
  };

  for (const sheetName of visible) {
    const ws = wb.Sheets[sheetName];
    const rows = sheetToMatrix(ws);
    if (!rows.length) continue;

    let headerRowIdx = -1;
    let nameCol = 1;
    let workerCol = 2;
    let sellCol = 3;
    let unitCol = 4;
    let secondaryCol = -1;
    let secondaryLabel = '';

    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = rows[r] ?? [];
      // Must be a real table header row containing a price column (prevents matching sheet title rows!)
      const hasPriceHeader = row.some((cell) => {
        const h = cellSingleLine(cell).toLowerCase();
        return h.includes('đơn giá cn') || h.includes('giá bán') || h.includes('销售价') || h.includes('工人');
      });
      if (!hasPriceHeader) continue;

      for (let c = 0; c < Math.min(row.length, 10); c++) {
        const txt = cellSingleLine(row[c]).toLowerCase();
        if (txt.includes('tên công đoạn') || (txt.includes('工段') && c >= 1)) {
          headerRowIdx = r;
          nameCol = c;
          for (let k = c + 1; k < Math.min(row.length, 10); k++) {
            const h = cellSingleLine(row[k]).toLowerCase();
            if (h.includes('đơn giá cn') || h.includes('工人')) workerCol = k;
            else if (h.includes('giá bán') || h.includes('销售价')) sellCol = k;
            else if (h.includes('đvt') || h.includes('越盾')) unitCol = k;
            else if (h.includes('lục nam') || (k > unitCol && h.includes('đơn giá'))) {
              secondaryCol = k;
              secondaryLabel = cellSingleLine(row[k]);
            }
          }
          break;
        }
      }
      if (headerRowIdx >= 0) break;
    }

    if (headerRowIdx < 0) continue;

    const subGroup = sheetLabels[sheetName.trim()] ?? sheetName.trim();
    const isPhuTroSheet = sheetName.trim().toLowerCase().includes('phụ trợ');
    parsedSheets.push(sheetName);
    let currentSection = '';
    const seenKeys = new Set<string>();

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const col0 = cellSingleLine(row[0]);
      const name = cellSingleLine(row[nameCol]);
      const workerPrice = cellNum(row[workerCol]);
      const sellPrice = cellNum(row[sellCol]);
      const unit = cellSingleLine(row[unitCol]) || 'đ/túi';
      const secondaryPrice = secondaryCol >= 0 ? cellNum(row[secondaryCol]) : null;

      // Stop at signature footer
      if (/người lập|quản lý|người duyệt|制表/i.test(`${col0} ${name}`)) continue;

      if (
        isErrorCell(row[workerCol]) ||
        isErrorCell(row[sellCol]) ||
        (secondaryCol >= 0 && isErrorCell(row[secondaryCol]))
      ) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'error',
          message: `Lỗi công thức Excel tại dòng ${r + 1}${name ? `: ${name}` : ''}.`,
        });
        continue;
      }

      // Section header (Roman numeral I, II, III, IV, V...)
      if (/^[IVX]+\.?$/i.test(col0) && name && workerPrice === null && sellPrice === null) {
        currentSection = normalizeMaySection(`${col0}. ${name}`);
        continue;
      }

      // Skip inline group headings inside phụ trợ1 (no valid prices)
      if (workerPrice === null && sellPrice === null) {
        const text = [col0, name].filter(Boolean).join(' ').trim();
        if (isPhuTroSheet && (/kiểm côn trùng|kiểm hàng loại 2|sửa hàng|lương tổ trưởng|túi viền/i.test(text))) {
          continue;
        }
        if (text.length >= 12 && !/đơn giá này áp dụng/i.test(text)) {
          notes.push({
            sub_group: subGroup,
            note_text: text,
            sort_order: notes.length + 1,
          });
        } else if (/đơn giá này áp dụng/i.test(text)) {
          notes.push({
            sub_group: subGroup,
            note_text: text,
            sort_order: notes.length + 1,
          });
        }
        continue;
      }

      if (!name) continue;
      if (isPhuTroSheet && workerPrice === 0 && sellPrice === null) continue;

      const sectionLabel = isPhuTroSheet ? classifyPhuTroSection(name) : currentSection || 'Chung';

      const baseKey = `${normalizeKeySegment(subGroup)}|${normalizeKeySegment(sectionLabel)}|${normalizeKeySegment(name)}`;
      const itemKey = dedupeItemKey(baseKey, seenKeys, warnings, sheetName, r + 1, name);

      sortOrder += 1;
      items.push({
        category_code: 'may_tui_nm',
        item_key: itemKey,
        sub_group: subGroup,
        section: sectionLabel,
        item_code: col0,
        item_name: name,
        spec: '',
        gsm: null,
        width_cm: null,
        unit,
        currency: 'VND',
        worker_price: workerPrice,
        leader_price: null,
        sell_price: sellPrice ?? workerPrice,
        secondary_price: secondaryPrice,
        secondary_label: secondaryPrice !== null ? secondaryLabel : '',
        prev_sell_price: null,
        price_change_pct: null,
        sheet_effective_date: detectedDate ?? '',
        note: '',
        search_text: buildSearchText(subGroup, sectionLabel, col0, name, unit),
        sort_order: sortOrder,
      });
    }
  }

  return {
    categoryCode: 'may_tui_nm',
    items,
    notes,
    warnings,
    skippedHiddenSheets: hidden,
    parsedSheets,
    detectedEffectiveDate: detectedDate,
  };
}

/**
 * Parser 3: May túi gia công ngoài (Đơn giá gc may túi - may ngoài)
 */
function parseMayTuiNgoai(wb: XLSX.WorkBook, filename: string): ParsedWorkbookResult {
  const { visible, hidden } = getVisibleSheets(wb);
  const items: PriceItem[] = [];
  const notes: PriceNote[] = [];
  const warnings: ParseWarning[] = [];
  const parsedSheets: string[] = [];
  let detectedDate = extractDateFromText(filename);
  let sortOrder = 0;

  for (const sheetName of visible) {
    const ws = wb.Sheets[sheetName];
    const rows = sheetToMatrix(ws);
    if (!rows.length) continue;

    let headerRowIdx = -1;
    let nameCol = 1;
    let activePriceCol = -1;
    let prevPriceCol = -1;
    let noteCol = -1;
    let sheetDate = extractDateFromText(sheetName) ?? '';

    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = rows[r] ?? [];
      for (let c = 0; c < Math.min(row.length, 10); c++) {
        const txt = cellSingleLine(row[c]).toLowerCase();
        if (txt.includes('tên công đoạn') || (txt.includes('工段') && c >= 1)) {
          headerRowIdx = r;
          nameCol = c;
          for (let k = c + 1; k < Math.min(row.length, 12); k++) {
            const h = cellSingleLine(row[k]).toLowerCase();
            if (h.includes('ghi chú') || h.includes('note')) {
              noteCol = k;
            } else if (h.includes('áp dụng') || h.includes('ad từ') || h.includes('áp ')) {
              activePriceCol = k;
              const d = extractDateFromText(cellSingleLine(row[k]));
              if (d) sheetDate = d;
            } else if (h.includes('giá cũ')) {
              prevPriceCol = k;
            }
          }
          break;
        }
      }
      if (headerRowIdx >= 0) break;
    }

    if (headerRowIdx < 0 || activePriceCol < 0) continue;
    if (sheetDate && (!detectedDate || sheetDate > detectedDate)) detectedDate = sheetDate;

    const rawSub = sheetName.replace(/对比|01,04,2026/g, '').trim().toLowerCase();
    let subGroup = sheetName.replace(/对比|01,04,2026/g, '').trim() || sheetName.trim();
    if (rawSub.includes('hàng hộp')) subGroup = 'Túi hộp & Túi lạnh';
    else if (rawSub.includes('viền')) subGroup = 'Túi viền';
    else if (rawSub.includes('ống')) subGroup = 'Túi ống';

    parsedSheets.push(sheetName);
    let currentSection = '';
    const seenKeys = new Set<string>();

    // Capture notes above header
    for (let r = 0; r < headerRowIdx; r++) {
      const line = (rows[r] ?? []).map((v) => cellSingleLine(v)).filter(Boolean).join(' ');
      if (line.length > 20 && !/công ty tnhh/i.test(line)) {
        notes.push({ sub_group: subGroup, note_text: line, sort_order: notes.length + 1 });
      }
    }

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const col0 = cellSingleLine(row[0]);
      const name = cellSingleLine(row[nameCol]);
      const sellPrice = cellNum(row[activePriceCol]);
      const oldRefPrice = prevPriceCol >= 0 ? cellNum(row[prevPriceCol]) : null;
      const rowNote = noteCol >= 0 ? cellSingleLine(row[noteCol]) : '';

      if (isErrorCell(row[activePriceCol])) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'error',
          message: `Lỗi công thức Excel tại dòng ${r + 1}${name ? `: ${name}` : ''} (${cellStr(row[activePriceCol])}).`,
        });
        continue;
      }
      if (prevPriceCol >= 0 && isErrorCell(row[prevPriceCol])) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'warning',
          message: `Cột giá cũ tham chiếu bị lỗi công thức tại dòng ${r + 1}${name ? `: ${name}` : ''}.`,
        });
      }

      if (/^[IVX]+\.?$/i.test(col0) && name && sellPrice === null) {
        currentSection = normalizeMaySection(`${col0}. ${name}`);
        continue;
      }

      if (sellPrice === null) {
        const text = [col0, name].filter(Boolean).join(' ').trim();
        if (text.length >= 15 && !/người lập|quản lý/i.test(text)) {
          notes.push({ sub_group: subGroup, note_text: text, sort_order: notes.length + 1 });
        }
        continue;
      }

      if (!name) continue;

      const baseKey = `${normalizeKeySegment(subGroup)}|${normalizeKeySegment(currentSection)}|${normalizeKeySegment(name)}`;
      const itemKey = dedupeItemKey(baseKey, seenKeys, warnings, sheetName, r + 1, name);

      sortOrder += 1;
      items.push({
        category_code: 'may_tui_ngoai',
        item_key: itemKey,
        sub_group: subGroup,
        section: currentSection || 'Chung',
        item_code: col0,
        item_name: name,
        spec: '',
        gsm: null,
        width_cm: null,
        unit: 'đ/túi',
        currency: 'VND',
        worker_price: null,
        leader_price: null,
        sell_price: sellPrice,
        secondary_price: oldRefPrice,
        secondary_label: oldRefPrice !== null ? 'Giá cũ tham chiếu' : '',
        prev_sell_price: null,
        price_change_pct: null,
        sheet_effective_date: sheetDate || detectedDate || '',
        note: rowNote,
        search_text: buildSearchText(subGroup, currentSection, col0, name, rowNote),
        sort_order: sortOrder,
      });
    }
  }

  return {
    categoryCode: 'may_tui_ngoai',
    items,
    notes,
    warnings,
    skippedHiddenSheets: hidden,
    parsedSheets,
    detectedEffectiveDate: detectedDate,
  };
}

/**
 * Parser 4: Cắt manh túi (Đơn giá cắt manh túi)
 */
function parseCatManh(wb: XLSX.WorkBook, filename: string): ParsedWorkbookResult {
  const { visible, hidden } = getVisibleSheets(wb);
  const items: PriceItem[] = [];
  const notes: PriceNote[] = [];
  const warnings: ParseWarning[] = [];
  const parsedSheets: string[] = [];
  const detectedDate = extractDateFromText(filename);
  let sortOrder = 0;

  for (const sheetName of visible) {
    const ws = wb.Sheets[sheetName];
    const rows = sheetToMatrix(ws);
    if (!rows.length) continue;

    let headerRowIdx = -1;
    let prodCol = 1;
    let specCol = 2;
    let basePriceCol = 3;
    let leaderCol = 4;
    let workerCol = 5;
    let sellCol = 6;
    let unitCol = 7;

    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = rows[r] ?? [];
      for (let c = 0; c < Math.min(row.length, 10); c++) {
        const txt = cellSingleLine(row[c]).toLowerCase();
        if (txt.includes('sản phẩm') || txt.includes('产品名称')) {
          headerRowIdx = r;
          prodCol = c;
          for (let k = c + 1; k < Math.min(row.length, 10); k++) {
            const h = cellSingleLine(row[k]).toLowerCase();
            if (h.includes('khổ') || h.includes('长度')) specCol = k;
            else if (h.includes('tổ trưởng') || h.includes('组长')) leaderCol = k;
            else if (h.includes('đơn giá cn') || (h.includes('cn') && !h.includes('bán'))) workerCol = k;
            else if (h.includes('bán') || h.includes('销售')) sellCol = k;
            else if (h.includes('đvt') || h.includes('单位')) unitCol = k;
            else if (h.includes('đơn giá') && k < leaderCol) basePriceCol = k;
          }
          break;
        }
      }
      if (headerRowIdx >= 0) break;
    }

    if (headerRowIdx < 0) continue;
    parsedSheets.push(sheetName);
    let lastProductName = '';
    const seenKeys = new Set<string>();

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const col0 = cellSingleLine(row[0]);
      const rawProd = cellSingleLine(row[prodCol]);
      const spec = cellSingleLine(row[specCol]);
      const basePrice = cellNum(row[basePriceCol]);
      const leaderPrice = cellNum(row[leaderCol]);
      const workerPrice = cellNum(row[workerCol]);
      const sellPrice = cellNum(row[sellCol]);
      const unit = cellSingleLine(row[unitCol]) || 'đ/cái';

      if (/người lập|giám đốc|制表/i.test(`${col0} ${rawProd}`)) continue;

      if (
        isErrorCell(row[basePriceCol]) ||
        isErrorCell(row[leaderCol]) ||
        isErrorCell(row[workerCol]) ||
        isErrorCell(row[sellCol])
      ) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'error',
          message: `Lỗi công thức Excel tại dòng ${r + 1}${rawProd || lastProductName ? `: ${rawProd || lastProductName}` : ''}.`,
        });
        continue;
      }

      if (basePrice === null && workerPrice === null && sellPrice === null) {
        const text = [col0, rawProd, spec].filter(Boolean).join(' ').trim();
        if (text.length >= 12) {
          notes.push({ sub_group: '', note_text: text, sort_order: notes.length + 1 });
        }
        continue;
      }

      if (rawProd) {
        lastProductName = rawProd;
      }
      const productName = rawProd || lastProductName;
      if (!productName) continue;

      const { subGroup, section } = classifyCatManhGroup(productName);
      const fullSpec = spec ? `Khổ ${spec} cm` : '';
      const baseKey = `CAT_MANH|${normalizeKeySegment(productName)}|${normalizeKeySegment(spec || 'DEFAULT')}`;
      const itemKey = dedupeItemKey(baseKey, seenKeys, warnings, sheetName, r + 1, `${productName}${fullSpec ? ` (${fullSpec})` : ''}`);

      sortOrder += 1;
      items.push({
        category_code: 'cat_manh',
        item_key: itemKey,
        sub_group: subGroup,
        section,
        item_code: col0,
        item_name: productName,
        spec: fullSpec,
        gsm: null,
        width_cm: null,
        unit,
        currency: 'VND',
        worker_price: workerPrice ?? basePrice,
        leader_price: leaderPrice,
        sell_price: sellPrice ?? workerPrice ?? basePrice,
        secondary_price: basePrice,
        secondary_label: basePrice !== null && basePrice !== workerPrice ? 'ĐG cơ bản' : '',
        prev_sell_price: null,
        price_change_pct: null,
        sheet_effective_date: detectedDate ?? '',
        note: '',
        search_text: buildSearchText('Cắt manh', subGroup, section, productName, fullSpec, spec, unit),
        sort_order: sortOrder,
      });
    }
  }

  return {
    categoryCode: 'cat_manh',
    items,
    notes,
    warnings,
    skippedHiddenSheets: hidden,
    parsedSheets,
    detectedEffectiveDate: detectedDate,
  };
}

/**
 * Parser 5: Cắt quai túi (cắt quai)
 */
function parseCatQuai(wb: XLSX.WorkBook, filename: string): ParsedWorkbookResult {
  const { visible, hidden } = getVisibleSheets(wb);
  const items: PriceItem[] = [];
  const notes: PriceNote[] = [];
  const warnings: ParseWarning[] = [];
  const parsedSheets: string[] = [];
  const detectedDate = extractDateFromText(filename);
  let sortOrder = 0;

  for (const sheetName of visible) {
    const ws = wb.Sheets[sheetName];
    const rows = sheetToMatrix(ws);
    if (!rows.length) continue;

    let headerRowIdx = -1;
    let nameCol = 1;
    let baseCol = 2;
    let leaderCol = 5;
    let workerCol = 6;
    let sellCol = 7;

    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = rows[r] ?? [];
      for (let c = 0; c < Math.min(row.length, 10); c++) {
        const txt = cellSingleLine(row[c]).toLowerCase();
        if (txt.includes('nội dung') || txt.includes('内容')) {
          headerRowIdx = r;
          nameCol = c;
          for (let k = c + 1; k < Math.min(row.length, 10); k++) {
            const h = cellSingleLine(row[k]).toLowerCase();
            if (h.includes('tổ trưởng')) leaderCol = k;
            else if (h.includes('đơn giá cn')) workerCol = k;
            else if (h.includes('bán') || h.includes('销售')) sellCol = k;
            else if (h.includes('đơn giá') && k < leaderCol) baseCol = k;
          }
          break;
        }
      }
      if (headerRowIdx >= 0) break;
    }

    if (headerRowIdx < 0) continue;
    parsedSheets.push(sheetName);
    let currentSection = 'Máy tự động cắt quai';
    const seenKeys = new Set<string>();

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const col0 = cellSingleLine(row[0]);
      const name = cellSingleLine(row[nameCol]);
      const basePrice = cellNum(row[baseCol]);
      const leaderPrice = cellNum(row[leaderCol]);
      const workerPrice = cellNum(row[workerCol]);
      const sellPrice = cellNum(row[sellCol]);

      if (/người lập|quản lý|người duyệt|制表/i.test(`${col0} ${name}`)) continue;

      if (
        isErrorCell(row[baseCol]) ||
        isErrorCell(row[leaderCol]) ||
        isErrorCell(row[workerCol]) ||
        isErrorCell(row[sellCol])
      ) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'error',
          message: `Lỗi công thức Excel tại dòng ${r + 1}${name ? `: ${name}` : ''}.`,
        });
        continue;
      }

      if (basePrice === null && workerPrice === null && sellPrice === null) {
        const text = [col0, name].filter(Boolean).join(' ').trim();
        if (/các loại khác|其他的工段/i.test(text)) {
          currentSection = text;
        } else if (text.length >= 10) {
          notes.push({ sub_group: '', note_text: text, sort_order: notes.length + 1 });
        }
        continue;
      }

      if (!name) continue;
      const { subGroup, section } = classifyCatQuaiGroup(name, currentSection);
      const baseKey = `CAT_QUAI|${normalizeKeySegment(subGroup)}|${normalizeKeySegment(name)}`;
      const itemKey = dedupeItemKey(baseKey, seenKeys, warnings, sheetName, r + 1, name);

      const unit = /giờ/i.test(name) ? 'đ/giờ' : 'đ/cái';
      sortOrder += 1;
      items.push({
        category_code: 'cat_quai',
        item_key: itemKey,
        sub_group: subGroup,
        section,
        item_code: col0,
        item_name: name,
        spec: '',
        gsm: null,
        width_cm: null,
        unit,
        currency: 'VND',
        worker_price: workerPrice ?? basePrice,
        leader_price: leaderPrice,
        sell_price: sellPrice ?? workerPrice ?? basePrice,
        secondary_price: basePrice,
        secondary_label: basePrice !== null && basePrice !== workerPrice ? 'ĐG cơ bản' : '',
        prev_sell_price: null,
        price_change_pct: null,
        sheet_effective_date: detectedDate ?? '',
        note: '',
        search_text: buildSearchText('Cắt quai', subGroup, section, name, unit),
        sort_order: sortOrder,
      });
    }
  }

  return {
    categoryCode: 'cat_quai',
    items,
    notes,
    warnings,
    skippedHiddenSheets: hidden,
    parsedSheets,
    detectedEffectiveDate: detectedDate,
  };
}

/**
 * Parser 6: Thùng Carton 5 lớp (Bảng tính thùng carton)
 */
function parseThungCarton(wb: XLSX.WorkBook, filename: string): ParsedWorkbookResult {
  const { visible, hidden } = getVisibleSheets(wb);
  const items: PriceItem[] = [];
  const notes: PriceNote[] = [];
  const warnings: ParseWarning[] = [];
  const parsedSheets: string[] = [];
  const detectedDate = extractDateFromText(filename);
  let sortOrder = 0;

  for (const sheetName of visible) {
    const ws = wb.Sheets[sheetName];
    const rows = sheetToMatrix(ws);
    if (!rows.length) continue;

    let headerRowIdx = -1;
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = rows[r] ?? [];
      if (row.some((v) => /số pc\/thùng|rộng/i.test(cellSingleLine(v)))) {
        headerRowIdx = r;
        break;
      }
    }
    if (headerRowIdx < 0) continue;
    parsedSheets.push(sheetName);

    // Formula note in row 0
    const formulaLine = cellSingleLine(rows[0]?.[0]);
    if (formulaLine) {
      notes.push({ sub_group: sheetName.trim(), note_text: formulaLine, sort_order: 1 });
    }
    const seenKeys = new Set<string>();

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const stt = cellSingleLine(row[0]);
      const pcLabel = cellSingleLine(row[2]);
      if (!pcLabel || !/pc/i.test(pcLabel)) continue;

      const w = cellNum(row[3]);
      const l = cellNum(row[4]);
      const h = cellNum(row[5]);
      const m2 = cellNum(row[6]);
      const pricePerM2 = cellNum(row[7]);
      const boxVat = cellNum(row[9]);
      const labor = cellNum(row[10]);
      const totalPerBag = cellNum(row[15]);

      if (
        isErrorCell(row[7]) ||
        isErrorCell(row[9]) ||
        isErrorCell(row[10]) ||
        isErrorCell(row[15]) ||
        row[8] === 'x'
      ) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'error',
          message: `Dòng ${r + 1} (${pcLabel}) bị lỗi công thức Excel (#VALUE! hoặc giá trị "x") — tạm tính lại từ m² × đơn giá.`,
        });
      }

      // Compute fallback if Excel had #VALUE!
      let computedTotalPerBag = totalPerBag;
      let computedBoxVat = boxVat;
      const qtyNum = cellNum(row[12]) ?? cellNum(pcLabel.replace(/[^\d.]/g, ''));
      if (computedBoxVat === null && m2 !== null && pricePerM2 !== null) {
        computedBoxVat = Math.round(m2 * pricePerM2 * 1.1);
      }
      if (computedTotalPerBag === null && computedBoxVat !== null && labor !== null && qtyNum) {
        computedTotalPerBag = Math.round((computedBoxVat + labor) / qtyNum + 10);
      }

      const spec = `${w ?? '?'}m × ${l ?? '?'}m × ${h ?? '?'}m (${m2 ? m2.toFixed(3) : '?'} m²)`;
      const baseKey = `CARTON_${normalizeKeySegment(sheetName)}|${normalizeKeySegment(pcLabel)}`;
      const itemKey = dedupeItemKey(baseKey, seenKeys, warnings, sheetName, r + 1, `Thùng ${pcLabel}`);
      sortOrder += 1;
      items.push({
        category_code: 'thung_carton',
        item_key: itemKey,
        sub_group: `Thùng Carton ${sheetName.trim()}`,
        section: 'Đóng gói thùng carton',
        item_code: stt,
        item_name: `Thùng ${pcLabel}`,
        spec,
        gsm: null,
        width_cm: null,
        unit: 'đ/túi',
        currency: 'VND',
        worker_price: labor !== null ? Math.round(labor) : null,
        leader_price: null,
        sell_price: computedTotalPerBag !== null ? Math.round(computedTotalPerBag) : null,
        secondary_price: computedBoxVat !== null ? Math.round(computedBoxVat) : null,
        secondary_label: 'Vỏ thùng (có VAT)',
        prev_sell_price: null,
        price_change_pct: null,
        sheet_effective_date: detectedDate ?? '',
        note: `Đơn giá giấy: ${pricePerM2?.toLocaleString('vi-VN') ?? '?'} đ/m² · Băng dính: 10đ/túi`,
        search_text: buildSearchText('Thùng carton', sheetName, pcLabel, spec),
        sort_order: sortOrder,
      });
    }
  }

  return {
    categoryCode: 'thung_carton',
    items,
    notes,
    warnings,
    skippedHiddenSheets: hidden,
    parsedSheets,
    detectedEffectiveDate: detectedDate,
  };
}

/**
 * Parser 7: Chi phí LCL & Air Shipment
 */
function parseChiPhiXNK(wb: XLSX.WorkBook, filename: string): ParsedWorkbookResult {
  const { visible, hidden } = getVisibleSheets(wb);
  const items: PriceItem[] = [];
  const notes: PriceNote[] = [];
  const warnings: ParseWarning[] = [];
  const parsedSheets: string[] = [];
  const detectedDate = extractDateFromText(filename);
  let sortOrder = 0;

  for (const sheetName of visible) {
    const ws = wb.Sheets[sheetName];
    const rows = sheetToMatrix(ws);
    if (!rows.length) continue;
    parsedSheets.push(sheetName);

    let currentGroup = 'AIR SHIPMENT';
    const seenKeys = new Set<string>();
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const col0 = cellSingleLine(row[0]);
      const col1 = cellSingleLine(row[1]);
      if (/air shipment/i.test(col1)) {
        currentGroup = 'AIR SHIPMENT';
        continue;
      }
      if (/lcl shipment/i.test(col1)) {
        currentGroup = 'LCL SHIPMENT';
        continue;
      }
      if (!/^\d+$/.test(col0) || !col1) continue;

      const currency = cellSingleLine(row[2]) || 'USD';
      const rawFee = row[3];
      if (isErrorCell(rawFee)) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'error',
          message: `Lỗi công thức Excel tại dòng ${r + 1} (${col1}): ${cellStr(rawFee)}.`,
        });
        continue;
      }
      const feeNum = cellNum(rawFee);
      const feeText = feeNum === null ? cellSingleLine(rawFee) : '';
      const unit = cellSingleLine(row[4]) || 'per shipment';
      const note = [feeText, cellSingleLine(row[5])].filter(Boolean).join(' · ');

      const baseKey = `XNK|${normalizeKeySegment(currentGroup)}|${normalizeKeySegment(col1)}`;
      const itemKey = dedupeItemKey(baseKey, seenKeys, warnings, sheetName, r + 1, col1);
      sortOrder += 1;
      items.push({
        category_code: 'chi_phi_xnk',
        item_key: itemKey,
        sub_group: currentGroup,
        section: currentGroup,
        item_code: col0,
        item_name: col1,
        spec: unit,
        gsm: null,
        width_cm: null,
        unit: `${currency} / ${unit}`,
        currency,
        worker_price: null,
        leader_price: null,
        sell_price: feeNum,
        secondary_price: null,
        secondary_label: '',
        prev_sell_price: null,
        price_change_pct: null,
        sheet_effective_date: detectedDate ?? '',
        note,
        search_text: buildSearchText(currentGroup, col1, currency, unit, note),
        sort_order: sortOrder,
      });
    }
  }

  return {
    categoryCode: 'chi_phi_xnk',
    items,
    notes,
    warnings,
    skippedHiddenSheets: hidden,
    parsedSheets,
    detectedEffectiveDate: detectedDate,
  };
}

/**
 * Parser 8: Standard NVL phụ trợ / Bao tấn / VM bao Excel Template
 * Supports BOTH:
 * - New 11-col standard format:
 *   Nhóm | Mục / Loại | Mã / STT | Tên mặt hàng | Quy cách | Đơn vị | Giá CN / Cơ bản | Giá bán / Chính | Giá phụ | Nhãn giá phụ | Ghi chú
 * - Legacy 9-col format:
 *   Nhóm | Mã / STT | Tên mặt hàng | Quy cách | Đơn vị | Giá bán | Giá phụ | Nhãn giá phụ | Ghi chú
 */
function parseStandardTemplate(
  wb: XLSX.WorkBook,
  categoryCode: string,
  filename: string
): ParsedWorkbookResult {
  const { visible, hidden } = getVisibleSheets(wb);
  const items: PriceItem[] = [];
  const notes: PriceNote[] = [];
  const warnings: ParseWarning[] = [];
  const parsedSheets: string[] = [];
  const detectedDate = extractDateFromText(filename);
  let sortOrder = 0;

  for (const sheetName of visible) {
    const ws = wb.Sheets[sheetName];
    const rows = sheetToMatrix(ws);
    if (rows.length < 2) continue;

    // Notes sheet
    if (/ghi chú|ghichu|quy định|notes/i.test(sheetName)) {
      for (let r = 1; r < rows.length; r++) {
        const sub = cellSingleLine(rows[r]?.[0]) || 'Chung';
        const txt = cellSingleLine(rows[r]?.[1] ?? rows[r]?.[0]);
        if (txt && !/^điền quy định phụ phí/i.test(txt)) {
          notes.push({ sub_group: sub, note_text: txt, sort_order: notes.length + 1 });
        }
      }
      continue;
    }

    parsedSheets.push(sheetName);
    const headerRow = (rows[0] ?? []).map((v) => cellSingleLine(v).toLowerCase());
    const is11Col = headerRow.length >= 10 || headerRow.some((h) => h.includes('mục') || h.includes('giá cn'));
    const seenKeys = new Set<string>();

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      let subGroup = '';
      let section = '';
      let itemCode = '';
      let itemName = '';
      let spec = '';
      let unit = 'đ/kg';
      let workerPrice: number | null = null;
      let sellPrice: number | null = null;
      let secondaryPrice: number | null = null;
      let secondaryLabel = '';
      let note = '';

      let rawWorker: unknown = null;
      let rawSell: unknown = null;
      let rawSecondary: unknown = null;

      if (is11Col) {
        subGroup = cellSingleLine(row[0]) || sheetName.trim();
        section = cellSingleLine(row[1]) || subGroup;
        itemCode = cellSingleLine(row[2]);
        itemName = cellSingleLine(row[3]);
        spec = cellSingleLine(row[4]);
        unit = cellSingleLine(row[5]) || 'đ/kg';
        rawWorker = row[6];
        rawSell = row[7];
        rawSecondary = row[8];
        workerPrice = cellPrice(rawWorker);
        sellPrice = cellPrice(rawSell);
        secondaryPrice = cellPrice(rawSecondary);
        secondaryLabel = cellSingleLine(row[9]);
        note = cellSingleLine(row[10]);
      } else {
        subGroup = cellSingleLine(row[0]) || sheetName.trim();
        section = subGroup;
        itemCode = cellSingleLine(row[1]);
        itemName = cellSingleLine(row[2]);
        spec = cellSingleLine(row[3]);
        unit = cellSingleLine(row[4]) || 'đ/kg';
        rawSell = row[5];
        rawSecondary = row[6];
        sellPrice = cellPrice(rawSell);
        secondaryPrice = cellPrice(rawSecondary);
        secondaryLabel = cellSingleLine(row[7]);
        note = cellSingleLine(row[8]);
      }

      if (!itemName) continue;
      if (isErrorCell(rawWorker) || isErrorCell(rawSell) || isErrorCell(rawSecondary)) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'error',
          message: `Dòng ${r + 1} (${itemName}) bị lỗi công thức Excel ở cột đơn giá — đã bỏ qua.`,
        });
        continue;
      }
      if (
        hasInvalidPriceText(rawWorker, workerPrice) ||
        hasInvalidPriceText(rawSell, sellPrice) ||
        hasInvalidPriceText(rawSecondary, secondaryPrice)
      ) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'error',
          message: `Dòng ${r + 1} (${itemName}) có ô đơn giá không phải số hợp lệ — hãy kiểm tra lại trong Excel.`,
        });
        continue;
      }
      if (sellPrice === null && secondaryPrice === null && workerPrice === null) {
        warnings.push({
          sheet: sheetName,
          row: r + 1,
          level: 'warning',
          message: `Dòng ${r + 1} (${itemName}) không có đơn giá hợp lệ — đã bỏ qua.`,
        });
        continue;
      }

      const baseKey = `${normalizeKeySegment(categoryCode)}|${normalizeKeySegment(subGroup)}|${normalizeKeySegment(section)}|${normalizeKeySegment(itemName)}|${normalizeKeySegment(spec || 'STD')}`;
      const itemKey = dedupeItemKey(baseKey, seenKeys, warnings, sheetName, r + 1, itemName);

      sortOrder += 1;
      items.push({
        category_code: categoryCode,
        item_key: itemKey,
        sub_group: subGroup,
        section,
        item_code: itemCode,
        item_name: itemName,
        spec,
        gsm: null,
        width_cm: null,
        unit,
        currency: 'VND',
        worker_price: workerPrice,
        leader_price: null,
        sell_price: sellPrice ?? secondaryPrice ?? workerPrice,
        secondary_price: secondaryPrice,
        secondary_label: secondaryLabel,
        prev_sell_price: null,
        price_change_pct: null,
        sheet_effective_date: detectedDate ?? '',
        note,
        search_text: buildSearchText(subGroup, section, itemCode, itemName, spec, unit, note),
        sort_order: sortOrder,
      });
    }
  }

  return {
    categoryCode,
    items,
    notes,
    warnings,
    skippedHiddenSheets: hidden,
    parsedSheets,
    detectedEffectiveDate: detectedDate,
  };
}

/**
 * Main Entrypoint: Parse an Excel ArrayBuffer for the chosen category
 */
export function parseExcelBuffer(
  buffer: ArrayBuffer,
  categoryCode: string,
  filename: string
): ParsedWorkbookResult {
  const wb = XLSX.read(buffer, { type: 'array' });

  switch (categoryCode) {
    case 'manh_xk':
    case 'manh_tb':
      return parseManhWorkbook(wb, categoryCode, filename);
    case 'may_tui_nm':
      return parseMayTuiNM(wb, filename);
    case 'may_tui_ngoai':
      return parseMayTuiNgoai(wb, filename);
    case 'cat_manh':
      return parseCatManh(wb, filename);
    case 'cat_quai':
      return parseCatQuai(wb, filename);
    case 'thung_carton':
      return parseThungCarton(wb, filename);
    case 'chi_phi_xnk':
      return parseChiPhiXNK(wb, filename);
    default:
      return parseStandardTemplate(wb, categoryCode, filename);
  }
}
