import * as XLSX from 'xlsx';

const HEADERS = [
  'Nhóm',
  'Mã / STT',
  'Tên mặt hàng (Việt - Trung)',
  'Quy cách',
  'Đơn vị',
  'Giá bán (Chính / Loại A)',
  'Giá phụ (Loại AB / Khác)',
  'Nhãn giá phụ',
  'Ghi chú',
];

const SAMPLE_DATA: Record<string, unknown[][]> = {
  nvl_quai: [
    ['Quai màu', '1', 'Đỏ 485C (红色)', 'Quai túi màu', 'đ/kg', 58400, 56400, 'Loại AB', 'Đơn tối thiểu 500kg (Loại A), 1000kg (Loại AB)'],
    ['Quai màu', '2', 'Đỏ 193C (红色)', 'Quai túi màu', 'đ/kg', 58900, 56900, 'Loại AB', ''],
    ['Quai màu', '3', 'Xanh lá 348C (绿色)', 'Quai túi màu', 'đ/kg', 58900, 55700, 'Loại AB', ''],
    ['Quai trắng/đen', '4', 'Trắng A (白色)', 'Quai trắng', 'đ/kg', 55800, null, '', 'Không định mức tối thiểu'],
    ['Quai trắng/đen', '5', 'Đen AB (黑色)', 'Quai đen', 'đ/kg', 48400, null, '', 'Không sản xuất hàng B nữa vì phai màu'],
  ],
  nvl_vkd_pe: [
    ['Bóng LDPE (Ko VAT)', '1', 'LDPE - PT (普通再生料)', 'Tái sinh', 'đ/kg', 32500, 33100, 'Giá cũ', 'Miền Bắc'],
    ['Bóng LDPE (Ko VAT)', '2', 'LDPE - 50% Nguyên Sinh (50% 新料)', '50% NS', 'đ/kg', 39800, 41300, 'Giá cũ', ''],
    ['Bóng LDPE (Ko VAT)', '3', 'LDPE - 70% Nguyên Sinh (70% 新料)', '70% NS', 'đ/kg', 43600, 45600, 'Giá cũ', ''],
    ['Bóng LDPE (Ko VAT)', '4', 'LDPE - 90% Nguyên Sinh (90% 新料)', '90% NS', 'đ/kg', 47300, 50000, 'Giá cũ', ''],
    ['Bóng LDPE (Ko VAT)', '5', 'LDPE - 100% Nguyên Sinh (100% 新料)', '100% NS', 'đ/kg', 49200, 52000, 'Giá cũ', ''],
  ],
  nvl_opp: [
    ['Màng bóng 15µm', '1', 'In 1 đến 2 màu (一色到两色)', 'Tiêu chuẩn (ko in nền)', 'đ/m²', 1650, 1700, 'Màng mờ 15µm (+50đ)', 'Màng OPP 18µm = OPP 15µm + 150đ/m²'],
    ['Màng bóng 15µm', '2', 'In 3 đến 4 màu (三色到四色)', 'Tiêu chuẩn (ko in nền)', 'đ/m²', 1770, 1820, 'Màng mờ 15µm (+50đ)', ''],
    ['Màng bóng 15µm', '3', 'In 5 đến 6 màu (五色到六色)', 'Tiêu chuẩn (ko in nền)', 'đ/m²', 1860, 1910, 'Màng mờ 15µm (+50đ)', ''],
    ['Màng bóng 15µm', '4', 'In 7 đến 8 màu (七色到八色)', 'Tiêu chuẩn (ko in nền)', 'đ/m²', 1960, 2010, 'Màng mờ 15µm (+50đ)', ''],
  ],
};

export function downloadStandardExcelTemplate(categoryCode: string, categoryName: string): void {
  const rows = [HEADERS, ...(SAMPLE_DATA[categoryCode] ?? SAMPLE_DATA.nvl_quai)];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 22 },
    { wch: 10 },
    { wch: 36 },
    { wch: 22 },
    { wch: 10 },
    { wch: 20 },
    { wch: 20 },
    { wch: 18 },
    { wch: 36 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'BangGia');
  const safeName = categoryName.replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(wb, `Mau_Nhap_${categoryCode}_${safeName}.xlsx`);
}
