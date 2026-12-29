import * as XLSX from 'xlsx';
import type { DiffItemPreview, PriceItem, PriceNote } from '@/types';
import { todayIso } from './text';

/**
 * Unified 11-column Standard Excel Template shared 1:1 with `parseStandardTemplate`
 * in `src/lib/excelParsers.ts`.
 * Users simply download the template (pre-filled with current prices if available),
 * edit any values in Excel, and upload it straight back in the Admin tab.
 */
export const STANDARD_TEMPLATE_HEADERS = [
  'Nhóm',
  'Mục / Loại',
  'Mã / STT',
  'Tên mặt hàng (Việt - Trung)',
  'Quy cách',
  'Đơn vị',
  'Giá CN / Cơ bản',
  'Giá bán / Chính (Loại A / Đen)',
  'Giá phụ (Loại AB / Trắng / Khác)',
  'Nhãn giá phụ',
  'Ghi chú',
];

export const STANDARD_TEMPLATE_CATEGORIES = new Set([
  'nvl_quai',
  'nvl_vkd_pe',
  'nvl_opp',
  'bao_tan_may',
  'bao_tan_cat_ep',
  'vm_bao_ngoai',
  'bao_th',
]);

/** Made-up round prices: they only show the layout, real prices must not be in this repo. */
const DEFAULT_SAMPLES: Record<string, unknown[][]> = {
  nvl_quai: [
    ['Quai màu', 'Bảng giá quai', '1', '红色 / ĐỎ 485C', 'Quai túi màu', 'đ/kg', null, 20000, 19000, 'Loại AB', ''],
    ['Quai trắng & đen', 'Bảng giá quai', '13', '白色 / Trắng A', 'Quai trắng', 'đ/kg', null, 20000, null, '', 'Không định mức tối thiểu'],
  ],
  nvl_vkd_pe: [
    ['VKD Loại A', 'Loại A', '1', 'A', 'Vải không dệt', 'đ/kg', null, 20000, 19000, 'Màu trắng', 'Cột Giá bán = Màu đen'],
    ['Bóng PE (LDPE)', 'LDPE', '1', 'LDPE-PT', 'LDPE - PT / 普通 (再生料)', 'đ/kg', null, 20000, null, '', 'Không VAT — Miền Bắc'],
  ],
  nvl_opp: [
    ['1 đến 2 màu', 'Màng bóng 15µm', '1', 'Tiêu chuẩn (ko nền trắng)', 'In 1–2 màu', 'đ/m²', null, 1000, 1100, 'Màng 18µm', ''],
  ],
  bao_tan_may: [
    ['Bạt tấm', '1. Bạt tấm', '1', 'Gấp + bó (折, 捆)', 'Bạt tấm', 'đ/tấm', 1000, 1000, null, '', ''],
  ],
  bao_tan_cat_ep: [
    ['Cắt manh bao tấn', 'Cắt manh bao tấn', '1', 'Bao tấn đáy tròn khoét đáy + khoét miệng', '', 'đ/bộ', 1000, 1000, null, '', ''],
    ['Ép bao tấn', 'Ép bao tấn', '1', 'Ép bao tấn vàng', '1 lần ép', 'đ/bao', 1000, 1000, null, '', ''],
  ],
  vm_bao_ngoai: [
    ['Bao XK luồn dây vm', 'Viền miệng ngoài', '1', 'Bao XK luồn dây vm', 'Khổ 48-50 cm', 'đ/cái', 1000, 1500, 500, 'CP khác', 'Tổng = VM ngoài + CP khác'],
  ],
  bao_th: [
    ['III.1 May miệng', 'May miệng chỉ PP hàng chợ', '1', 'May miệng chỉ PP hàng chợ (≤ 49 cm)', 'Khổ ≤ 49 cm', 'đ/cái', null, 1000, null, '', 'Giá minh họa — tải mẫu hiện hành để lấy số thật'],
    ['VII. Ghép màng OPP', 'Ghép màng OPP', '1', 'Ghép màng OPP (túi siêu thị / bao / VKD)', 'Nhựa ghép 13 gsm', 'đ/m²', null, 1000, null, '', ''],
  ],
};

