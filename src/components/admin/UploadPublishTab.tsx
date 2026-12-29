import React, { useMemo, useState } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  FileText,
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  Download,
  TrendingUp,
  TrendingDown,
  PlusCircle,
  MinusCircle,
  Loader2,
  Rocket,
  Edit3,
  Search,
  Clock,
} from 'lucide-react';
import type {
  DiffItemPreview,
  DocGroup,
  ParsedWorkbookResult,
  PriceCategory,
  PriceItem,
  PriceNote,
} from '@/types';
import { parseExcelBuffer } from '@/lib/excelParsers';
import { computePriceDiff, countZeroPriceItems, sortByChange } from '@/lib/diffEngine';
import {
  downloadStandardExcelTemplate,
  exportDiffToExcel,
  STANDARD_TEMPLATE_CATEGORIES,
} from '@/lib/excelTemplates';
import { publishNewPriceVersion, uploadVaultDocument } from '@/lib/dataService';
import { itemToQuickRow, quickRowsToItems, type QuickRow } from '@/lib/quickEdit';
import {
  buildVaultDocTitle,
  categoryGroupToDocGroup,
  formatDateVN,
  formatMoney,
  formatPct,
  removeVietnameseTones,
  todayIso,
} from '@/lib/text';

const DOC_GROUP_LABELS: Record<DocGroup, string> = {
  manh_nvl: 'Manh & NVL',
  gia_cong: 'Đơn giá Gia công',
  quy_dinh: 'Quy định & Tiêu chuẩn',
  tham_khao: 'Tham khảo (Carton, LCL/Air)',
};

interface UploadPublishTabProps {
  categories: PriceCategory[];
  itemsByVersion: Record<string, PriceItem[]>;
  notesByVersion: Record<string, PriceNote[]>;
  userId: string;
  onPublished: (categoryCode: string) => Promise<void>;
}

/** Biến động từ mức này trở lên phải được Admin xác nhận trước khi phát hành */
const RISKY_CHANGE_PCT = 30;
const RISKY_REMOVED_RATIO = 0.2;
const DIFF_PAGE_SIZE = 100;

const isBigPriceMove = (r: DiffItemPreview) =>
  r.max_change_pct !== null && Math.abs(r.max_change_pct) >= RISKY_CHANGE_PCT;
const isRisky = (r: DiffItemPreview) =>
  isBigPriceMove(r) || r.new_price === 0 || Boolean(r.unit_changed);

