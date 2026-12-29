import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Lock,
  Loader2,
  Paperclip,
  Plus,
  Trash2,
  Upload,
  X,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
} from 'lucide-react';
import type {
  PurchaseCurrency,
  PurchaseOrderAttachment,
  PurchaseOrderBundle,
  PurchaseSaleOption,
  PurchaseStatus,
} from '@/types';
import {
  MAX_PURCHASE_FILE_BYTES,
  PURCHASE_CURRENCIES,
  attachmentKindFromMeta,
  computeLineTotal,
  detectPurchaseFileType,
  formatPurchaseNo,
} from '@/lib/purchase';
import { savePurchaseOrder, type PurchaseItemDraft } from '@/lib/purchaseService';
import { amountToInput, parseAmount } from '@/lib/numberInput';
import { formatFileSize, formatMoney } from '@/lib/text';

interface PurchaseOrderFormProps {
  userId: string;
  sales: PurchaseSaleOption[];
  existing?: PurchaseOrderBundle;
  onSaved: (orderId: string) => void;
  onClose: () => void;
}

interface RowState {
  key: string;
  id?: string;
  item_name: string;
  spec: string;
  unit: string;
  qty_raw: string;
  note: string;
  price_raw: string;
  supplier_name: string;
  price_note: string;
  hasReceipts: boolean;
}

function emptyRow(): RowState {
  return {
    key: crypto.randomUUID(),
    item_name: '',
    spec: '',
    unit: '',
    qty_raw: '',
    note: '',
    price_raw: '',
    supplier_name: '',
    price_note: '',
    hasReceipts: false,
  };
}

function fileIcon(name: string, mime?: string) {
  const kind = attachmentKindFromMeta(name, mime);
  if (kind === 'image') return <ImageIcon className="w-4 h-4 text-sky-600 shrink-0" />;
  if (kind === 'excel') return <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />;
  return <FileText className="w-4 h-4 text-blue-700 shrink-0" />;
}