export function buildStandardExcelWorkbook(
  categoryCode: string,
  _categoryName: string,
  currentItems: PriceItem[] = [],
  currentNotes: PriceNote[] = []
): XLSX.WorkBook {
  const dataRows: unknown[][] =
    currentItems.length > 0
      ? currentItems.map((it) => [
          it.sub_group,
          it.section,
          it.item_code,
          it.item_name,
          it.spec,
          it.unit,
          it.worker_price,
          it.sell_price,
          it.secondary_price,
          it.secondary_label,
          it.note,
        ])
      : DEFAULT_SAMPLES[categoryCode] ?? DEFAULT_SAMPLES.nvl_quai;

  const ws = XLSX.utils.aoa_to_sheet([STANDARD_TEMPLATE_HEADERS, ...dataRows]);
  ws['!cols'] = [
    { wch: 22 },
    { wch: 26 },
    { wch: 10 },
    { wch: 42 },
    { wch: 24 },
    { wch: 11 },
    { wch: 16 },
    { wch: 22 },
    { wch: 22 },
    { wch: 18 },
    { wch: 36 },
  ];

  // Auto-filter on header row for easy editing in Excel
  ws['!autofilter'] = { ref: `A1:K${Math.max(2, dataRows.length + 1)}` };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'BangGia');

  // Attach notes sheet so MOQ / surcharge rules are preserved cleanly
  const noteRows: unknown[][] =
    currentNotes.length > 0
      ? [['Nhóm', 'Nội dung quy định / ghi chú'], ...currentNotes.map((n) => [n.sub_group, n.note_text])]
      : [['Nhóm', 'Nội dung quy định / ghi chú'], ['Chung', 'Điền quy định phụ phí / ghi chú tại đây (có thể để trống).']];
  const wsNotes = XLSX.utils.aoa_to_sheet(noteRows);
  wsNotes['!cols'] = [{ wch: 24 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, wsNotes, 'GhiChu');

  return wb;
}

export function downloadStandardExcelTemplate(
  categoryCode: string,
  categoryName: string,
  currentItems: PriceItem[] = [],
  currentNotes: PriceNote[] = []
): void {
  const wb = buildStandardExcelWorkbook(categoryCode, categoryName, currentItems, currentNotes);
  const safeName = categoryCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  const dateTag = todayIso();
  XLSX.writeFile(wb, `Mau_Chuan_${safeName}_${dateTag}.xlsx`);
}

const DIFF_STATUS_LABEL: Record<DiffItemPreview['status'], string> = {
  added: 'Mới thêm',
  increased: 'Tăng giá',
  decreased: 'Giảm giá',
  other: 'Đổi giá CN / phụ / ĐVT',
  removed: 'Bị gỡ bỏ',
  unchanged: 'Không đổi',
};

export function exportDiffToExcel(
  categoryCode: string,
  versionLabel: string,
  rows: DiffItemPreview[]
): void {
  const headers = [
    'Trạng thái',
    'Nhóm',
    'Hạng mục',
    'Quy cách',
    'ĐVT',
    'Tiền tệ',
    'Giá cũ',
    'Giá mới',
    'Biến động (%)',
    'Biến động lớn nhất (%)',
    'Chi tiết thay đổi khác',
  ];
  const data = rows.map((r) => [
    DIFF_STATUS_LABEL[r.status] ?? r.status,
    r.sub_group,
    r.item_name,
    r.spec,
    r.unit,
    r.currency ?? 'VND',
    r.old_price,
    r.new_price,
    r.change_pct,
    r.max_change_pct,
    r.detail ?? '',
  ]);
  const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
  ws['!cols'] = [
    { wch: 20 },
    { wch: 22 },
    { wch: 38 },
    { wch: 24 },
    { wch: 12 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
    { wch: 40 },
  ];
  ws['!autofilter'] = { ref: `A1:K${Math.max(2, data.length + 1)}` };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DoiChieuGia');
  const safeCat = categoryCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeVer = (versionLabel || todayIso()).replace(/[^\w\-]+/g, '_').slice(0, 32);
  XLSX.writeFile(wb, `Doi_Chieu_${safeCat}_${safeVer}.xlsx`);
}