export const UploadPublishTab: React.FC<UploadPublishTabProps> = ({
  categories,
  itemsByVersion,
  notesByVersion,
  userId,
  onPublished,
}) => {
  const [categoryCode, setCategoryCode] = useState(categories[0]?.code ?? 'manh_xk');
  const [mode, setMode] = useState<'excel' | 'quick'>('excel');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedWorkbookResult | null>(null);
  const [versionLabel, setVersionLabel] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(todayIso);
  const [notesText, setNotesText] = useState('');
  const [diffFilter, setDiffFilter] = useState<
    'changed' | 'risky' | 'added' | 'increased' | 'decreased' | 'other' | 'removed'
  >('changed');
  const [diffQuery, setDiffQuery] = useState('');
  const [diffLimit, setDiffLimit] = useState(DIFF_PAGE_SIZE);
  const [publishing, setPublishing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [vaultWarning, setVaultWarning] = useState<string | null>(null);
  const [saveToVault, setSaveToVault] = useState(true);
  const [vaultTitle, setVaultTitle] = useState('');
  const [confirmedRisk, setConfirmedRisk] = useState(false);
  const [confirmedFuture, setConfirmedFuture] = useState(false);
  const [confirmedErrors, setConfirmedErrors] = useState(false);

  // Quick manual editor state (for Quai, VKD/PE, OPP)
  const [quickRows, setQuickRows] = useState<QuickRow[]>([]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.code === categoryCode),
    [categories, categoryCode]
  );

  const currentActiveItems = useMemo(() => {
    const activeVerId = selectedCategory?.active_version_id;
    return activeVerId ? itemsByVersion[activeVerId] ?? [] : [];
  }, [selectedCategory, itemsByVersion]);

  const currentActiveNotes = useMemo(() => {
    const activeVerId = selectedCategory?.active_version_id;
    return activeVerId ? notesByVersion[activeVerId] ?? [] : [];
  }, [selectedCategory, notesByVersion]);

  const handleCategoryChange = (code: string) => {
    setCategoryCode(code);
    setSelectedFile(null);
    setParsed(null);
    setNotesText('');
    setVaultTitle('');
    setVaultWarning(null);
    setDiffQuery('');
    setError(null);
    setSuccessMsg(null);
    setMode('excel');
  };

  const openQuickEditor = () => {
    setMode('quick');
    setError(null);
    setSuccessMsg(null);
    setVaultTitle('');
    setVaultWarning(null);
    setParsed(null);
    setSelectedFile(null);

    if (currentActiveItems.length > 0) {
      setQuickRows(currentActiveItems.map(itemToQuickRow));
    } else {
      setQuickRows([
        {
          sub_group: selectedCategory?.name ?? '',
          section: '',
          item_code: '1',
          item_name: '',
          spec: '',
          unit: categoryCode === 'nvl_opp' ? 'đ/m²' : 'đ/kg',
          worker_price: '',
          sell_price: '',
          secondary_price: '',
          secondary_label: categoryCode === 'nvl_quai' ? 'Loại AB' : '',
          note: '',
        },
      ]);
    }
    const today = todayIso();
    setEffectiveDate(today);
    setVersionLabel(`Cập nhật ${today.split('-').reverse().join('/')}`);
    setNotesText('');
  };

  const handleFilePicked = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setSuccessMsg(null);
    setVaultWarning(null);
    setSaveToVault(true);
    setVaultTitle('');
    setSelectedFile(file);

    try {
      const ab = await file.arrayBuffer();
      const result = parseExcelBuffer(ab, categoryCode, file.name);
      showPreview(result);
      const eff = result.detectedEffectiveDate ?? todayIso();
      setEffectiveDate(eff);
      const dVN = eff.split('-').reverse().join('/');
      setVersionLabel(`Bảng giá ${dVN}`);
    } catch (err) {
      setParsed(null);
      setError(err instanceof Error ? err.message : 'Không đọc được file Excel này.');
    }
  };

  const changeDiffFilter = (filter: typeof diffFilter) => {
    setDiffFilter(filter);
    setDiffLimit(DIFF_PAGE_SIZE);
  };

  /** Ticks given for one file must never carry over to the next one */
  const showPreview = (result: ParsedWorkbookResult) => {
    setConfirmedRisk(false);
    setConfirmedFuture(false);
    setConfirmedErrors(false);
    setDiffQuery('');
    changeDiffFilter('changed');
    setParsed(result);
  };

  const changeEffectiveDate = (date: string) => {
    setEffectiveDate(date);
    setConfirmedFuture(false);
  };

  const handlePreviewQuickRows = () => {
    setError(null);
    const { items, errors } = quickRowsToItems(quickRows, {
      categoryCode,
      defaultGroup: selectedCategory?.name ?? '',
      effectiveDate,
    });
    if (errors.length > 0) {
      setParsed(null);
      setError(errors.slice(0, 5).join(' ') + (errors.length > 5 ? ` ...và ${errors.length - 5} dòng khác.` : ''));
      return;
    }
    if (items.length === 0) {
      setError('Vui lòng nhập ít nhất 1 mặt hàng có tên và đơn giá hợp lệ.');
      return;
    }

    showPreview({
      categoryCode,
      items,
      notes: currentActiveNotes,
      warnings: [],
      skippedHiddenSheets: [],
      parsedSheets: ['Nhập nhanh trong app'],
      detectedEffectiveDate: effectiveDate,
    });
  };

  const diffResult = useMemo(() => {
    if (!parsed) return null;
    return computePriceDiff(parsed.items, currentActiveItems);
  }, [parsed, currentActiveItems]);

  const diffRows = useMemo(() => sortByChange(diffResult?.diffRows ?? []), [diffResult]);
  const riskyCount = useMemo(() => diffRows.filter(isRisky).length, [diffRows]);
  const bigMoveCount = useMemo(() => diffRows.filter(isBigPriceMove).length, [diffRows]);
  const unitChangedCount = useMemo(() => diffRows.filter((r) => r.unit_changed).length, [diffRows]);
  const zeroPriceCount = useMemo(() => (parsed ? countZeroPriceItems(parsed.items) : 0), [parsed]);
  const parseErrorCount = useMemo(
    () => (parsed ? parsed.warnings.filter((w) => w.level === 'error').length : 0),
    [parsed]
  );

  const filteredDiffRows = useMemo(() => {
    let base: DiffItemPreview[];
    if (diffFilter === 'changed') base = diffRows;
    else if (diffFilter === 'risky') base = diffRows.filter(isRisky);
    else base = diffRows.filter((r) => r.status === diffFilter);

    const q = removeVietnameseTones(diffQuery);
    if (!q) return base;
    const tokens = q.split(' ').filter(Boolean);
    return base.filter((r) => {
      const hay = removeVietnameseTones(
        `${r.sub_group} ${r.item_name} ${r.spec} ${r.unit} ${r.detail ?? ''}`
      );
      return tokens.every((t) => hay.includes(t));
    });
  }, [diffRows, diffFilter, diffQuery]);

  // Publishing immediately replaces the current prices at once, whatever date is typed here
  const isFutureDate = effectiveDate > todayIso();
  const isNoChange = Boolean(diffResult && currentActiveItems.length > 0 && diffRows.length === 0);

  const risks = useMemo(() => {
    if (!diffResult) return [];
    const list: string[] = [];
    if (zeroPriceCount > 0) {
      list.push(`${zeroPriceCount.toLocaleString('vi-VN')} dòng có đơn giá bằng 0`);
    }
    if (currentActiveItems.length > 0) {
      if (bigMoveCount > 0) {
        list.push(`${bigMoveCount.toLocaleString('vi-VN')} dòng có giá tăng/giảm từ ${RISKY_CHANGE_PCT}% trở lên`);
      }
      if (unitChangedCount > 0) {
        list.push(`${unitChangedCount.toLocaleString('vi-VN')} dòng thay đổi đơn vị tính hoặc tiền tệ`);
      }
      if (diffResult.summary.removed / currentActiveItems.length >= RISKY_REMOVED_RATIO) {
        list.push(
          `${diffResult.summary.removed.toLocaleString('vi-VN')}/${currentActiveItems.length.toLocaleString('vi-VN')} dòng hiện hành sẽ bị gỡ`
        );
      }
      if (isNoChange) {
        list.push('bảng giá mới giống hệt bản hiện hành (0 dòng thay đổi)');
      }
    }
    return list;
  }, [diffResult, currentActiveItems, bigMoveCount, unitChangedCount, zeroPriceCount, isNoChange]);

  const handlePublish = async (activateImmediately: boolean) => {
    if (!parsed || !diffResult) return;
    if (!versionLabel.trim()) {
      setError('Vui lòng nhập tên phiên bản (VD: Bảng giá 15/12/2026).');
      return;
    }
    if (!effectiveDate) {
      setError('Vui lòng chọn ngày hiệu lực.');
      return;
    }
    setPublishing(true);
    setError(null);
    setSuccessMsg(null);
    setVaultWarning(null);
    try {
      await publishNewPriceVersion({
        categoryCode,
        versionLabel: versionLabel.trim(),
        effectiveDate,
        sourceFile: selectedFile,
        sourceFilename: selectedFile?.name ?? 'Nhập trực tiếp trong app',
        notesText: notesText.trim(),
        items: diffResult.enrichedItems,
        notes: parsed.notes as PriceNote[],
        diffSummary: diffResult.summary,
        userId,
        activateImmediately,
        onProgress: setProgressMsg,
      });

      let savedToVault = false;
      if (activateImmediately && saveToVault && selectedFile) {
        setProgressMsg('Đang lưu file gốc vào Kho Tài liệu gốc...');
        try {
          const title =
            vaultTitle.trim() ||
            buildVaultDocTitle(selectedCategory?.name ?? categoryCode, versionLabel.trim());
          await uploadVaultDocument({
            file: selectedFile,
            title,
            docGroup: categoryGroupToDocGroup(selectedCategory?.group_type),
            categoryCode,
            effectiveDate,
            description: notesText.trim() || 'Tự động lưu kèm khi phát hành bảng giá',
            userId,
          });
          savedToVault = true;
        } catch (vErr) {
          const detail = vErr instanceof Error ? vErr.message : 'Lỗi không xác định';
          setVaultWarning(
            `Bảng giá đã phát hành thành công, nhưng chưa lưu được file gốc vào Kho Tài liệu gốc (${detail}). Bạn có thể tải bổ sung tay ở tab "Kho Tài liệu gốc".`
          );
        }
      }

      await onPublished(categoryCode);
      setSuccessMsg(
        activateImmediately
          ? `Đã phát hành thành công "${versionLabel.trim()}" (${diffResult.enrichedItems.length.toLocaleString('vi-VN')} dòng) cho toàn công ty${savedToVault ? ' và đã lưu file gốc vào Kho Tài liệu gốc' : ''}!`
          : `Đã lưu bản nháp "${versionLabel.trim()}" (${diffResult.enrichedItems.length.toLocaleString('vi-VN')} dòng). Giá hiện hành chưa đổi — vào tab "Phiên bản & Khôi phục" để kích hoạt khi đến ngày áp dụng.`
      );
      setParsed(null);
      setSelectedFile(null);
      setNotesText('');
      setVaultTitle('');
      setProgressMsg('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Phát hành thất bại.');
    } finally {
      setPublishing(false);
    }
  };

  const commonPublishBlocked =
    publishing ||
    !parsed ||
    parsed.items.length === 0 ||
    (risks.length > 0 && !confirmedRisk) ||
    (parseErrorCount > 0 && !confirmedErrors);

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Step 1: Choose Category & Upload */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex-1 min-w-[280px]">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">
              1. Chọn danh mục bảng giá cần cập nhật
            </label>
            <select
              value={categoryCode}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-semibold bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
            >
              {categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {STANDARD_TEMPLATE_CATEGORIES.has(categoryCode) && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    downloadStandardExcelTemplate(
                      categoryCode,
                      selectedCategory?.name ?? categoryCode,
                      currentActiveItems,
                      currentActiveNotes
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  {currentActiveItems.length > 0
                    ? 'Tải Excel mẫu chuẩn (kèm giá hiện hành)'
                    : 'Tải Excel mẫu chuẩn'}
                </button>
                <button
                  type="button"
                  onClick={() => (mode === 'quick' ? setMode('excel') : openQuickEditor())}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                    mode === 'quick'
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Edit3 className="w-4 h-4" />
                  {mode === 'quick' ? 'Chuyển sang Upload Excel' : 'Nhập/Sửa nhanh trên bảng'}
                </button>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {vaultWarning && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-sm flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>{vaultWarning}</span>
          </div>
        )}

        {/* Mode A: Upload Excel */}
        {mode === 'excel' ? (
          <label className="block border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-2xl p-7 text-center bg-slate-50/70 hover:bg-blue-50/30 transition cursor-pointer">
            <input
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                handleFilePicked(e.target.files?.[0] ?? null);
                e.target.value = ''; // allow picking the same file again after fixing it in Excel
              }}
            />
            <UploadCloud className="w-10 h-10 text-blue-600 mx-auto mb-2" />
            <div className="text-sm font-bold text-slate-800">
              {selectedFile ? selectedFile.name : 'Chọn file Excel (.xlsx) bảng giá mới để kiểm tra & đối chiếu'}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {STANDARD_TEMPLATE_CATEGORIES.has(categoryCode)
                ? 'Hỗ trợ file Excel mẫu chuẩn (bấm nút "Tải Excel mẫu chuẩn" để tải file có sẵn giá hiện hành, sửa xong upload lại).'
                : 'Tải lên thẳng file Excel gốc của công ty — hệ thống tự động lọc bỏ các sheet ẩn nội bộ.'}
            </p>
          </label>
        ) : (
          /* Mode B: Quick Inline Entry Table for Quai / VKD / PE / OPP */
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">
                Sửa trực tiếp số liệu, gõ giá kiểu 28700 hoặc 28.700 đều được, sau đó bấm "Xem trước đối chiếu"
              </span>
              <button
                type="button"
                onClick={() =>
                  setQuickRows((prev) => [
                    ...prev,
                    {
                      sub_group: prev[prev.length - 1]?.sub_group ?? '',
                      section: prev[prev.length - 1]?.section ?? '',
                      item_code: String(prev.length + 1),
                      item_name: '',
                      spec: '',
                      unit: prev[prev.length - 1]?.unit ?? 'đ/kg',
                      worker_price: '',
                      sell_price: '',
                      secondary_price: '',
                      secondary_label: prev[prev.length - 1]?.secondary_label ?? '',
                      note: '',
                    },
                  ])
                }
                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                + Thêm dòng mới
              </button>
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-[46vh]">
              <table className="w-full text-xs min-w-[1080px]">
                <thead className="bg-slate-50 text-slate-600 sticky top-0 border-b border-slate-200">
                  <tr>
                    <th className="p-2 text-left">Nhóm</th>
                    <th className="p-2 text-left">Mục / Loại</th>
                    <th className="p-2 text-left">Tên mặt hàng (Việt - Trung)</th>
                    <th className="p-2 text-left">Quy cách</th>
                    <th className="p-2 text-left w-20">ĐVT</th>
                    <th className="p-2 text-right w-24">Giá CN</th>
                    <th className="p-2 text-right w-28">Giá bán / Loại A</th>
                    <th className="p-2 text-right w-28">Giá phụ / Loại AB</th>
                    <th className="p-2 text-left w-24">Nhãn giá phụ</th>
                    <th className="p-2 text-left">Ghi chú</th>
                    <th className="p-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {quickRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className="p-1.5">
                        <input
                          value={row.sub_group}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, sub_group: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          value={row.section}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, section: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          value={row.item_name}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, item_name: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded font-medium"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          value={row.spec}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, spec: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          value={row.unit}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.worker_price}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, worker_price: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded text-right font-mono"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.sell_price}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, sell_price: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded text-right font-mono"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.secondary_price}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, secondary_price: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded text-right font-mono"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          value={row.secondary_label}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, secondary_label: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          value={row.note}
                          onChange={(e) =>
                            setQuickRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, note: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="p-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => setQuickRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handlePreviewQuickRows}
                className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
              >
                Xem trước đối chiếu (Preview Diff)
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Dry-Run Preview Diff & Validation */}
      {parsed && diffResult && (
        <div className="bg-white rounded-2xl border border-blue-200 shadow-sm p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-blue-700" />
                2. Xem trước & Đối chiếu trước khi phát hành
              </h3>
              <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-3">
                <span>
                  Đã đọc <strong>{parsed.parsedSheets.length} sheet</strong> ·{' '}
                  <strong>{parsed.items.length.toLocaleString('vi-VN')} dòng giá</strong> ·{' '}
                  <strong>{parsed.notes.length} ghi chú</strong>
                </span>
                {parsed.skippedHiddenSheets.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-medium">
                    <EyeOff className="w-3 h-3" />
                    Đã tự động bỏ qua {parsed.skippedHiddenSheets.length} sheet ẩn (
                    {parsed.skippedHiddenSheets.join(', ')})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Version Metadata */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Tên phiên bản phát hành
              </label>
              <input
                type="text"
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
                placeholder="VD: Bảng giá 15/12/2026"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Ngày hiệu lực</label>
              <input
                type="date"
                value={effectiveDate}
                onChange={(e) => changeEffectiveDate(e.target.value)}
                className={`w-full px-3.5 py-2 text-sm border rounded-xl focus:outline-none focus:border-blue-600 ${
                  isFutureDate ? 'border-amber-500 bg-amber-50' : 'border-slate-300'
                }`}
              />
              {isFutureDate && (
                <p className="mt-1 text-xs font-semibold text-amber-800">
                  Ngày này chưa đến — bạn có thể bấm "Lưu bản nháp" ở cuối trang để chờ tới ngày rồi kích hoạt.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Ghi chú đợt phát hành (tùy chọn)
              </label>
              <input
                type="text"
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                placeholder="VD: Điều chỉnh theo giá hạt nhựa PP tháng 12"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          {/* Warnings */}
          {parsed.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-1.5">
              <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Phát hiện {parsed.warnings.length} cảnh báo / lỗi công thức trong file Excel:
              </div>
              <div className="max-h-28 overflow-y-auto space-y-1 text-xs text-amber-900/90">
                {parsed.warnings.slice(0, 20).map((w, i) => (
                  <div key={i}>
                    <span className={w.level === 'error' ? 'font-bold text-red-700' : 'font-semibold'}>
                      [{w.sheet}
                      {w.row ? ` · Dòng ${w.row}` : ''}]
                    </span>{' '}
                    {w.message}
                  </div>
                ))}
                {parsed.warnings.length > 20 && (
                  <div className="italic">...và {parsed.warnings.length - 20} cảnh báo khác.</div>
                )}
              </div>
            </div>
          )}

          {/* Diff Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200/80">
              <div className="text-[11px] text-blue-700 font-semibold flex items-center gap-1">
                <PlusCircle className="w-3.5 h-3.5" /> Mã mới
              </div>
              <div className="text-xl font-extrabold text-blue-900 mt-0.5">
                {diffResult.summary.added.toLocaleString('vi-VN')}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200/80">
              <div className="text-[11px] text-rose-700 font-semibold flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" /> Tăng giá
              </div>
              <div className="text-xl font-extrabold text-rose-900 mt-0.5">
                {diffResult.summary.increased.toLocaleString('vi-VN')}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200/80">
              <div className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
                <TrendingDown className="w-3.5 h-3.5" /> Giảm giá
              </div>
              <div className="text-xl font-extrabold text-emerald-900 mt-0.5">
                {diffResult.summary.decreased.toLocaleString('vi-VN')}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-violet-50 border border-violet-200/80">
              <div className="text-[11px] text-violet-700 font-semibold flex items-center gap-1">
                <Edit3 className="w-3.5 h-3.5" /> Đổi giá CN / phụ
              </div>
              <div className="text-xl font-extrabold text-violet-900 mt-0.5">
                {(
                  diffResult.summary.updated -
                  diffResult.summary.increased -
                  diffResult.summary.decreased
                ).toLocaleString('vi-VN')}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200/80">
              <div className="text-[11px] text-amber-800 font-semibold flex items-center gap-1">
                <MinusCircle className="w-3.5 h-3.5" /> Bị gỡ bỏ
              </div>
              <div className="text-xl font-extrabold text-amber-950 mt-0.5">
                {diffResult.summary.removed.toLocaleString('vi-VN')}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
              <div className="text-[11px] text-slate-600 font-semibold">Không đổi</div>
              <div className="text-xl font-extrabold text-slate-800 mt-0.5">
                {diffResult.summary.unchanged.toLocaleString('vi-VN')}
              </div>
            </div>
          </div>

          {/* Diff Detail Table */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['changed', 'Tất cả thay đổi'],
                    ['risky', `Bất thường (${riskyCount.toLocaleString('vi-VN')})`],
                    ['increased', 'Tăng giá'],
                    ['decreased', 'Giảm giá'],
                    ['other', 'Đổi giá CN / phụ / ĐVT'],
                    ['added', 'Mới thêm'],
                    ['removed', 'Bị gỡ'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => changeDiffFilter(k)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      diffFilter === k
                        ? 'bg-slate-800 text-white'
                        : k === 'risky' && riskyCount > 0
                        ? 'bg-rose-100 text-rose-800 hover:bg-rose-200'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={diffQuery}
                    onChange={(e) => {
                      setDiffQuery(e.target.value);
                      setDiffLimit(DIFF_PAGE_SIZE);
                    }}
                    placeholder="Lọc nhanh trong đối chiếu..."
                    className="pl-8 pr-3 py-1 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600 w-52"
                  />
                </div>
                {diffRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => exportDiffToExcel(categoryCode, versionLabel, filteredDiffRows)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer"
                    title="Xuất danh sách chênh lệch hiện đang lọc ra file Excel để gửi duyệt"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Xuất Excel đối chiếu
                  </button>
                )}
              </div>
            </div>
            <div className="text-xs text-slate-500">
              Hiển thị {Math.min(diffLimit, filteredDiffRows.length).toLocaleString('vi-VN')} /{' '}
              {filteredDiffRows.length.toLocaleString('vi-VN')} dòng, thay đổi nhiều nhất ở trên
            </div>

            <div className="border border-slate-200 rounded-xl max-h-72 overflow-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 sticky top-0 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-left">Trạng thái</th>
                    <th className="px-3 py-2 text-left">Nhóm</th>
                    <th className="px-3 py-2 text-left">Hạng mục</th>
                    <th className="px-3 py-2 text-left">ĐVT</th>
                    <th className="px-3 py-2 text-right">Giá cũ</th>
                    <th className="px-3 py-2 text-right">Giá mới</th>
                    <th className="px-3 py-2 text-right">Biến động</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDiffRows.slice(0, diffLimit).map((r, i) => (
                    <tr key={`${r.item_key}_${i}`} className={isRisky(r) ? 'bg-rose-50 hover:bg-rose-100/70' : 'hover:bg-slate-50'}>
                      <td className="px-3 py-1.5">
                        {r.status === 'added' && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">Mới</span>
                        )}
                        {r.status === 'increased' && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-semibold">Tăng</span>
                        )}
                        {r.status === 'decreased' && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">Giảm</span>
                        )}
                        {r.status === 'other' && (
                          <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 font-semibold whitespace-nowrap">
                            {r.unit_changed ? 'Đổi ĐVT / phụ' : 'Giá CN / phụ'}
                          </span>
                        )}
                        {r.status === 'removed' && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">Gỡ bỏ</span>
                        )}
                        {r.status === 'unchanged' && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">Giữ nguyên</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-slate-500">{r.sub_group}</td>
                      <td className="px-3 py-1.5 font-medium text-slate-800">
                        {r.item_name}
                        {r.spec && <span className="ml-1.5 font-normal text-slate-500">{r.spec}</span>}
                        {r.detail && <div className="font-normal text-violet-700">{r.detail}</div>}
                      </td>
                      <td className="px-3 py-1.5 text-slate-500 whitespace-nowrap">{r.unit || '—'}</td>
                      <td className="px-3 py-1.5 text-right font-mono text-slate-500">
                        {formatMoney(r.old_price, r.currency)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono font-bold text-slate-900">
                        {formatMoney(r.new_price, r.currency)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono">
                        {r.change_pct !== null ? (
                          <span className={r.change_pct > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700 font-bold'}>
                            {formatPct(r.change_pct)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredDiffRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-400">
                        Không có dòng nào thuộc bộ lọc này.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              {filteredDiffRows.length > diffLimit && (
                <div className="p-2 bg-slate-50 border-t border-slate-200 text-center">
                  <button
                    type="button"
                    onClick={() => setDiffLimit((n) => n + 500)}
                    className="px-4 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Xem thêm ({(filteredDiffRows.length - diffLimit).toLocaleString('vi-VN')} dòng còn lại)
                  </button>
                </div>
              )}
            </div>
          </div>

          {parseErrorCount > 0 && (
            <label className="flex items-start gap-3 rounded-xl bg-red-50 border border-red-300 p-3.5 text-sm text-red-950 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmedErrors}
                onChange={(e) => setConfirmedErrors(e.target.checked)}
                className="mt-0.5 w-4 h-4 shrink-0"
              />
              <span>
                <strong>File Excel có {parseErrorCount.toLocaleString('vi-VN')} lỗi công thức hoặc ô giá không hợp lệ</strong>{' '}
                (các dòng lỗi đã bị bỏ qua hoặc tạm tính lại — xem danh sách cảnh báo ở trên). Tick vào đây nếu bạn đã kiểm
                tra và chấp nhận tiếp tục.
              </span>
            </label>
          )}

          {risks.length > 0 && (
            <div className="rounded-xl bg-rose-50 border border-rose-300 p-3.5 text-sm text-rose-950 flex flex-wrap items-start justify-between gap-3">
              <label className="flex-1 min-w-[280px] flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedRisk}
                  onChange={(e) => setConfirmedRisk(e.target.checked)}
                  className="mt-0.5 w-4 h-4 shrink-0"
                />
                <span>
                  <strong>Cần kiểm tra trước khi phát hành:</strong> {risks.join('; ')}. Có thể do chọn nhầm danh mục,
                  nhầm file hoặc gõ nhầm giá. Tick vào đây nếu bạn đã kiểm tra và số liệu đúng.
                </span>
              </label>
              {riskyCount > 0 && (
                <button
                  type="button"
                  onClick={() => changeDiffFilter('risky')}
                  className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer"
                >
                  Xem {riskyCount.toLocaleString('vi-VN')} dòng bất thường
                </button>
              )}
            </div>
          )}

          {isFutureDate && (
            <label className="flex items-start gap-3 rounded-xl bg-amber-50 border border-amber-300 p-3.5 text-sm text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmedFuture}
                onChange={(e) => setConfirmedFuture(e.target.checked)}
                className="mt-0.5 w-4 h-4 shrink-0"
              />
              <span>
                <strong>Ngày hiệu lực {formatDateVN(effectiveDate)} chưa đến.</strong> Bạn nên bấm{' '}
                <strong>Lưu bản nháp (chưa áp dụng)</strong> bên dưới rồi kích hoạt đúng ngày ở tab Phiên bản & Khôi
                phục. Chỉ tick vào đây nếu bạn muốn áp dụng giá mới cho nhân viên ngay từ bây giờ.
              </span>
            </label>
          )}

          {selectedFile && (
            <div className="rounded-xl bg-blue-50/60 border border-blue-200 p-3.5 space-y-2.5">
              <label className="flex items-start gap-3 text-sm text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveToVault}
                  onChange={(e) => setSaveToVault(e.target.checked)}
                  className="mt-0.5 w-4 h-4 shrink-0"
                />
                <span>
                  <span className="font-semibold inline-flex items-center gap-1.5 text-blue-900">
                    <FileText className="w-4 h-4" />
                    Đồng thời lưu file Excel gốc vào Kho Tài liệu gốc
                  </span>
                  <span className="block text-xs text-slate-600 mt-0.5">
                    Chỉ áp dụng khi bấm <strong>Phát hành ngay</strong> (không tự lưu bản nháp). Nhóm tài liệu:{' '}
                    <strong>{DOC_GROUP_LABELS[categoryGroupToDocGroup(selectedCategory?.group_type)]}</strong>.
                  </span>
                </span>
              </label>
              {saveToVault && (
                <div className="pl-7">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Tiêu đề trong Kho Tài liệu gốc (để trống sẽ tự đặt)
                  </label>
                  <input
                    type="text"
                    value={vaultTitle}
                    onChange={(e) => setVaultTitle(e.target.value)}
                    placeholder={buildVaultDocTitle(selectedCategory?.name ?? categoryCode, versionLabel.trim())}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-blue-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              )}
            </div>
          )}

          {/* Publish Action */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
            <div className="text-xs text-slate-500">
              {publishing ? (
                <span className="inline-flex items-center gap-2 text-blue-700 font-semibold">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {progressMsg || 'Đang xử lý...'}
                </span>
              ) : (
                <span>Chọn Lưu bản nháp để chờ đúng ngày hiệu lực, hoặc Phát hành ngay cho toàn công ty.</span>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handlePublish(false)}
                disabled={commonPublishBlocked}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-slate-700 text-sm font-semibold transition cursor-pointer"
              >
                <Clock className="w-4 h-4" />
                Lưu bản nháp (chưa áp dụng)
              </button>
              <button
                type="button"
                onClick={() => handlePublish(true)}
                disabled={commonPublishBlocked || (isFutureDate && !confirmedFuture)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-bold shadow-sm transition cursor-pointer"
              >
                <Rocket className="w-4 h-4" />
                Phát hành ngay ({parsed.items.length.toLocaleString('vi-VN')} dòng)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