export const PurchaseOrderForm: React.FC<PurchaseOrderFormProps> = ({
  userId,
  sales,
  existing,
  onSaved,
  onClose,
}) => {
  const isEdit = Boolean(existing);
  const receiptItemIds = new Set((existing?.receipts ?? []).map((r) => r.item_id));

  const [title, setTitle] = useState(existing?.order.title ?? '');
  const [saleUserId, setSaleUserId] = useState(existing?.order.sale_user_id ?? '');
  const [customerName, setCustomerName] = useState(existing?.order.customer_name ?? '');
  const [poNumber, setPoNumber] = useState(existing?.order.po_number ?? '');
  const [neededBy, setNeededBy] = useState(existing?.order.needed_by ?? '');
  const [expectedDate, setExpectedDate] = useState(existing?.order.expected_delivery_date ?? '');
  const [status, setStatus] = useState<PurchaseStatus>(existing?.order.status ?? 'processing');
  const [note, setNote] = useState(existing?.order.note ?? '');

  // Confidential supplier & pricing block
  const [supplierName, setSupplierName] = useState(existing?.orderCost?.supplier_name ?? '');
  const [supplierPo, setSupplierPo] = useState(existing?.orderCost?.supplier_po ?? '');
  const [currency, setCurrency] = useState<PurchaseCurrency>(existing?.orderCost?.currency ?? 'VND');
  const [internalNote, setInternalNote] = useState(existing?.orderCost?.internal_note ?? '');
  const [newQuoteFile, setNewQuoteFile] = useState<File | null>(null);
  const [removeQuoteFile, setRemoveQuoteFile] = useState(false);

  // Line items
  const [rows, setRows] = useState<RowState[]>(() => {
    if (!existing || existing.items.length === 0) return [emptyRow()];
    return existing.items.map((it) => {
      const cost = existing.itemCostsByItemId[it.id];
      return {
        key: it.id,
        id: it.id,
        item_name: it.item_name,
        spec: it.spec,
        unit: it.unit,
        qty_raw: amountToInput(it.qty_ordered),
        note: it.note,
        price_raw: amountToInput(cost?.unit_price ?? null),
        supplier_name: cost?.supplier_name ?? '',
        price_note: cost?.price_note ?? '',
        hasReceipts: receiptItemIds.has(it.id),
      };
    });
  });

  // Attachments (Maket / signed Excel PO)
  const [existingAtts] = useState<PurchaseOrderAttachment[]>(existing?.attachments ?? []);
  const [removedAttIds, setRemovedAttIds] = useState<string[]>([]);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validateAndAddFiles = async (files: FileList | File[], target: 'attachments' | 'quote') => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setError(null);
    const accepted: File[] = [];
    for (const file of arr) {
      if (file.size > MAX_PURCHASE_FILE_BYTES) {
        setError(`Tệp "${file.name}" vượt quá 25 MB.`);
        return;
      }
      const detected = await detectPurchaseFileType(file);
      if (!detected) {
        setError(`Tệp "${file.name}" không đúng định dạng (hỗ trợ PDF, JPG, PNG, WEBP, Excel .xlsx/.xls).`);
        return;
      }
      accepted.push(file);
    }
    if (target === 'quote') {
      setNewQuoteFile(accepted[0]);
      setRemoveQuoteFile(false);
    } else {
      setNewFiles((prev) => [...prev, ...accepted]);
    }
  };

  // Support Ctrl+V image paste straight from Zalo / screenshot for Maket
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pasted: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
            pasted.push(new File([blob], `maket_dan_${Date.now()}.${ext}`, { type: blob.type }));
          }
        }
      }
      if (pasted.length > 0) {
        e.preventDefault();
        void validateAndAddFiles(pasted, 'attachments');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const updateRow = (key: string, patch: Partial<RowState>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const removeRow = (key: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)));
  };

  const totalPreview = rows.reduce((sum, r) => {
    const qty = parseAmount(r.qty_raw);
    const price = r.price_raw.trim() ? parseAmount(r.price_raw) : null;
    const line = qty !== null && price !== null ? computeLineTotal(qty, price) : null;
    return sum + (line ?? 0);
  }, 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedItems: PurchaseItemDraft[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.item_name.trim()) {
        setError(`Dòng ${i + 1}: Vui lòng nhập tên mặt hàng.`);
        return;
      }
      const qty = parseAmount(r.qty_raw);
      if (qty === null || qty <= 0) {
        setError(`Dòng ${i + 1} (${r.item_name}): Số lượng đặt phải lớn hơn 0.`);
        return;
      }
      let unitPrice: number | null = null;
      if (r.price_raw.trim()) {
        unitPrice = parseAmount(r.price_raw);
        if (unitPrice === null || unitPrice < 0) {
          setError(`Dòng ${i + 1} (${r.item_name}): Đơn giá mua không hợp lệ.`);
          return;
        }
      }
      parsedItems.push({
        id: r.id,
        item_name: r.item_name,
        spec: r.spec,
        unit: r.unit,
        qty_ordered: qty,
        note: r.note,
        unit_price: unitPrice,
        currency,
        supplier_name: r.supplier_name,
        price_note: r.price_note,
      });
    }

    setSaving(true);
    try {
      const saved = await savePurchaseOrder({
        existing,
        userId,
        title,
        sale_user_id: saleUserId || null,
        customer_name: customerName,
        po_number: poNumber,
        needed_by: neededBy || null,
        expected_delivery_date: expectedDate || null,
        status,
        note,
        items: parsedItems,
        supplier_name: supplierName,
        supplier_po: supplierPo,
        currency,
        internal_note: internalNote,
        newAttachments: newFiles,
        removedAttachmentIds: removedAttIds,
        newQuoteFile,
        removeQuoteFile,
      });
      onSaved(saved.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu đơn thu mua thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const keptExistingAtts = existingAtts.filter((a) => !removedAttIds.includes(a.id));
  const hasExistingQuote = Boolean(existing?.orderCost?.quote_file_path) && !removeQuoteFile && !newQuoteFile;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#0F213B] to-[#1D4ED8] text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-bold">
              {isEdit && existing
                ? `Sửa đơn thu mua ${formatPurchaseNo(existing.order.order_no)}`
                : 'Tạo đơn thu mua mới'}
            </h2>
            <p className="text-xs text-blue-100 mt-0.5">
              Hỗ trợ đơn 1 món hoặc gộp nhiều món · Dán ảnh Maket trực tiếp bằng Ctrl+V
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-2 rounded-lg hover:bg-white/15 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-slate-50/60">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Section 1: General order info (shared with Kho & assigned Sale) */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
              1. Thông tin chung đơn mua (Thu mua, Kho và Sale phụ trách cùng xem)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên / Tóm tắt đơn (không bắt buộc — tự lấy tên món đầu tiên nếu để trống)
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Pallet + ván gỗ + nẹp gỗ đơn ABC"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sale phụ trách</label>
                <select
                  value={saleUserId}
                  onChange={(e) => setSaleUserId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                >
                  <option value="">— Chưa gắn Sale —</option>
                  {sales.map((s) => (
                    <option key={s.id} value={s.id}>
                      {(s.full_name || s.username || 'Sale') + (s.department ? ` (${s.department})` : '')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Khách hàng</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="VD: Công ty ABC"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mã PO (nhiều PO cách nhau dấu phẩy)</label>
                <input
                  type="text"
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="VD: PO1, PO2"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Trạng thái đơn</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as PurchaseStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                >
                  <option value="processing">Đang xử lý (chưa đặt NCC)</option>
                  <option value="ordered">Đã đặt hàng</option>
                  {isEdit && <option value="partial">Về một phần</option>}
                  {isEdit && <option value="completed">Đã nhập đủ</option>}
                  {isEdit && <option value="closed_short">Đã chốt đóng (thiếu)</option>}
                  {isEdit && <option value="cancelled">Đã hủy</option>}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày cần hàng</label>
                <input
                  type="date"
                  value={neededBy}
                  onChange={(e) => setNeededBy(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày giao dự kiến (NCC hẹn)</label>
                <input
                  type="date"
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú chung (Kho &amp; Sale nhìn thấy)</label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Lưu ý đóng gói, giao hàng, địa điểm nhận..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Confidential Supplier Header */}
          <div className="bg-amber-50/60 rounded-xl border border-amber-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-bold uppercase tracking-wide text-amber-900 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                2. Thông tin MẬT — Nhà cung cấp &amp; Báo giá (chỉ Thu mua &amp; Admin thấy)
              </h3>
              <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                Đã khóa RLS ở Supabase
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nhà cung cấp / Đơn vị gia công chính</label>
                <input
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="VD: Công ty gỗ ABC"
                  className="w-full px-3 py-2 text-sm border border-amber-300 bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Số PO mua hàng (gửi NCC)</label>
                <input
                  type="text"
                  value={supplierPo}
                  onChange={(e) => setSupplierPo(e.target.value)}
                  placeholder="VD: PO-MH-2026-12"
                  className="w-full px-3 py-2 text-sm border border-amber-300 bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tiền tệ mặc định</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as PurchaseCurrency)}
                  className="w-full px-3 py-2 text-sm border border-amber-300 bg-white rounded-xl font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                >
                  {PURCHASE_CURRENCIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú nội bộ (công nợ, chiết khấu, SĐT NCC...)</label>
                <input
                  type="text"
                  value={internalNote}
                  onChange={(e) => setInternalNote(e.target.value)}
                  placeholder="Không hiển thị cho Kho hay Sale"
                  className="w-full px-3 py-2 text-sm border border-amber-300 bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">File báo giá NCC (kho mật riêng)</label>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-amber-300 hover:bg-amber-100/70 text-xs font-semibold text-amber-900 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {newQuoteFile || hasExistingQuote ? 'Đổi file báo giá' : 'Chọn file báo giá'}
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) void validateAndAddFiles(e.target.files, 'quote');
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {newQuoteFile && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs text-slate-700">
                      {fileIcon(newQuoteFile.name, newQuoteFile.type)}
                      <span className="max-w-[160px] truncate">{newQuoteFile.name}</span>
                      <button
                        type="button"
                        onClick={() => setNewQuoteFile(null)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  )}
                  {hasExistingQuote && existing?.orderCost?.quote_file_name && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs text-slate-700">
                      {fileIcon(existing.orderCost.quote_file_name)}
                      <span className="max-w-[160px] truncate">{existing.orderCost.quote_file_name}</span>
                      <button
                        type="button"
                        onClick={() => setRemoveQuoteFile(true)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Gỡ file báo giá"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Line items (supports multi-item bundled orders) */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                3. Danh sách mặt hàng ({rows.length} dòng)
              </h3>
              <div className="flex items-center gap-3">
                {totalPreview > 0 && (
                  <span className="text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                    <Lock className="w-3 h-3 inline mr-1 -mt-0.5" />
                    Tổng tạm tính: {formatMoney(totalPreview, currency)} {currency}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setRows((prev) => [...prev, emptyRow()])}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Thêm dòng hàng
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {rows.map((r, idx) => {
                const qty = parseAmount(r.qty_raw);
                const price = r.price_raw.trim() ? parseAmount(r.price_raw) : null;
                const lineTotal = qty !== null && price !== null ? computeLineTotal(qty, price) : null;
                return (
                  <div
                    key={r.key}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-500 uppercase">
                        Món #{idx + 1}
                        {r.hasReceipts && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 normal-case font-semibold">
                            Đã có đợt Kho nhận — không xóa được
                          </span>
                        )}
                      </span>
                      {rows.length > 1 && !r.hasReceipts && (
                        <button
                          type="button"
                          onClick={() => removeRow(r.key)}
                          className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-800 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Xóa dòng
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                      <div className="md:col-span-4">
                        <input
                          type="text"
                          required
                          value={r.item_name}
                          onChange={(e) => updateRow(r.key, { item_name: e.target.value })}
                          placeholder="Tên mặt hàng *"
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-300 bg-white rounded-lg"
                        />
                      </div>
                      <div className="md:col-span-4">
                        <input
                          type="text"
                          value={r.spec}
                          onChange={(e) => updateRow(r.key, { spec: e.target.value })}
                          placeholder="Quy cách / kích thước"
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-300 bg-white rounded-lg"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <input
                          type="text"
                          required
                          value={r.qty_raw}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => updateRow(r.key, { qty_raw: e.target.value })}
                          placeholder="SL đặt *"
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-300 bg-white rounded-lg font-semibold text-right"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <input
                          type="text"
                          value={r.unit}
                          onChange={(e) => updateRow(r.key, { unit: e.target.value })}
                          placeholder="ĐVT (cái, tấm...)"
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-300 bg-white rounded-lg"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                      <div className="md:col-span-4">
                        <input
                          type="text"
                          value={r.note}
                          onChange={(e) => updateRow(r.key, { note: e.target.value })}
                          placeholder="Ghi chú hàng (Kho thấy)"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 bg-white rounded-lg"
                        />
                      </div>
                      <div className="md:col-span-3 relative">
                        <Lock className="w-3 h-3 text-amber-600 absolute left-2 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={r.price_raw}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => updateRow(r.key, { price_raw: e.target.value })}
                          placeholder={`Đơn giá (${currency})`}
                          title="Thông tin mật — chỉ Thu mua & Admin thấy"
                          className="w-full pl-6 pr-2.5 py-1.5 text-xs border border-amber-300 bg-amber-50/40 rounded-lg font-semibold text-right"
                        />
                      </div>
                      <div className="md:col-span-3">
                        <input
                          type="text"
                          value={r.supplier_name}
                          onChange={(e) => updateRow(r.key, { supplier_name: e.target.value })}
                          placeholder="NCC riêng (nếu khác NCC chung)"
                          title="Thông tin mật — chỉ Thu mua & Admin thấy"
                          className="w-full px-2.5 py-1.5 text-xs border border-amber-300 bg-amber-50/40 rounded-lg"
                        />
                      </div>
                      <div className="md:col-span-2 text-right text-xs font-bold text-amber-900 font-mono">
                        {lineTotal !== null ? `${formatMoney(lineTotal, currency)}` : '—'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 4: Maket / signed PO Excel attachments */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5" />
              4. Maket &amp; File phiếu mua đã ký (Kho mở để đối chiếu hàng về)
            </h3>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void validateAndAddFiles(e.dataTransfer.files, 'attachments');
              }}
              className={`border-2 border-dashed rounded-xl p-4 text-center transition ${
                dragOver ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-slate-50/60'
              }`}
            >
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer shadow-2xs">
                <Upload className="w-4 h-4 text-blue-700" />
                Chọn nhiều file (PDF, Ảnh, Excel)
                <input
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void validateAndAddFiles(e.target.files, 'attachments');
                    e.target.value = '';
                  }}
                />
              </label>
              <p className="text-[11px] text-slate-500 mt-2">
                Hoặc kéo thả file vào đây · Có thể dán ảnh chụp màn hình Maket bằng <kbd className="px-1 py-0.5 bg-white border rounded font-mono">Ctrl+V</kbd> (tối đa 25 MB/file)
              </p>
            </div>

            {(keptExistingAtts.length > 0 || newFiles.length > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {keptExistingAtts.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {fileIcon(att.file_name, att.mime_type)}
                      <span className="truncate font-medium text-slate-700">{att.file_name}</span>
                      <span className="text-slate-400 shrink-0">({formatFileSize(att.file_size)})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRemovedAttIds((prev) => [...prev, att.id])}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                      title="Gỡ file khi lưu"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                {newFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50/70 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {fileIcon(file.name, file.type)}
                      <span className="truncate font-medium text-blue-900">{file.name}</span>
                      <span className="text-blue-600 shrink-0">(Mới · {formatFileSize(file.size)})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNewFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-blue-500 hover:text-rose-600 cursor-pointer shrink-0"
                      title="Bỏ file này"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-6 py-3.5 bg-white border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            Hủy bỏ
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white text-sm font-semibold cursor-pointer shadow-xs"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {isEdit ? 'Lưu thay đổi' : 'Lưu đơn thu mua'}
          </button>
        </div>
      </form>
    </div>
  );
};
