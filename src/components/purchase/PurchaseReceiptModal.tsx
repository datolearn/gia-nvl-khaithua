import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  PackagePlus,
  Upload,
  X,
} from 'lucide-react';
import type { PurchaseOrderBundle } from '@/types';
import {
  MAX_PURCHASE_FILE_BYTES,
  computeItemProgress,
  detectPurchaseFileType,
  formatPurchaseNo,
  formatSaleLabel,
} from '@/lib/purchase';
import { recordPurchaseReceipt } from '@/lib/purchaseService';
import { amountToInput, parseAmount } from '@/lib/numberInput';
import { formatFileSize, formatMoney, todayIso } from '@/lib/text';

interface PurchaseReceiptModalProps {
  bundle: PurchaseOrderBundle;
  userId: string;
  initialItemId?: string;
  onSaved: () => void;
  onClose: () => void;
}

export const PurchaseReceiptModal: React.FC<PurchaseReceiptModalProps> = ({
  bundle,
  userId,
  initialItemId,
  onSaved,
  onClose,
}) => {
  const defaultItemId = useMemo(() => {
    if (initialItemId && bundle.items.some((i) => i.id === initialItemId)) return initialItemId;
    const incomplete = bundle.items.find((i) => !computeItemProgress(i, bundle.receipts).isComplete);
    return incomplete?.id ?? bundle.items[0]?.id ?? '';
  }, [bundle, initialItemId]);

  const [itemId, setItemId] = useState(defaultItemId);
  const [receivedDate, setReceivedDate] = useState(todayIso());
  const [qtyGoodRaw, setQtyGoodRaw] = useState('');
  const [qtyDefectRaw, setQtyDefectRaw] = useState('0');
  const [note, setNote] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedItem = useMemo(
    () => bundle.items.find((i) => i.id === itemId) ?? bundle.items[0] ?? null,
    [bundle.items, itemId]
  );

  const progress = useMemo(
    () => (selectedItem ? computeItemProgress(selectedItem, bundle.receipts) : null),
    [selectedItem, bundle.receipts]
  );

  // Build local image preview thumbnail when a photo is selected
  useEffect(() => {
    if (!photoFile || !photoFile.type.startsWith('image/')) {
      setPhotoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  const acceptPhotoFile = async (files: FileList | File[]) => {
    const file = Array.from(files)[0];
    if (!file) return;
    setError(null);
    if (file.size > MAX_PURCHASE_FILE_BYTES) {
      setError(`Tệp "${file.name}" vượt quá 25 MB.`);
      return;
    }
    const detected = await detectPurchaseFileType(file);
    if (!detected || (detected.kind !== 'image' && detected.kind !== 'pdf')) {
      setError('Ảnh phiếu giao / hàng thực tế chỉ hỗ trợ định dạng ảnh (JPG, PNG, WEBP) hoặc PDF.');
      return;
    }
    setPhotoFile(file);
  };

  // Ctrl+V paste for delivery slip photo
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
            void acceptPhotoFile([new File([blob], `phieu_giao_${Date.now()}.${ext}`, { type: blob.type })]);
            return;
          }
        }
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

  const parsedGood = qtyGoodRaw.trim() ? parseAmount(qtyGoodRaw) : 0;
  const parsedDefect = qtyDefectRaw.trim() ? parseAmount(qtyDefectRaw) : 0;
  const isOverDelivery =
    progress !== null && parsedGood !== null && parsedGood > progress.qtyRemaining && progress.qtyRemaining > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedItem) {
      setError('Đơn này chưa có mặt hàng nào để ghi nhận.');
      return;
    }
    if (!receivedDate) {
      setError('Vui lòng chọn ngày hàng về.');
      return;
    }
    if (parsedGood === null || parsedGood < 0) {
      setError('Số lượng thực nhận (đạt) không hợp lệ.');
      return;
    }
    if (parsedDefect === null || parsedDefect < 0) {
      setError('Số lượng lỗi / sai quy cách không hợp lệ.');
      return;
    }
    if (parsedGood <= 0 && parsedDefect <= 0) {
      setError('Vui lòng nhập ít nhất Số lượng đạt hoặc Số lượng lỗi lớn hơn 0.');
      return;
    }

    setSaving(true);
    try {
      await recordPurchaseReceipt({
        orderId: bundle.order.id,
        itemId: selectedItem.id,
        userId,
        received_date: receivedDate,
        qty_good: parsedGood,
        qty_defect: parsedDefect,
        note,
        photoFile,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ghi nhận hàng về thất bại.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-800 to-emerald-600 text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <PackagePlus className="w-5 h-5" />
              Ghi nhận đợt hàng về — {formatPurchaseNo(bundle.order.order_no)}
            </h2>
            <p className="text-xs text-emerald-100 mt-0.5">
              {formatSaleLabel(bundle.order)}
              {bundle.order.po_number ? ` · PO: ${bundle.order.po_number}` : ''}
              {bundle.order.customer_name ? ` · ${bundle.order.customer_name}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Pick line item */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Chọn mặt hàng về trong đợt này</label>
            <select
              value={itemId}
              onChange={(e) => {
                setItemId(e.target.value);
                setQtyGoodRaw('');
                setQtyDefectRaw('0');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600"
            >
              {bundle.items.map((it) => {
                const p = computeItemProgress(it, bundle.receipts);
                return (
                  <option key={it.id} value={it.id}>
                    {it.item_name}
                    {it.spec ? ` (${it.spec})` : ''} — Còn thiếu {formatMoney(p.qtyRemaining)} {it.unit}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Live balance card */}
          {selectedItem && progress && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                <div className="bg-white rounded-lg p-2 border border-slate-200">
                  <div className="text-[10.5px] text-slate-500">SL đặt</div>
                  <div className="font-bold text-slate-900 font-mono mt-0.5">
                    {formatMoney(progress.qtyOrdered)} {selectedItem.unit}
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2 border border-emerald-200">
                  <div className="text-[10.5px] text-emerald-700">Đã về đạt</div>
                  <div className="font-bold text-emerald-800 font-mono mt-0.5">{formatMoney(progress.qtyGood)}</div>
                </div>
                <div className="bg-white rounded-lg p-2 border border-rose-200">
                  <div className="text-[10.5px] text-rose-700">Hàng lỗi</div>
                  <div className="font-bold text-rose-700 font-mono mt-0.5">{formatMoney(progress.qtyDefect)}</div>
                </div>
                <div className="bg-white rounded-lg p-2 border border-amber-200">
                  <div className="text-[10.5px] text-amber-800">Còn thiếu</div>
                  <div className="font-bold text-amber-900 font-mono mt-0.5">
                    {progress.qtyRemaining > 0 ? formatMoney(progress.qtyRemaining) : 'Đủ'}
                  </div>
                </div>
              </div>

              {progress.qtyRemaining > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setQtyGoodRaw(amountToInput(progress.qtyRemaining))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-semibold cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Điền đủ phần còn lại ({formatMoney(progress.qtyRemaining)} {selectedItem.unit})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Quantities & date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày hàng về *</label>
              <input
                type="date"
                required
                value={receivedDate}
                onChange={(e) => setReceivedDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-emerald-800 mb-1">
                SL thực nhận (Đạt){selectedItem?.unit ? ` (${selectedItem.unit})` : ''}
              </label>
              <input
                type="text"
                autoFocus
                value={qtyGoodRaw}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setQtyGoodRaw(e.target.value)}
                placeholder="VD: 500"
                className="w-full px-3 py-2 text-sm border border-emerald-400 bg-emerald-50/30 rounded-xl font-bold text-right font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-rose-700 mb-1">SL lỗi / sai quy cách</label>
              <input
                type="text"
                value={qtyDefectRaw}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setQtyDefectRaw(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-sm border border-rose-300 bg-rose-50/20 rounded-xl font-bold text-right font-mono focus:outline-none focus:ring-2 focus:ring-rose-500/30"
              />
            </div>
          </div>

          {isOverDelivery && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>
                Số lượng đạt đang lớn hơn phần còn thiếu ({formatMoney(progress!.qtyRemaining)}). Nếu NCC giao dư, bạn vẫn có thể bấm lưu bình thường.
              </span>
            </div>
          )}

          {/* Inspection note */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú kiểm hàng (nếu thiếu/lỗi ghi rõ lý do)</label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Giao đợt 1, thiếu 20 cái hẹn thứ 5 giao bù; 5 cái bị ẩm góc..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>

          {/* Delivery slip photo upload / Ctrl+V */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-emerald-700" />
              Ảnh phiếu giao hàng / hàng thực tế (không bắt buộc)
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void acceptPhotoFile(e.dataTransfer.files);
              }}
              className={`border-2 border-dashed rounded-xl p-3.5 text-center transition ${
                dragOver ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300 bg-slate-50/70'
              }`}
            >
              {photoFile ? (
                <div className="flex items-center justify-between gap-3 text-left">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {photoPreviewUrl ? (
                      <img
                        src={photoPreviewUrl}
                        alt={photoFile.name}
                        className="w-12 h-12 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
                        {photoFile.type.includes('pdf') ? (
                          <FileText className="w-5 h-5 text-blue-700" />
                        ) : (
                          <ImageIcon className="w-5 h-5 text-sky-600" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-800 truncate">{photoFile.name}</div>
                      <div className="text-[11px] text-slate-500">{formatFileSize(photoFile.size)}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPhotoFile(null)}
                    className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                    title="Bỏ ảnh"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <>
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-emerald-700" />
                    Chọn ảnh hoặc PDF phiếu giao
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) void acceptPhotoFile(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Hoặc kéo thả vào đây · Dán ảnh trực tiếp bằng{' '}
                    <kbd className="px-1 py-0.5 bg-white border rounded font-mono">Ctrl+V</kbd>
                  </p>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400 text-white text-sm font-semibold cursor-pointer shadow-xs"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Lưu đợt nhập kho
          </button>
        </div>
      </form>
    </div>
  );
};
